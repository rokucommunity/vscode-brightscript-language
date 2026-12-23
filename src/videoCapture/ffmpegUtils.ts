import * as childProcess from 'child_process';
import * as fsExtra from 'fs-extra';
import * as os from 'os';
import * as path from 'path';

export interface FfmpegInfo {
    /**
     * Absolute path to the ffmpeg executable (or the bare command name when it was found on PATH
     * and could not be resolved further)
     */
    path: string;
    /**
     * The version string from `ffmpeg -version`, e.g. `7.1` or `N-118000-g1234abcd`
     */
    version: string;
}

export interface CaptureDeviceInfo {
    /**
     * Human-friendly name to show in pickers
     */
    name: string;
    /**
     * The value handed to ffmpeg's `-i` for this device (platform specific)
     */
    id: string;
}

/**
 * One of the resolution/format combinations a capture device can deliver
 */
export interface CaptureMode {
    width: number;
    height: number;
    /**
     * Undefined when ffmpeg doesn't report frame rates (v4l2), or the user left it out
     */
    minFps?: number;
    maxFps?: number;
    /**
     * The codec (`mjpeg`) or pixel format (`yuyv422`). Undefined when the platform doesn't expose it
     */
    format?: string;
    compressed: boolean;
}

export type LatencyMode = 'lowest' | 'balanced';

export interface CaptureArgsOptions {
    /**
     * The capture device to open. Ignored when customInputArgs is set
     */
    deviceId: string;
    /**
     * A complete ffmpeg input (everything up to and including `-i <input>`) used in place of a device
     */
    customInputArgs?: string[];
    /**
     * The device mode to request. Undefined leaves the choice to the device
     */
    mode?: CaptureMode;
    frameRate: number;
    /**
     * Output size. Undefined keeps the input's own size
     */
    width?: number;
    height?: number;
    /**
     * ffmpeg's mjpeg quality scale: 2 (best) to 31 (worst)
     */
    quality?: number;
    latencyMode?: LatencyMode;
    extraInputArgs?: string[];
    extraOutputArgs?: string[];
    platform?: NodeJS.Platform;
}

export interface ExecResult {
    stdout: string;
    stderr: string;
    exitCode: number | null;
    error?: NodeJS.ErrnoException;
}

/**
 * Thin wrapper around execFile that never rejects: ffmpeg's device-listing commands always exit
 * non-zero (they "fail" to open the dummy input), so the caller has to look at the output anyway
 */
export function execFile(file: string, args: string[], timeoutMs = 10_000): Promise<ExecResult> {
    return new Promise((resolve) => {
        childProcess.execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
            let exitCode: number | null = 0;
            if (error) {
                exitCode = typeof (error as any).code === 'number' ? (error as any).code : null;
            }
            resolve({
                stdout: stdout?.toString() ?? '',
                stderr: stderr?.toString() ?? '',
                exitCode: exitCode,
                //only spawn-level failures (ENOENT, EACCES, timeout kill) count as errors; a non-zero
                //exit is reported through exitCode
                error: error && typeof (error as any).code === 'string' ? error as NodeJS.ErrnoException : undefined
            });
        });
    });
}

export class FfmpegUtils {
    public execFile = execFile;

    /**
     * Places ffmpeg commonly lands that are often missing from VS Code's PATH (for example a macOS
     * VS Code launched from the Dock doesn't see Homebrew's PATH additions, and winget's links
     * folder only reaches PATH for shells started after the install).
     */
    public getWellKnownFfmpegPaths(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
        const home = os.homedir();
        if (platform === 'win32') {
            const localAppData = env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
            const programData = env.ProgramData ?? 'C:\\ProgramData';
            const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
            return [
                path.win32.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'),
                path.win32.join(programData, 'chocolatey', 'bin', 'ffmpeg.exe'),
                path.win32.join(home, 'scoop', 'shims', 'ffmpeg.exe'),
                path.win32.join(programFiles, 'ffmpeg', 'bin', 'ffmpeg.exe'),
                'C:\\ffmpeg\\bin\\ffmpeg.exe'
            ];
        } else if (platform === 'darwin') {
            return [
                '/opt/homebrew/bin/ffmpeg',
                '/usr/local/bin/ffmpeg',
                '/opt/local/bin/ffmpeg'
            ];
        } else {
            return [
                '/usr/bin/ffmpeg',
                '/usr/local/bin/ffmpeg',
                '/snap/bin/ffmpeg',
                path.join(home, '.local', 'bin', 'ffmpeg')
            ];
        }
    }

