import * as childProcess from 'child_process';
import { EventEmitter } from 'eventemitter3';
import { MjpegFrameParser } from './MjpegFrameParser';
import type { CaptureArgsOptions, CaptureMode, FfmpegInfo, LatencyMode } from './ffmpegUtils';
import { ffmpegUtils } from './ffmpegUtils';
import { createLogger } from '../logging';

const logger = createLogger('VideoCaptureManager');

export interface VideoCaptureConfig {
    /**
     * A capture device, or any other input ffmpeg can open (a network stream, a test pattern)
     */
    kind: 'captureDevice' | 'ffmpeg';
    /**
     * Explicit ffmpeg executable path. Empty means search PATH and well-known install locations
     */
    ffmpegPath: string;
    /**
     * The capture device's id as ffmpeg expects it (dshow name, avfoundation name, or /dev/videoN)
     */
    deviceId: string;
    /**
     * Friendly device name for status messages
     */
    deviceName: string;
    /**
     * The complete ffmpeg input when `kind` is 'ffmpeg'
     */
    customInputArgs: string[];
    /**
     * An explicit device mode such as `1280x720@60 mjpeg`. Empty chooses one automatically
     */
    inputMode: string;
    frameRate: number;
    /**
     * Output size. Undefined keeps the input's own size
     */
    width?: number;
    height?: number;
    quality: number;
    latencyMode: LatencyMode;
    extraInputArgs: string[];
    extraOutputArgs: string[];
}

export interface CaptureFrame {
    /**
     * Monotonic frame number, so consumers can wait for a frame newer than the one they have
     */
    seq: number;
    /**
     * A complete JPEG image
     */
    data: Buffer;
    /**
     * Date.now() when the frame finished arriving from ffmpeg
     */
    capturedAt: number;
}

export type CaptureErrorKind = 'ffmpegNotFound' | 'noDeviceSelected' | 'noInputConfigured' | 'invalidMode' | 'deviceFailed';

export type CaptureStatus =
    { state: 'stopped' } |
    { state: 'starting'; deviceName: string } |
    { state: 'running'; deviceName: string; ffmpegVersion: string; mode: string } |
    { state: 'error'; errorKind: CaptureErrorKind; message: string; deviceName?: string };

export class VideoCaptureError extends Error {
    constructor(public kind: CaptureErrorKind | 'timeout' | 'stopped', message: string) {
        super(message);
        this.name = 'VideoCaptureError';
    }
}

interface FrameWaiter {
    afterSeq: number;
    resolve: (frame: CaptureFrame) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
}

/**
 * Streams frames from an HDMI capture device (or any webcam-class video input) through ffmpeg.
 *
 * Latency strategy: ffmpeg runs continuously and only the newest frame is kept. Consumers pull with
 * `getFrame(afterSeq)`, which hands back the newest frame immediately if one arrived since `afterSeq`
 * or else waits for the next one. A slow consumer therefore skips stale frames instead of building a
 * backlog, and a fast one is naturally paced to the capture frame rate.
 *
 * The device is released when nobody has asked for a frame for `idleTimeoutMs` (the view was hidden,
 * auto-refresh paused, the source switched back) and reacquired on the next request.
 */
export class VideoCaptureManager {
    constructor(
        private getConfig: () => VideoCaptureConfig,
        private options: {
            idleTimeoutMs?: number;
            startupTimeoutMs?: number;
            /**
             * How many times to transparently restart ffmpeg after it dies mid-stream (a capture card
             * unplugged and replugged, a USB hiccup) before surfacing an error
             */
            maxAutoRestarts?: number;
            autoRestartDelayMs?: number;
            spawn?: typeof childProcess.spawn;
            locateFfmpeg?: (configuredPath: string) => Promise<FfmpegInfo | undefined>;
            listCaptureModes?: (ffmpegPath: string, deviceId: string) => Promise<CaptureMode[]>;
        } = {}
    ) { }

