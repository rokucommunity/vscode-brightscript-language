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
     * Search PATH for an ffmpeg executable without spawning a shell
     */
    public findOnPath(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string | undefined {
        const pathValue = env.PATH ?? env.Path ?? '';
        const delimiter = platform === 'win32' ? ';' : ':';
        //.cmd/.bat wrappers are skipped on purpose: they can't be spawned without a shell
        const names = platform === 'win32' ? ['ffmpeg.exe'] : ['ffmpeg'];
        for (const dir of pathValue.split(delimiter)) {
            if (!dir) {
                continue;
            }
            for (const name of names) {
                const candidate = path.join(dir.replace(/^"|"$/g, ''), name);
                if (fsExtra.pathExistsSync(candidate)) {
                    return candidate;
                }
            }
        }
        return undefined;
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
        const candidates = [
            this.findOnPath(),
            ...this.getWellKnownFfmpegPaths()
        ].filter((x) => !!x);
        const seen = new Set<string>();
        for (const candidate of candidates) {
            const key = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
            if (seen.has(key) || !fsExtra.pathExistsSync(candidate)) {
                continue;
            }
            seen.add(key);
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
     * Build the platform-specific input portion of the ffmpeg command for a capture device
     */
    public getInputArgs(options: { deviceId: string; frameRate: number; extraInputArgs?: string[]; platform?: NodeJS.Platform }): string[] {
        const platform = options.platform ?? process.platform;
        const extra = options.extraInputArgs ?? [];
        if (platform === 'win32') {
            //a generous real-time buffer avoids "real-time buffer too full" frame drops on hiccups;
            //the parser keeps only the newest frame, so this doesn't add display latency
            return ['-f', 'dshow', '-rtbufsize', '64M', ...extra, '-i', this.normalizeDshowId(options.deviceId)];
        } else if (platform === 'darwin') {
            //avfoundation rejects its default 29.97 framerate on most capture cards, so always pass one
            return ['-f', 'avfoundation', '-framerate', String(options.frameRate), ...extra, '-i', options.deviceId];
        } else {
            return ['-f', 'v4l2', '-framerate', String(options.frameRate), ...extra, '-i', options.deviceId];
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
     * The full argument list to stream a capture device as MJPEG frames on stdout, tuned for
     * latency over quality: no input buffering, packets flushed to the pipe as soon as each frame
     * is encoded (otherwise a frame's tail can sit in the 32KB output buffer until the next one
     * pushes it out), and a fast scaler.
     */
    public getCaptureArgs(options: { deviceId: string; frameRate: number; width: number; height: number; quality?: number; extraInputArgs?: string[]; platform?: NodeJS.Platform }): string[] {
        return [
            '-hide_banner',
            '-loglevel', 'error',
            '-nostdin',
            '-fflags', 'nobuffer',
            '-flags', 'low_delay',
            ...this.getInputArgs(options),
            '-an',
            '-vf', `fps=${options.frameRate},scale=${options.width}:${options.height}:flags=fast_bilinear`,
            '-c:v', 'mjpeg',
            '-q:v', String(options.quality ?? 5),
            '-f', 'image2pipe',
            '-flush_packets', '1',
            'pipe:1'
        ];
    }
}

export const ffmpegUtils = new FfmpegUtils();