    /**
     * Every ffmpeg executable on PATH, in PATH order, found without spawning a shell
     */
    public findAllOnPath(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
        const pathValue = env.PATH ?? env.Path ?? '';
        const delimiter = platform === 'win32' ? ';' : ':';
        //.cmd/.bat wrappers are skipped on purpose: they can't be spawned without a shell
        const name = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
        return pathValue
            .split(delimiter)
            .filter(x => !!x)
            .map(dir => path.join(dir.replace(/^"|"$/g, ''), name))
            .filter(x => fsExtra.pathExistsSync(x));
    }

    /**
     * Every place an ffmpeg executable exists, best candidate first, without duplicates
     */
    private getCandidates(): string[] {
        const seen = new Set<string>();
        return [...this.findAllOnPath(), ...this.getWellKnownFfmpegPaths()].filter((candidate) => {
            const key = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
            if (seen.has(key) || !fsExtra.pathExistsSync(candidate)) {
                return false;
            }
            seen.add(key);
            return true;
        });
    }

    /**
     * Every working ffmpeg on this machine. The first one is what `locate()` picks automatically.
     */
    public async locateAll(): Promise<FfmpegInfo[]> {
        const results = await Promise.all(this.getCandidates().map(x => this.probe(x)));
        return results.filter(x => !!x);
    }

    /**
     * Run `<candidate> -version` and return its info, or undefined if it isn't a working ffmpeg
     */
    public async probe(candidate: string): Promise<FfmpegInfo | undefined> {
        const result = await this.execFile(candidate, ['-hide_banner', '-version'], 10_000);
        const match = /ffmpeg version (\S+)/i.exec(result.stdout);
        if (result.error || !match) {
            return undefined;
        }
        return { path: candidate, version: match[1] };
    }

    /**
     * Find a working ffmpeg. When `configuredPath` is set, only that path is considered (a wrong
     * explicit setting should be reported, not silently papered over by a different binary).
     */
    public async locate(configuredPath?: string): Promise<FfmpegInfo | undefined> {
        configuredPath = configuredPath?.trim();
        if (configuredPath) {
            return this.probe(configuredPath);
        }
        for (const candidate of this.getCandidates()) {
            const info = await this.probe(candidate);
            if (info) {
                return info;
            }
        }
        return undefined;
    }

    /**
     * List the video capture devices ffmpeg can open on this platform
     */
    public async listCaptureDevices(ffmpegPath: string, platform: NodeJS.Platform = process.platform): Promise<CaptureDeviceInfo[]> {
        if (platform === 'win32') {
            const result = await this.execFile(ffmpegPath, ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy']);
            return this.parseDshowDevices(result.stderr);
        } else if (platform === 'darwin') {
            const result = await this.execFile(ffmpegPath, ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', '']);
            return this.parseAvfoundationDevices(result.stderr);
        } else {
            return this.listV4l2Devices();
        }
    }

    /**
     * Parse `ffmpeg -list_devices true -f dshow -i dummy` output. Handles both the modern format
     * (`"Name" (video)` on every device line) and the pre-5.0 format (devices grouped under
     * "DirectShow video devices" / "DirectShow audio devices" headers).
     */
    public parseDshowDevices(output: string): CaptureDeviceInfo[] {
        const devices: CaptureDeviceInfo[] = [];
        let section: 'video' | 'audio' | undefined;
        for (const rawLine of output.split(/\r?\n/)) {
            //strip the `[dshow @ 000001...]` prefix
            const line = rawLine.replace(/^\s*\[[^\]]*\]\s*/, '');
            if (/DirectShow video devices/i.test(line)) {
                section = 'video';
                continue;
            } else if (/DirectShow audio devices/i.test(line)) {
                section = 'audio';
                continue;
            }
            //device lines start with the quoted name; "Alternative name" lines don't
            const match = /^"(.+)"\s*(?:\((video|audio|none)\))?\s*$/.exec(line);
            if (!match) {
                continue;
            }
            const kind = match[2] ?? section;
            if (kind === 'video' && !devices.some(x => x.name === match[1])) {
                devices.push({ name: match[1], id: `video=${match[1]}` });
            }
        }
        return devices;
    }

    /**
     * Parse `ffmpeg -f avfoundation -list_devices true -i ""` output
     */
    public parseAvfoundationDevices(output: string): CaptureDeviceInfo[] {
        const devices: CaptureDeviceInfo[] = [];
        let inVideoSection = false;
        for (const rawLine of output.split(/\r?\n/)) {
            const line = rawLine.replace(/^\s*\[[^\]]*\]\s*/, '');
            if (/AVFoundation video devices/i.test(line)) {
                inVideoSection = true;
                continue;
            } else if (/AVFoundation audio devices/i.test(line)) {
                inVideoSection = false;
                continue;
            }
            const match = /^\[(\d+)\]\s+(.+?)\s*$/.exec(line);
            if (inVideoSection && match) {
                //address the device by name (indexes shift when devices are plugged/unplugged).
                //`:none` disables audio capture
                devices.push({ name: match[2], id: `${match[2]}:none` });
            }
        }
        return devices;
    }