    private emitter = new EventEmitter();
    private process: childProcess.ChildProcess | undefined;
    private parser = new MjpegFrameParser((frame) => this.handleFrame(frame));
    private latestFrame: CaptureFrame | undefined;
    private seq = 0;
    private waiters: FrameWaiter[] = [];
    private lastRequestAt = 0;
    private idleTimer: NodeJS.Timeout | undefined;
    private startupTimer: NodeJS.Timeout | undefined;
    private restartTimer: NodeJS.Timeout | undefined;
    private stderrTail: string[] = [];
    private autoRestartCount = 0;
    private runningSince = 0;
    private ffmpegInfo: FfmpegInfo | undefined;
    private ffmpegInfoKey: string | undefined;
    private startPromise: Promise<void> | undefined;
    /**
     * Settles once the most recently killed ffmpeg is really gone. A capture device can only be opened by
     * one process, so a restart that doesn't wait finds the device still in use.
     */
    private previousProcessExit: Promise<void> | undefined;
    /**
     * Listing a device's modes opens the device, so the result is kept until an explicit restart
     */
    private modesCache = new Map<string, CaptureMode[]>();
    /**
     * Devices whose automatically chosen mode failed to open; these use their own default mode instead
     */
    private autoModeRejected = new Set<string>();
    private isUsingAutoMode = false;
    private modeDescription = '';
    /**
     * Bumped on every stop so callbacks from an older ffmpeg process can tell they are stale
     */
    private generation = 0;

    private _status: CaptureStatus = { state: 'stopped' };
    public get status(): CaptureStatus {
        return this._status;
    }

    public onStatusChanged(listener: (status: CaptureStatus) => void) {
        this.emitter.on('status', listener);
        return () => {
            this.emitter.off('status', listener);
        };
    }

    private setStatus(status: CaptureStatus) {
        this._status = status;
        this.emitter.emit('status', status);
        if (status.state === 'error' || status.state === 'stopped') {
            //an errored session stays errored until the user retries or changes settings; letting the
            //idle timer "stop" it would silently clear the error and start a retry loop
            this.clearTimer('idleTimer');
            this.rejectWaiters(new VideoCaptureError(
                status.state === 'error' ? status.errorKind : 'stopped',
                status.state === 'error' ? status.message : 'Video capture stopped'
            ));
        }
    }

    /**
     * Get a frame newer than `afterSeq` (pass 0 for "any frame"), starting capture if needed.
     * Rejects with a VideoCaptureError when capture is in an error state, or with kind 'timeout'
     * when no new frame arrives within `timeoutMs`.
     */
    public async getFrame(afterSeq = 0, timeoutMs = 5_000): Promise<CaptureFrame> {
        this.lastRequestAt = Date.now();

        if (this._status.state === 'error') {
            throw new VideoCaptureError(this._status.errorKind, this._status.message);
        }
        if (this.latestFrame && this.latestFrame.seq > afterSeq && this._status.state === 'running') {
            return this.latestFrame;
        }

        const framePromise = new Promise<CaptureFrame>((resolve, reject) => {
            const waiter: FrameWaiter = {
                afterSeq: afterSeq,
                resolve: resolve,
                reject: reject,
                timer: setTimeout(() => {
                    this.waiters = this.waiters.filter(x => x !== waiter);
                    reject(new VideoCaptureError('timeout', 'Timed out waiting for a frame from the capture device'));
                }, timeoutMs)
            };
            this.waiters.push(waiter);
        });

        if (this._status.state === 'stopped') {
            void this.start();
        }
        return framePromise;
    }

    /**
     * Start capturing. Safe to call repeatedly; concurrent calls share one startup.
     */
    public start(): Promise<void> {
        if (this.startPromise !== undefined) {
            return this.startPromise;
        }
        if (this.process) {
            return Promise.resolve();
        }
        this.startPromise = this.doStart().finally(() => {
            this.startPromise = undefined;
        });
        return this.startPromise;
    }

