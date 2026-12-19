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
            const findOnPath = sinon.spy(ffmpegUtils, 'findOnPath');
            expect(await ffmpegUtils.locate('  C:/tools/ffmpeg.exe  ')).to.be.undefined;
            expect(probe.getCalls().map(x => x.args[0])).to.eql(['C:/tools/ffmpeg.exe']);
            expect(findOnPath.called).to.be.false;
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
