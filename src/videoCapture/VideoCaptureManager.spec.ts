import { expect } from 'chai';
import * as sinonImport from 'sinon';
import { EventEmitter } from 'eventemitter3';
import type { VideoCaptureConfig, CaptureStatus } from './VideoCaptureManager';
import { VideoCaptureManager, VideoCaptureError } from './VideoCaptureManager';
import { vscode } from '../mockVscode.spec';

let Module = require('module');
const { require: oldRequire } = Module.prototype;
Module.prototype.require = function hijacked(file) {
    if (file === 'vscode') {
        return vscode;
    } else {
        return oldRequire.apply(this, arguments);
    }
};

let sinon: sinonImport.SinonSandbox;

class FakeProcess extends EventEmitter {
    public stdout = new EventEmitter();
    public stderr = new EventEmitter();
    public exitCode: number | null = null;
    public kill = sinonImport.stub().callsFake(() => {
        this.exitCode = 1;
        return true;
    });
}

function jpeg(marker: number) {
    return Buffer.from([0xFF, 0xD8, marker, 0xFF, 0xD9]);
}

function sleep(ms: number) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

async function waitFor(condition: () => boolean, timeoutMs = 1000) {
    const deadline = Date.now() + timeoutMs;
    while (!condition() && Date.now() < deadline) {
        await sleep(2);
    }
}