    private async doStart() {
        const generation = this.generation;
        const config = this.getConfig();

        this.setStatus({ state: 'starting', deviceName: config.deviceName || config.deviceId });

        const ffmpeg = await this.getFfmpeg(config.ffmpegPath);
        if (generation !== this.generation) {
            return;
        }
        if (!ffmpeg) {
            this.setStatus({
                state: 'error',
                errorKind: 'ffmpegNotFound',
                message: config.ffmpegPath?.trim()
                    ? `ffmpeg could not be run from the configured path '${config.ffmpegPath}'.`
                    : 'ffmpeg was not found. Install ffmpeg or set its location to stream from a capture device.'
            });
            return;
        }
        if (config.kind === 'ffmpeg' && config.customInputArgs.length === 0) {
            this.setStatus({ state: 'error', errorKind: 'noInputConfigured', message: 'No custom ffmpeg input is configured.' });
            return;
        }
        if (config.kind === 'captureDevice' && !config.deviceId) {
            this.setStatus({ state: 'error', errorKind: 'noDeviceSelected', message: 'No capture device is selected.' });
            return;
        }
        if (config.kind === 'captureDevice' && config.inputMode && !ffmpegUtils.parseMode(config.inputMode)) {
            this.setStatus({ state: 'error', errorKind: 'invalidMode', message: `'${config.inputMode}' is not a valid capture mode. Use a form like '1280x720@60 mjpeg'.` });
            return;
        }

        await this.previousProcessExit;
        const mode = await this.resolveMode(config, ffmpeg.path);
        if (generation !== this.generation) {
            return;
        }

        const argsOptions: CaptureArgsOptions = {
            deviceId: config.deviceId,
            customInputArgs: config.kind === 'ffmpeg' ? config.customInputArgs : undefined,
            mode: mode,
            //a mode that names its own frame rate wins over the general setting
            frameRate: (config.inputMode && mode?.maxFps) || config.frameRate,
            width: config.width,
            height: config.height,
            quality: config.quality,
            latencyMode: config.latencyMode,
            extraInputArgs: config.extraInputArgs,
            extraOutputArgs: config.extraOutputArgs
        };
        const args = ffmpegUtils.getCaptureArgs(argsOptions);
        this.modeDescription = this.describeMode(argsOptions);
        logger.log('Starting ffmpeg capture', ffmpeg.path, args);

        this.parser.reset();
        this.stderrTail = [];
        let proc: childProcess.ChildProcess;
        try {
            proc = (this.options.spawn ?? childProcess.spawn)(ffmpeg.path, args, {
                //no shell: device names go to ffmpeg verbatim, with no quoting/injection concerns
                shell: false,
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe']
            });
        } catch (e) {
            this.setStatus({ state: 'error', errorKind: 'deviceFailed', message: `Failed to start ffmpeg: ${(e as Error)?.message}`, deviceName: config.deviceName });
            return;
        }
        this.process = proc;

        proc.stdout?.on('data', (chunk: Buffer) => {
            if (generation === this.generation) {
                this.parser.push(chunk);
            }
        });
        proc.stderr?.on('data', (chunk: Buffer) => {
            if (generation !== this.generation) {
                return;
            }
            for (const line of chunk.toString().split(/\r?\n/)) {
                if (line.trim()) {
                    this.stderrTail.push(line.trim());
                }
            }
            this.stderrTail = this.stderrTail.slice(-20);
        });
        proc.on('error', (error) => {
            if (generation === this.generation) {
                this.handleProcessEnded(config, `Failed to run ffmpeg: ${error.message}`);
            }
        });
        proc.on('exit', (code, signal) => {
            if (generation === this.generation) {
                this.handleProcessEnded(config, undefined, code, signal);
            }
        });

        this.clearTimer('startupTimer');
        this.startupTimer = setTimeout(() => {
            if (generation === this.generation && this._status.state === 'starting') {
                const detail = this.getFriendlyStderr(config);
                this.stopProcess();
                this.setStatus({
                    state: 'error',
                    errorKind: 'deviceFailed',
                    deviceName: config.deviceName,
                    message: `No video was received from '${config.deviceName || config.deviceId}'.${detail ? ' ' + detail : ''}`
                });
            }
        }, this.options.startupTimeoutMs ?? 15_000);

        this.startIdleTimer();
        this.ffmpegInfo = ffmpeg;
    }

    /**
     * The device mode to request, or undefined to let the device decide
     */
    private async resolveMode(config: VideoCaptureConfig, ffmpegPath: string): Promise<CaptureMode | undefined> {
        this.isUsingAutoMode = false;
        if (config.kind !== 'captureDevice') {
            return undefined;
        }
        if (config.inputMode) {
            return ffmpegUtils.parseMode(config.inputMode);
        }
        //the user is choosing the mode by hand through raw ffmpeg args
        const modeArgs = ['-video_size', '-s', '-framerate', '-r', '-vcodec', '-c:v', '-codec:v', '-pixel_format', '-pix_fmt', '-input_format'];
        if (this.autoModeRejected.has(config.deviceId) || config.extraInputArgs.some(x => modeArgs.includes(x))) {
            return undefined;
        }
        const key = `${ffmpegPath}|${config.deviceId}`;
        let modes = this.modesCache.get(key);
        if (!modes) {
            modes = await (this.options.listCaptureModes ?? ((...args) => ffmpegUtils.listCaptureModes(...args)))(ffmpegPath, config.deviceId);
            //an unplugged or busy device lists nothing; ask again next time
            if (modes.length > 0) {
                this.modesCache.set(key, modes);
            }
        }
        const mode = ffmpegUtils.chooseMode(modes, config);
        this.isUsingAutoMode = mode !== undefined;
        return mode;
    }