    /**
     * Linux exposes capture devices as /dev/video* with friendly names in sysfs
     */
    public async listV4l2Devices(): Promise<CaptureDeviceInfo[]> {
        const devices: CaptureDeviceInfo[] = [];
        let entries: string[] = [];
        try {
            entries = (await fsExtra.readdir('/dev')).filter(x => /^video\d+$/.test(x));
        } catch { }
        entries.sort((a, b) => parseInt(a.substring(5)) - parseInt(b.substring(5)));
        for (const entry of entries) {
            let name = entry;
            try {
                name = (await fsExtra.readFile(`/sys/class/video4linux/${entry}/name`, 'utf8')).trim() || entry;
            } catch { }
            devices.push({ name: `${name} (/dev/${entry})`, id: `/dev/${entry}` });
        }
        return devices;
    }

    /**
     * List the modes a capture device supports. Empty when they can't be determined, in which case
     * the device's default mode is used.
     */
    public async listCaptureModes(ffmpegPath: string, deviceId: string, platform: NodeJS.Platform = process.platform): Promise<CaptureMode[]> {
        if (platform === 'win32') {
            const result = await this.execFile(ffmpegPath, ['-hide_banner', '-f', 'dshow', '-list_options', 'true', '-i', this.normalizeDshowId(deviceId)]);
            return this.parseDshowModes(result.stderr);
        } else if (platform === 'darwin') {
            //avfoundation has no listing option, but it prints the supported modes when asked for an impossible one
            const result = await this.execFile(ffmpegPath, ['-hide_banner', '-f', 'avfoundation', '-video_size', '1x1', '-framerate', '1', '-t', '0.1', '-i', deviceId, '-f', 'null', '-']);
            return this.parseAvfoundationModes(result.stderr);
        } else {
            const result = await this.execFile(ffmpegPath, ['-hide_banner', '-f', 'v4l2', '-list_formats', 'all', '-i', deviceId]);
            return this.parseV4l2Modes(result.stderr);
        }
    }

    private dedupeModes(modes: CaptureMode[]) {
        const seen = new Set<string>();
        return modes.filter((mode) => {
            const key = this.formatMode(mode);
            if (seen.has(key)) {
                return false;
            }
            seen.add(key);
            return true;
        });
    }

    /**
     * Parse lines like `vcodec=mjpeg  min s=1280x720 fps=10 max s=1280x720 fps=60.0002`
     */
    public parseDshowModes(output: string): CaptureMode[] {
        const modes: CaptureMode[] = [];
        const regex = /(vcodec|pixel_format)=(\S+)\s+min s=\d+x\d+ fps=([\d.]+) max s=(\d+)x(\d+) fps=([\d.]+)/g;
        for (const match of output.matchAll(regex)) {
            modes.push({
                width: Number(match[4]),
                height: Number(match[5]),
                minFps: Number(match[3]),
                maxFps: Number(match[6]),
                format: match[2],
                compressed: match[1] === 'vcodec'
            });
        }
        return this.dedupeModes(modes);
    }

    /**
     * Parse lines like `1920x1080@[30.000030 60.000240]fps`
     */
    public parseAvfoundationModes(output: string): CaptureMode[] {
        const modes: CaptureMode[] = [];
        for (const match of output.matchAll(/(\d+)x(\d+)@\[([\d.]+)\s+([\d.]+)\]fps/g)) {
            modes.push({
                width: Number(match[1]),
                height: Number(match[2]),
                minFps: Number(match[3]),
                maxFps: Number(match[4]),
                compressed: false
            });
        }
        return this.dedupeModes(modes);
    }