describe('VideoCaptureManager', () => {
    let config: VideoCaptureConfig;
    let processes: FakeProcess[];
    let spawn: sinonImport.SinonStub;
    let locateFfmpeg: sinonImport.SinonStub;
    let manager: VideoCaptureManager;
    let statuses: CaptureStatus[];

    function createManager(options: Partial<ConstructorParameters<typeof VideoCaptureManager>[1]> = {}) {
        manager = new VideoCaptureManager(() => config, {
            spawn: spawn as any,
            locateFfmpeg: locateFfmpeg,
            idleTimeoutMs: 10_000,
            startupTimeoutMs: 1_000,
            autoRestartDelayMs: 5,
            ...options
        });
        statuses = [];
        manager.onStatusChanged((status) => statuses.push(status));
        return manager;
    }

    function latestProcess() {
        return processes[processes.length - 1];
    }

    async function startAndGetProcess() {
        const framePromise = manager.getFrame(0);
        await waitFor(() => processes.length > 0);
        return { framePromise: framePromise, proc: latestProcess() };
    }

    beforeEach(() => {
        sinon = sinonImport.createSandbox();
        config = {
            ffmpegPath: '',
            deviceId: 'video=USB Video',
            deviceName: 'USB Video',
            frameRate: 30,
            width: 1280,
            height: 720,
            extraInputArgs: []
        };
        processes = [];
        spawn = sinon.stub().callsFake(() => {
            const proc = new FakeProcess();
            processes.push(proc);
            return proc;
        });
        locateFfmpeg = sinon.stub().resolves({ path: '/usr/bin/ffmpeg', version: '7.1' });
        createManager();
    });

    afterEach(() => {
        manager.dispose();
        sinon.restore();
    });

    it('starts ffmpeg lazily on the first frame request, without a shell', async () => {
        expect(spawn.called).to.be.false;
        const { framePromise, proc } = await startAndGetProcess();
        expect(spawn.firstCall.args[0]).to.equal('/usr/bin/ffmpeg');
        expect(spawn.firstCall.args[2]).to.include({ shell: false, windowsHide: true });
        proc.stdout.emit('data', jpeg(1));
        const frame = await framePromise;
        expect(frame.seq).to.equal(1);
        expect([...frame.data]).to.eql([...jpeg(1)]);
        expect(manager.status).to.eql({ state: 'running', deviceName: 'USB Video', ffmpegVersion: '7.1' });
    });

    it('hands back only the newest frame and waits for a newer one after that', async () => {
        const { framePromise, proc } = await startAndGetProcess();
        proc.stdout.emit('data', jpeg(1));
        const first = await framePromise;

        //several frames arrive while the consumer is busy: it should skip straight to the newest
        proc.stdout.emit('data', Buffer.concat([jpeg(2), jpeg(3), jpeg(4)]));
        const newest = await manager.getFrame(first.seq);
        expect(newest.data[2]).to.equal(4);

        //nothing newer yet: the request waits for the next frame
        let resolved = false;
        const next = manager.getFrame(newest.seq).then((frame) => {
            resolved = true;
            return frame;
        });
        await sleep(10);
        expect(resolved).to.be.false;
        proc.stdout.emit('data', jpeg(5));
        expect((await next).data[2]).to.equal(5);
    });

    it('times out a frame request when no new frame arrives', async () => {
        const { framePromise, proc } = await startAndGetProcess();
        proc.stdout.emit('data', jpeg(1));
        const frame = await framePromise;
        try {
            await manager.getFrame(frame.seq, 20);
            expect.fail('should have timed out');
        } catch (e) {
            expect(e).to.be.instanceOf(VideoCaptureError);
            expect((e as VideoCaptureError).kind).to.equal('timeout');
        }
        //a timeout is not a failure of the capture itself
        expect(manager.status.state).to.equal('running');
    });

    it('shares one ffmpeg process between concurrent requests', async () => {
        const a = manager.getFrame(0);
        const b = manager.getFrame(0);
        await waitFor(() => processes.length > 0);
        await sleep(5);
        expect(spawn.callCount).to.equal(1);
        latestProcess().stdout.emit('data', jpeg(1));
        expect((await a).seq).to.equal(1);
        expect((await b).seq).to.equal(1);
    });

    it('reports ffmpegNotFound without spawning anything', async () => {
        locateFfmpeg.resolves(undefined);
        try {
            await manager.getFrame(0);
            expect.fail('should have rejected');
        } catch (e) {
            expect((e as VideoCaptureError).kind).to.equal('ffmpegNotFound');
        }
        expect(spawn.called).to.be.false;
        expect(manager.status.state).to.equal('error');
        //stays in error (no retry loop) until restarted
        try {
            await manager.getFrame(0);
            expect.fail('should have rejected');
        } catch (e) {
            expect((e as VideoCaptureError).kind).to.equal('ffmpegNotFound');
        }
        expect(locateFfmpeg.callCount).to.equal(1);
    });

    it('reports noDeviceSelected when no device is configured', async () => {
        config.deviceId = '';
        try {
            await manager.getFrame(0);
            expect.fail('should have rejected');
        } catch (e) {
            expect((e as VideoCaptureError).kind).to.equal('noDeviceSelected');
        }
        expect(spawn.called).to.be.false;
    });

    it('turns a missing device into a friendly error', async () => {
        const { framePromise, proc } = await startAndGetProcess();
        proc.stderr.emit('data', Buffer.from('[dshow @ 0000] Could not find video device with name [USB Video] among source devices of type video.\nvideo=USB Video: I/O error\n'));
        proc.exitCode = 1;
        proc.emit('exit', 1, null);
        try {
            await framePromise;
            expect.fail('should have rejected');
        } catch (e) {
            expect((e as VideoCaptureError).kind).to.equal('deviceFailed');
        }
        expect(manager.status).to.include({ state: 'error', errorKind: 'deviceFailed' });
        expect((manager.status as any).message).to.contain('was not found. Is it plugged in?');
    });

    it('errors when the device produces no video before the startup timeout', async () => {
        createManager({ startupTimeoutMs: 20 });
        const { framePromise, proc } = await startAndGetProcess();
        try {
            await framePromise;
            expect.fail('should have rejected');
        } catch (e) {
            expect((e as VideoCaptureError).kind).to.equal('deviceFailed');
        }
        expect(proc.kill.called).to.be.true;
        expect((manager.status as any).message).to.contain('No video was received');
    });

    it('transparently restarts ffmpeg when it dies mid-stream', async () => {
        const { framePromise, proc } = await startAndGetProcess();
        proc.stdout.emit('data', jpeg(1));
        const frame = await framePromise;

        const next = manager.getFrame(frame.seq);
        proc.exitCode = 1;
        proc.emit('exit', 1, null);
        expect(manager.status.state).to.equal('starting');

        await waitFor(() => processes.length === 2);
        expect(processes.length).to.equal(2);
        latestProcess().stdout.emit('data', jpeg(2));
        expect((await next).data[2]).to.equal(2);
        expect(manager.status.state).to.equal('running');
    });

    it('gives up when a device keeps dying right after it starts', async () => {
        manager.dispose();
        createManager({ maxAutoRestarts: 1, autoRestartDelayMs: 1 });
        const { framePromise, proc } = await startAndGetProcess();
        proc.stdout.emit('data', jpeg(1));
        await framePromise;

        proc.emit('exit', 1, null);
        await waitFor(() => processes.length === 2);
        //the restarted process streams a frame, then dies again within seconds: no restarts left
        latestProcess().stdout.emit('data', jpeg(2));
        latestProcess().emit('exit', 1, null);
        await sleep(10);
        expect(processes.length).to.equal(2);
        expect(manager.status).to.include({ state: 'error', errorKind: 'deviceFailed' });
    });

    it('does not restart a process that never streamed', async () => {
        const { framePromise, proc } = await startAndGetProcess();
        proc.emit('exit', 1, null);
        try {
            await framePromise;
        } catch { }
        await sleep(10);
        expect(processes.length).to.equal(1);
        expect(manager.status.state).to.equal('error');
    });

    it('ignores output from a process after it was stopped', async () => {
        const { framePromise, proc } = await startAndGetProcess();
        proc.stdout.emit('data', jpeg(1));
        await framePromise;
        manager.stop();
        expect(proc.kill.called).to.be.true;
        expect(manager.status.state).to.equal('stopped');
        proc.stdout.emit('data', jpeg(2));
        proc.emit('exit', 1, null);
        expect(manager.status.state).to.equal('stopped');
    });

    it('releases the device after nobody asks for frames for a while', async () => {
        const clock = sinon.useFakeTimers(1_000_000);
        try {
            const framePromise = manager.getFrame(0);
            //let the async start (locate) settle; it only awaits promises, not timers
            for (let i = 0; i < 50 && processes.length === 0; i++) {
                await Promise.resolve();
            }
            const proc = latestProcess();
            proc.stdout.emit('data', jpeg(1));
            await framePromise;

            clock.tick(9_000);
            expect(proc.kill.called).to.be.false;
            clock.tick(4_000);
            expect(proc.kill.called).to.be.true;
            expect(manager.status.state).to.equal('stopped');
        } finally {
            clock.restore();
        }
    });

    it('restart() clears an error and re-detects ffmpeg', async () => {
        locateFfmpeg.onFirstCall().resolves(undefined);
        try {
            await manager.getFrame(0);
        } catch { }
        expect(manager.status.state).to.equal('error');
        await manager.restart();
        expect(locateFfmpeg.callCount).to.equal(2);
        expect(spawn.calledOnce).to.be.true;
        expect(manager.status.state).to.equal('starting');
    });

    it('rejects pending requests when stopped', async () => {
        const { framePromise } = await startAndGetProcess();
        manager.stop();
        try {
            await framePromise;
            expect.fail('should have rejected');
        } catch (e) {
            expect((e as VideoCaptureError).kind).to.equal('stopped');
        }
    });
});