    private describeMode(options: CaptureArgsOptions) {
        const input = options.mode ? ffmpegUtils.formatMode({ ...options.mode, maxFps: Math.min(options.frameRate, options.mode.maxFps ?? options.frameRate) }) : '';
        if (ffmpegUtils.isPassthrough(options)) {
            return `${input}, passed through`;
        }
        const output = options.width && options.height ? `scaled to ${options.width}x${options.height}` : 're-encoded at native size';
        return [input, output].filter(x => !!x).join(', ');
    }

    private handleFrame(data: Buffer) {
        const frame: CaptureFrame = {
            seq: ++this.seq,
            data: data,
            capturedAt: Date.now()
        };
        this.latestFrame = frame;
        if (this._status.state === 'starting') {
            this.clearTimer('startupTimer');
            this.runningSince = frame.capturedAt;
            const config = this.getConfig();
            this.setStatus({ state: 'running', deviceName: config.deviceName || config.deviceId, ffmpegVersion: this.ffmpegInfo?.version, mode: this.modeDescription });
        }

        const ready = this.waiters.filter(x => x.afterSeq < frame.seq);
        this.waiters = this.waiters.filter(x => x.afterSeq >= frame.seq);
        for (const waiter of ready) {
            clearTimeout(waiter.timer);
            waiter.resolve(frame);
        }
    }

    private handleProcessEnded(config: VideoCaptureConfig, errorMessage?: string, code?: number | null, signal?: string | null) {
        const wasRunning = this._status.state === 'running';
        this.process = undefined;
        this.clearTimer('startupTimer');
        //bump so any trailing stdout/stderr/exit events from this process are ignored
        this.generation++;

        const detail = this.getFriendlyStderr(config);
        logger.log('ffmpeg exited', { code: code, signal: signal, errorMessage: errorMessage, stderr: this.stderrTail });

        //a stream that ran for a good while earns a fresh set of restarts; one that keeps dying
        //right after it starts (a flapping device) runs out and surfaces the error
        if (wasRunning && Date.now() - this.runningSince > 10_000) {
            this.autoRestartCount = 0;
        }
        if (wasRunning && this.autoRestartCount < (this.options.maxAutoRestarts ?? 3)) {
            this.autoRestartCount++;
            this.setStatus({ state: 'starting', deviceName: config.deviceName || config.deviceId });
            this.clearTimer('restartTimer');
            this.restartTimer = setTimeout(() => {
                this.restartTimer = undefined;
                if (this._status.state === 'starting' && !this.process) {
                    //an idle-stop while waiting moves us to 'stopped'; in that case stay stopped
                    void this.start();
                }
            }, this.options.autoRestartDelayMs ?? 2_000);
            return;
        }

        //some devices advertise modes they won't actually open. Fall back to the device's default before giving up
        if (!wasRunning && this.isUsingAutoMode && !errorMessage && this.isModeError()) {
            logger.log('The automatically chosen capture mode was rejected; using the device default', config.deviceId);
            this.autoModeRejected.add(config.deviceId);
            //let the start() that spawned this process finish settling first
            setImmediate(() => {
                if (this._status.state === 'starting' && !this.process) {
                    void this.start();
                }
            });
            return;
        }

        this.setStatus({
            state: 'error',
            errorKind: 'deviceFailed',
            deviceName: config.deviceName,
            message: errorMessage ?? (detail || `ffmpeg exited unexpectedly (${signal ?? `code ${code}`}).`)
        });
    }

    private isModeError() {
        return /Could not set video options|framerate .* is not supported|Selected framerate|Selected video size|Invalid argument/i.test(this.stderrTail.join('\n'));
    }