    /**
     * Parse lines like `Compressed:       mjpeg :          Motion-JPEG : 1920x1080 1280x720`
     */
    public parseV4l2Modes(output: string): CaptureMode[] {
        const modes: CaptureMode[] = [];
        for (const match of output.matchAll(/(Raw|Compressed)\s*:\s*(\S+)\s*:[^\r\n]*?:((?:\s+\d+x\d+)+)/g)) {
            for (const size of match[3].trim().split(/\s+/)) {
                const [width, height] = size.split('x').map(Number);
                modes.push({ width: width, height: height, format: match[2], compressed: match[1] === 'Compressed' });
            }
        }
        return this.dedupeModes(modes);
    }

    /**
     * The text form of a mode used in settings, such as `1280x720@60 mjpeg`
     */
    public formatMode(mode: CaptureMode): string {
        const fps = mode.maxFps ? `@${Math.round(mode.maxFps * 100) / 100}` : '';
        return `${mode.width}x${mode.height}${fps}${mode.format ? ` ${mode.format}` : ''}`;
    }

    /**
     * Inverse of formatMode. The frame rate and format are optional. Undefined for anything malformed.
     */
    public parseMode(text: string): CaptureMode | undefined {
        const match = /^\s*(\d+)x(\d+)(?:@(\d+(?:\.\d+)?))?(?:\s+([\w-]+))?\s*$/i.exec(text ?? '');
        if (!match) {
            return undefined;
        }
        const format = match[4]?.toLowerCase();
        return {
            width: Number(match[1]),
            height: Number(match[2]),
            maxFps: match[3] ? Number(match[3]) : undefined,
            format: format,
            compressed: ['mjpeg', 'h264', 'hevc'].includes(format)
        };
    }

    /**
     * Choose the device mode that best serves the requested output. Left to its own default, a device
     * may well pick an uncompressed 1080p mode that USB 2 can only carry at 5 fps.
     *
     * In order: reach the requested frame rate, keep the 16:9 shape of a Roku's output, be at least as
     * big as the output, and don't be needlessly bigger. Ties go to mjpeg in `lowest` latency mode (it can be
     * passed through untouched) and otherwise to uncompressed video (it avoids compressing twice).
     */
    public chooseMode(modes: CaptureMode[], options: { frameRate: number; width?: number; height?: number; latencyMode?: LatencyMode }): CaptureMode | undefined {
        const targetWidth = options.width ?? 1920;
        const targetHeight = options.height ?? 1080;
        const targetArea = targetWidth * targetHeight;
        const score = (mode: CaptureMode) => {
            const isPreferredFormat = options.latencyMode === 'lowest' ? mode.format === 'mjpeg' : !mode.compressed;
            const area = mode.width * mode.height;
            return [
                //0.5: 59.94 is as good as 60
                Math.min((mode.maxFps ?? options.frameRate) + 0.5, options.frameRate),
                Math.abs((mode.width / mode.height) - (16 / 9)) < 0.02 ? 1 : 0,
                mode.width >= targetWidth && mode.height >= targetHeight ? 1 : 0,
                area >= targetArea ? -area : area,
                isPreferredFormat ? 1 : 0
            ];
        };
        //h264/hevc inputs decode with extra delay and are never the low latency choice
        const candidates = modes.filter(x => !x.compressed || x.format === 'mjpeg');
        const isBetter = (a: number[], b: number[]) => {
            const firstDifference = a.findIndex((x, i) => x !== b[i]);
            return firstDifference >= 0 && a[firstDifference] > b[firstDifference];
        };
        return candidates.reduce<CaptureMode | undefined>((best, mode) => (!best || isBetter(score(mode), score(best)) ? mode : best), undefined);
    }

    /**
     * The frame rate to request from the device: the desired one, moved inside the mode's supported range
     */
    private getInputFrameRate(frameRate: number, mode: CaptureMode | undefined) {
        const clamped = Math.max(Math.min(frameRate, mode?.maxFps ?? frameRate), mode?.minFps ?? 0);
        return String(clamped);
    }

