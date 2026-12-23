import { expect } from 'chai';
import * as sinonImport from 'sinon';
import { ffmpegUtils } from './ffmpegUtils';

let sinon: sinonImport.SinonSandbox;

describe('ffmpegUtils', () => {
    beforeEach(() => {
        sinon = sinonImport.createSandbox();
    });
    afterEach(() => {
        sinon.restore();
    });

    describe('parseDshowDevices', () => {
        it('parses the modern format and skips audio devices and alternative names', () => {
            const output = [
                '[dshow @ 000001f0d1c4e540] "USB Video" (video)',
                '[dshow @ 000001f0d1c4e540]   Alternative name "@device_pnp_\\\\?\\usb#vid_534d&pid_2109&mi_00#7&1c7e3b4b&0&0000#{65e8773d-8f56-11d0-a3b9-00a0c9223196}\\global"',
                '[dshow @ 000001f0d1c4e540] "Integrated Webcam" (video)',
                '[dshow @ 000001f0d1c4e540] "Microphone (USB Audio)" (audio)',
                '[dshow @ 000001f0d1c4e540]   Alternative name "@device_cm_{33D9A762-90C8-11D0-BD43-00A0C911CE86}\\wave_{1}"',
                'dummy: Immediate exit requested'
            ].join('\r\n');
            expect(ffmpegUtils.parseDshowDevices(output)).to.eql([
                { name: 'USB Video', id: 'video=USB Video' },
                { name: 'Integrated Webcam', id: 'video=Integrated Webcam' }
            ]);
        });

        it('parses the legacy sectioned format', () => {
            const output = [
                '[dshow @ 0000000000a1b2c3] DirectShow video devices (some may be both video and audio devices)',
                '[dshow @ 0000000000a1b2c3]  "Cam Link 4K"',
                '[dshow @ 0000000000a1b2c3]     Alternative name "@device_pnp_xyz"',
                '[dshow @ 0000000000a1b2c3] DirectShow audio devices',
                '[dshow @ 0000000000a1b2c3]  "Digital Audio Interface (Cam Link 4K)"'
            ].join('\n');
            expect(ffmpegUtils.parseDshowDevices(output)).to.eql([
                { name: 'Cam Link 4K', id: 'video=Cam Link 4K' }
            ]);
        });
    });

    describe('parseAvfoundationDevices', () => {
        it('returns only video devices, addressed by name with audio disabled', () => {
            const output = [
                '[AVFoundation indev @ 0x7f8b4a704080] AVFoundation video devices:',
                '[AVFoundation indev @ 0x7f8b4a704080] [0] FaceTime HD Camera',
                '[AVFoundation indev @ 0x7f8b4a704080] [1] USB3.0 Capture',
                '[AVFoundation indev @ 0x7f8b4a704080] [2] Capture screen 0',
                '[AVFoundation indev @ 0x7f8b4a704080] AVFoundation audio devices:',
                '[AVFoundation indev @ 0x7f8b4a704080] [0] MacBook Pro Microphone',
                ': Input/output error'
            ].join('\n');
            expect(ffmpegUtils.parseAvfoundationDevices(output)).to.eql([
                { name: 'FaceTime HD Camera', id: 'FaceTime HD Camera:none' },
                { name: 'USB3.0 Capture', id: 'USB3.0 Capture:none' },
                { name: 'Capture screen 0', id: 'Capture screen 0:none' }
            ]);
        });
    });

    describe('getCaptureArgs', () => {
        const base = { deviceId: 'USB Video', frameRate: 30, width: 1280, height: 720 };

        it('builds a low-latency dshow command and accepts a bare device name', () => {
            const args = ffmpegUtils.getCaptureArgs({ ...base, platform: 'win32' });
            expect(args).to.include.members(['-fflags', 'nobuffer', '-flush_packets', '1', 'image2pipe', 'mjpeg']);
            expect(args.slice(args.indexOf('-f'), args.indexOf('-i') + 2)).to.eql(['-f', 'dshow', '-rtbufsize', '64M', '-i', 'video=USB Video']);
            expect(args[args.indexOf('-vf') + 1]).to.equal('fps=30,scale=1280:720:flags=fast_bilinear');
            //the mjpeg encoder's default frame threading delays output by several frames
            expect(args[args.indexOf('-thread_type') + 1]).to.equal('slice');
            expect(args[args.length - 1]).to.equal('pipe:1');
        });

        it('does not double-prefix an already prefixed dshow id', () => {
            const args = ffmpegUtils.getCaptureArgs({ ...base, deviceId: 'video=USB Video', platform: 'win32' });
            expect(args[args.indexOf('-i') + 1]).to.equal('video=USB Video');
        });

        it('always passes a framerate to avfoundation', () => {
            const args = ffmpegUtils.getCaptureArgs({ ...base, deviceId: 'USB3.0 Capture:none', frameRate: 60, platform: 'darwin' });
            expect(args.slice(args.indexOf('-f'), args.indexOf('-i') + 2)).to.eql(['-f', 'avfoundation', '-framerate', '60', '-i', 'USB3.0 Capture:none']);
        });

        it('uses v4l2 on linux and inserts extra input args before -i', () => {
            const args = ffmpegUtils.getCaptureArgs({ ...base, deviceId: '/dev/video2', extraInputArgs: ['-input_format', 'mjpeg'], platform: 'linux' });
            expect(args.slice(args.indexOf('-f'), args.indexOf('-i') + 2)).to.eql(['-f', 'v4l2', '-framerate', '30', '-input_format', 'mjpeg', '-i', '/dev/video2']);
        });
    });

    describe('capture modes', () => {
        //trimmed from a real MacroSilicon usb capture card
        const dshowOutput = [
            '[dshow @ 000001] DirectShow video device options (from video devices)',
            '[dshow @ 000001]  Pin "Capture" (alternative pin name "0")',
            '[dshow @ 000001]   vcodec=mjpeg  min s=1920x1080 fps=5 max s=1920x1080 fps=30',
            '[dshow @ 000001]   vcodec=mjpeg  min s=1920x1080 fps=5 max s=1920x1080 fps=30 (pc, bt470bg/bt709/unknown, center)',
            '[dshow @ 000001]   vcodec=mjpeg  min s=1280x960 fps=5 max s=1280x960 fps=50',
            '[dshow @ 000001]   vcodec=mjpeg  min s=1280x720 fps=10 max s=1280x720 fps=60.0002',
            '[dshow @ 000001]   pixel_format=yuyv422  min s=1280x720 fps=10 max s=1280x720 fps=10',
            '[dshow @ 000001]   pixel_format=yuyv422  min s=1920x1080 fps=5 max s=1920x1080 fps=5'
        ].join('\r\n');

        function choose(options: Parameters<typeof ffmpegUtils.chooseMode>[1]) {
            const mode = ffmpegUtils.chooseMode(ffmpegUtils.parseDshowModes(dshowOutput), options);
            return mode && ffmpegUtils.formatMode(mode);
        }

        it('parses dshow modes without duplicates', () => {
            expect(ffmpegUtils.parseDshowModes(dshowOutput).map(x => ffmpegUtils.formatMode(x))).to.eql([
                '1920x1080@30 mjpeg', '1280x960@50 mjpeg', '1280x720@60 mjpeg', '1280x720@10 yuyv422', '1920x1080@5 yuyv422'
            ]);
        });

        it('parses avfoundation modes', () => {
            const output = '[avfoundation @ 0x7f] Supported modes:\n[avfoundation @ 0x7f]   1920x1080@[30.000030 60.000240]fps\n';
            expect(ffmpegUtils.parseAvfoundationModes(output)).to.eql([{ width: 1920, height: 1080, minFps: 30.00003, maxFps: 60.00024, compressed: false }]);
        });

        it('parses v4l2 formats', () => {
            const output = [
                '[video4linux2,v4l2 @ 0x55] Raw       :     yuyv422 :           YUYV 4:2:2 : 640x480 1920x1080',
                '[video4linux2,v4l2 @ 0x55] Compressed:       mjpeg :          Motion-JPEG : 1280x720'
            ].join('\n');
            expect(ffmpegUtils.parseV4l2Modes(output).map(x => ffmpegUtils.formatMode(x))).to.eql(['640x480 yuyv422', '1920x1080 yuyv422', '1280x720 mjpeg']);
        });

        it('never trades frame rate for an uncompressed picture', () => {
            expect(choose({ frameRate: 30, width: 1280, height: 720 })).to.equal('1280x720@60 mjpeg');
            expect(choose({ frameRate: 30, width: 1920, height: 1080 })).to.equal('1920x1080@30 mjpeg');
            expect(choose({ frameRate: 30 })).to.equal('1920x1080@30 mjpeg');
        });

        it('prefers the frame rate over the size when the device cannot do both', () => {
            expect(choose({ frameRate: 60, width: 1920, height: 1080 })).to.equal('1280x720@60 mjpeg');
        });

        it('breaks ties by format according to the latency mode', () => {
            const modes = [
                { width: 1920, height: 1080, maxFps: 60, format: 'mjpeg', compressed: true },
                { width: 1920, height: 1080, maxFps: 60, format: 'nv12', compressed: false }
            ];
            expect(ffmpegUtils.chooseMode(modes, { frameRate: 60, latencyMode: 'lowest' }).format).to.equal('mjpeg');
            expect(ffmpegUtils.chooseMode(modes, { frameRate: 60, latencyMode: 'balanced' }).format).to.equal('nv12');
        });

        it('has no opinion when no modes are known', () => {
            expect(ffmpegUtils.chooseMode([], { frameRate: 30 })).to.be.undefined;
        });

        it('round-trips the settings form and rejects nonsense', () => {
            expect(ffmpegUtils.formatMode(ffmpegUtils.parseMode('1280x720@59.94 mjpeg'))).to.equal('1280x720@59.94 mjpeg');
            expect(ffmpegUtils.parseMode('1280x720')).to.include({ width: 1280, height: 720, maxFps: undefined });
            expect(ffmpegUtils.parseMode('720p')).to.be.undefined;
        });

        it('requests the mode from the device and drops the fps filter', () => {
            const mode = ffmpegUtils.parseMode('1280x720@60 mjpeg');
            const args = ffmpegUtils.getCaptureArgs({ deviceId: 'USB Video', frameRate: 60, mode: mode, platform: 'win32' });
            expect(args.join(' ')).to.contain('-vcodec mjpeg -video_size 1280x720 -framerate 60 -i video=USB Video');
            expect(args).not.to.include('-vf');
        });

        it('passes the device\'s jpegs through only in lowest latency mode', () => {
            const options = { deviceId: 'USB Video', frameRate: 60, width: 640, height: 360, mode: ffmpegUtils.parseMode('1280x720@60 mjpeg') };
            expect(ffmpegUtils.getCaptureArgs({ ...options, latencyMode: 'lowest' }).join(' ')).to.contain('-c:v copy');
            expect(ffmpegUtils.getCaptureArgs({ ...options, latencyMode: 'balanced' }).join(' ')).to.contain('scale=640:360');
            expect(ffmpegUtils.getCaptureArgs({ ...options, latencyMode: 'lowest', mode: ffmpegUtils.parseMode('1280x720@10 yuyv422') }).join(' ')).to.contain('-c:v mjpeg');
        });
    });

    describe('custom input', () => {
        it('splits typed arguments, honoring quotes and keeping backslashes', () => {
            expect(ffmpegUtils.splitArgs(`-f lavfi -i "testsrc2=size=1280x720" 'C:\\my videos\\a.mp4'`)).to.eql(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720', 'C:\\my videos\\a.mp4']);
            expect(ffmpegUtils.splitArgs(undefined)).to.eql([]);
        });

        it('adds the missing -i to a lone url', () => {
            expect(ffmpegUtils.normalizeCustomInput(['rtsp://1.2.3.4/live'])).to.eql(['-i', 'rtsp://1.2.3.4/live']);
            expect(ffmpegUtils.normalizeCustomInput(['-re', '-i', 'a.mp4'])).to.eql(['-re', '-i', 'a.mp4']);
            expect(ffmpegUtils.normalizeCustomInput([])).to.eql([]);
        });
    });

    describe('probe', () => {
        it('returns the version for a working ffmpeg', async () => {
            sinon.stub(ffmpegUtils, 'execFile').resolves({ stdout: 'ffmpeg version 7.1-full_build-www.gyan.dev Copyright (c) 2000-2024\n', stderr: '', exitCode: 0 });
            expect(await ffmpegUtils.probe('ffmpeg')).to.eql({ path: 'ffmpeg', version: '7.1-full_build-www.gyan.dev' });
        });

        it('returns undefined when the binary cannot be run', async () => {
            sinon.stub(ffmpegUtils, 'execFile').resolves({ stdout: '', stderr: '', exitCode: null, error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }) });
            expect(await ffmpegUtils.probe('nope')).to.be.undefined;
        });

        it('returns undefined for some other program', async () => {
            sinon.stub(ffmpegUtils, 'execFile').resolves({ stdout: 'hello', stderr: '', exitCode: 0 });
            expect(await ffmpegUtils.probe('echo')).to.be.undefined;
        });
    });

    describe('locate', () => {
        it('only considers the configured path when one is set', async () => {
            const probe = sinon.stub(ffmpegUtils, 'probe').resolves(undefined);
            const findAllOnPath = sinon.spy(ffmpegUtils, 'findAllOnPath');
            expect(await ffmpegUtils.locate('  C:/tools/ffmpeg.exe  ')).to.be.undefined;
            expect(probe.getCalls().map(x => x.args[0])).to.eql(['C:/tools/ffmpeg.exe']);
            expect(findAllOnPath.called).to.be.false;
        });
    });

    describe('getWellKnownFfmpegPaths', () => {
        it('includes the winget links folder on windows', () => {
            const paths = ffmpegUtils.getWellKnownFfmpegPaths('win32', { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' });
            expect(paths).to.include('C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links\\ffmpeg.exe');
        });

        it('includes homebrew on macOS', () => {
            expect(ffmpegUtils.getWellKnownFfmpegPaths('darwin', {})).to.include('/opt/homebrew/bin/ffmpeg');
        });
    });
});