    /**
     * Turn ffmpeg's stderr into something actionable for the most common failures
     */
    private getFriendlyStderr(config: VideoCaptureConfig) {
        const text = this.stderrTail.join('\n');
        const name = config.deviceName || config.deviceId;
        if (config.kind === 'ffmpeg') {
            //the advice below is about capture devices; for a custom input ffmpeg's own words are the best clue
            return this.stderrTail.slice(-3).join(' ');
        }
        //checked first because ffmpeg follows it with a generic "I/O error"
        if (this.isModeError()) {
            const requested = config.inputMode ? `the capture mode '${config.inputMode}'` : `${config.frameRate} fps`;
            return `Capture device '${name}' does not support ${requested}. Choose a different capture mode or frame rate.`;
        }
        if (/Could not find video device|not found among source devices|No such file or directory|Video device not found/i.test(text)) {
            return `Capture device '${name}' was not found. Is it plugged in?`;
        }
        if (/Could not run graph|Device or resource busy|I\/O error|Input\/output error|already in use/i.test(text)) {
            return `Capture device '${name}' could not be opened. It may be in use by another application (OBS, a browser tab, a video call).`;
        }
        if (/Permission denied|not authorized/i.test(text)) {
            return `Permission to use '${name}' was denied. On macOS, allow VS Code under System Settings > Privacy & Security > Camera.`;
        }
        return this.stderrTail.slice(-3).join(' ');
    }

    private startIdleTimer() {
        this.clearTimer('idleTimer');
        const idleTimeoutMs = this.options.idleTimeoutMs ?? 10_000;
        this.idleTimer = setInterval(() => {
            if (Date.now() - this.lastRequestAt > idleTimeoutMs) {
                logger.log('Releasing capture device after inactivity');
                this.stop();
            }
        }, Math.min(2_000, idleTimeoutMs));
    }

    /**
     * Stop capturing and release the device. Clears any error so the next request tries again.
     */
    public stop() {
        this.generation++;
        this.clearTimer('idleTimer');
        this.clearTimer('startupTimer');
        this.clearTimer('restartTimer');
        this.stopProcess();
        this.latestFrame = undefined;
        this.autoRestartCount = 0;
        if (this._status.state !== 'stopped') {
            this.setStatus({ state: 'stopped' });
        }
    }

    /**
     * Stop and immediately start again, for example after the user fixed their settings
     */
    public async restart() {
        this.stop();
        //force re-detection in case ffmpeg was just installed
        this.ffmpegInfo = undefined;
        this.ffmpegInfoKey = undefined;
        this.modesCache.clear();
        this.autoModeRejected.clear();
        this.lastRequestAt = Date.now();
        await this.start();
    }

    private stopProcess() {
        const proc = this.process;
        this.process = undefined;
        if (proc && proc.exitCode === null) {
            const exited = new Promise<void>((resolve) => {
                proc.once('exit', () => resolve());
                //don't let a process that refuses to die block capture forever
                setTimeout(resolve, 2_000).unref?.();
            });
            try {
                proc.kill();
                this.previousProcessExit = proc.exitCode === null ? exited : undefined;
            } catch (e) {
                logger.warn('Failed to kill ffmpeg', e);
            }
        }
    }

    private async getFfmpeg(configuredPath: string) {
        const key = configuredPath?.trim() ?? '';
        if (this.ffmpegInfo && this.ffmpegInfoKey === key) {
            return this.ffmpegInfo;
        }
        const info = this.options.locateFfmpeg ? await this.options.locateFfmpeg(key) : await ffmpegUtils.locate(key);
        if (info) {
            this.ffmpegInfo = info;
            this.ffmpegInfoKey = key;
        }
        return info;
    }

    private rejectWaiters(error: Error) {
        const waiters = this.waiters;
        this.waiters = [];
        for (const waiter of waiters) {
            clearTimeout(waiter.timer);
            waiter.reject(error);
        }
    }

    private clearTimer(name: 'idleTimer' | 'startupTimer' | 'restartTimer') {
        if (this[name]) {
            if (name === 'idleTimer') {
                clearInterval(this[name]);
            } else {
                clearTimeout(this[name]);
            }
            this[name] = undefined;
        }
    }

    public dispose() {
        this.stop();
        this.emitter.removeAllListeners();
    }
}