    /**
     * Build the platform-specific input portion of the ffmpeg command for a capture device
     */
    public getInputArgs(options: CaptureArgsOptions): string[] {
        if (options.customInputArgs?.length > 0) {
            return [...(options.extraInputArgs ?? []), ...options.customInputArgs];
        }
        const platform = options.platform ?? process.platform;
        const extra = options.extraInputArgs ?? [];
        const mode = options.mode;
        const size = mode ? ['-video_size', `${mode.width}x${mode.height}`] : [];
        const frameRate = ['-framerate', this.getInputFrameRate(options.frameRate, mode)];
        if (platform === 'win32') {
            let format: string[] = [];
            if (mode?.format) {
                format = mode.compressed ? ['-vcodec', mode.format] : ['-pixel_format', mode.format];
            }
            //a generous real-time buffer avoids "real-time buffer too full" frame drops on hiccups;
            //the parser keeps only the newest frame, so this doesn't add display latency.
            //dshow refuses to open a device at a frame rate its default mode lacks, so only ask when a mode is known
            return ['-f', 'dshow', '-rtbufsize', '64M', ...format, ...size, ...(mode ? frameRate : []), ...extra, '-i', this.normalizeDshowId(options.deviceId)];
        } else if (platform === 'darwin') {
            //avfoundation rejects its default 29.97 framerate on most capture cards, so always pass one
            return ['-f', 'avfoundation', ...size, ...frameRate, ...extra, '-i', options.deviceId];
        } else {
            const format = mode?.format ? ['-input_format', mode.format] : [];
            return ['-f', 'v4l2', ...format, ...size, ...frameRate, ...extra, '-i', options.deviceId];
        }
    }

    /**
     * Accept either a bare dshow device name (what users naturally type into settings) or the
     * already-prefixed `video=Name` form
     */
    public normalizeDshowId(deviceId: string) {
        return /^video=/i.test(deviceId) ? deviceId : `video=${deviceId}`;
    }

    /**
     * Whether the device's own JPEG frames are forwarded untouched instead of being re-encoded
     */
    public isPassthrough(options: CaptureArgsOptions) {
        return options.latencyMode === 'lowest' && options.mode?.format === 'mjpeg' && !(options.customInputArgs?.length > 0);
    }

    /**
     * The full argument list to stream an input as MJPEG frames on stdout, tuned for latency:
     *  - no input buffering, and packets flushed to the pipe as soon as each frame is encoded (otherwise a
     *    frame's tail can sit in the 32KB output buffer until the next one pushes it out)
     *  - slice threading: ffmpeg's default frame threading makes the mjpeg encoder hold frames back
     *  - no `fps` filter unless there is no other way to limit the rate, since it holds a frame until it sees
     *    the next one
     * Together the last two measured about 65ms at 30fps.
     */
    public getCaptureArgs(options: CaptureArgsOptions): string[] {
        let output: string[];
        if (this.isPassthrough(options)) {
            output = ['-c:v', 'copy'];
        } else {
            const filters: string[] = [];
            const platform = options.platform ?? process.platform;
            if (platform === 'win32' && !options.mode && !(options.customInputArgs?.length > 0)) {
                filters.push(`fps=${options.frameRate}`);
            }
            if (options.width && options.height) {
                filters.push(`scale=${options.width}:${options.height}:flags=fast_bilinear`);
            }
            output = [
                ...(filters.length > 0 ? ['-vf', filters.join(',')] : []),
                '-c:v', 'mjpeg',
                '-q:v', String(options.quality ?? 5),
                '-thread_type', 'slice'
            ];
        }
        return [
            '-hide_banner',
            '-loglevel', 'error',
            '-nostdin',
            '-fflags', 'nobuffer',
            '-flags', 'low_delay',
            ...this.getInputArgs(options),
            '-an',
            ...output,
            ...(options.extraOutputArgs ?? []),
            '-f', 'image2pipe',
            '-flush_packets', '1',
            'pipe:1'
        ];
    }

    /**
     * Split typed command-line text into arguments, honoring single and double quotes. Backslashes are
     * literal so Windows paths survive.
     */
    public splitArgs(text: string): string[] {
        return [...(text ?? '').matchAll(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g)].map(x => x[0].replace(/"([^"]*)"|'([^']*)'/g, '$1$2'));
    }

    /**
     * Turn the custom input setting into ffmpeg args: a lone url or file name gets its `-i` added
     */
    public normalizeCustomInput(args: string[]): string[] {
        const cleaned = args.map(x => String(x)).filter(x => x.trim() !== '');
        if (cleaned.length > 0 && !cleaned.includes('-i')) {
            return [...cleaned.slice(0, -1), '-i', cleaned[cleaned.length - 1]];
        }
        return cleaned;
    }
}

export const ffmpegUtils = new FfmpegUtils();
