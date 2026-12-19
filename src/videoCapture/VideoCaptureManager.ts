import * as childProcess from 'child_process';
import { EventEmitter } from 'eventemitter3';
import { MjpegFrameParser } from './MjpegFrameParser';
import type { FfmpegInfo } from './ffmpegUtils';
import { ffmpegUtils } from './ffmpegUtils';
import { createLogger } from '../logging';

const logger = createLogger('VideoCaptureManager');

export interface VideoCaptureConfig {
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
    frameRate: number;
    width: number;
    height: number;
    extraInputArgs: string[];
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

export type CaptureErrorKind = 'ffmpegNotFound' | 'noDeviceSelected' | 'deviceFailed';

export type CaptureStatus =
    { state: 'stopped' } |
    { state: 'starting'; deviceName: string } |
    { state: 'running'; deviceName: string; ffmpegVersion: string } |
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
        if (!config.deviceId) {
            this.setStatus({ state: 'error', errorKind: 'noDeviceSelected', message: 'No capture device is selected.' });
            return;
        }

        const args = ffmpegUtils.getCaptureArgs({
            deviceId: config.deviceId,
            frameRate: config.frameRate,
            width: config.width,
            height: config.height,
            extraInputArgs: config.extraInputArgs
        });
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
            this.setStatus({ state: 'running', deviceName: config.deviceName || config.deviceId, ffmpegVersion: this.ffmpegInfo?.version });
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

        this.setStatus({
            state: 'error',
            errorKind: 'deviceFailed',
            deviceName: config.deviceName,
            message: errorMessage ?? (detail || `ffmpeg exited unexpectedly (${signal ?? `code ${code}`}).`)
        });
    }

    /**
     * Turn ffmpeg's stderr into something actionable for the most common failures
     */
    private getFriendlyStderr(config: VideoCaptureConfig) {
        const text = this.stderrTail.join('\n');
        const name = config.deviceName || config.deviceId;
        if (/Could not find video device|not found among source devices|No such file or directory|Video device not found/i.test(text)) {
            return `Capture device '${name}' was not found. Is it plugged in?`;
        }
        if (/Could not run graph|Device or resource busy|I\/O error|Input\/output error|already in use/i.test(text)) {
            return `Capture device '${name}' could not be opened. It may be in use by another application (OBS, a browser tab, a video call).`;
        }
        if (/framerate .* is not supported|Selected framerate/i.test(text)) {
            return `The device does not support ${config.frameRate} fps. Try a different frame rate in the capture device settings.`;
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
        this.lastRequestAt = Date.now();
        await this.start();
    }

    private stopProcess() {
        const proc = this.process;
        this.process = undefined;
        if (proc && proc.exitCode === null) {
            try {
                proc.kill();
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
