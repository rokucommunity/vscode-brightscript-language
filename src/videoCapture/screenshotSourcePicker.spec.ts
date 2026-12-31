import { expect } from 'chai';
import * as sinonImport from 'sinon';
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

import { ffmpegUtils } from './ffmpegUtils';
import { deviceViewSettings } from './deviceViewSettings';
import { screenshotSourcePicker, testPatternInput } from './screenshotSourcePicker';

describe('screenshotSourcePicker', () => {
    let sinon: sinonImport.SinonSandbox;
    let originalConfiguration: any;
    let showQuickPick: sinonImport.SinonStub;
    let updates: Record<string, any>;
    const context = { cloudDevices: [], hasCloudAccount: false };
    const ffmpeg = { path: '/usr/bin/ffmpeg', version: '7.1' };

    beforeEach(() => {
        sinon = sinonImport.createSandbox();
        originalConfiguration = vscode.workspace._configuration;
        vscode.workspace._configuration = {};
        updates = {};
        sinon.stub(deviceViewSettings, 'update').callsFake((key, value) => {
            updates[key] = value;
            return Promise.resolve();
        });
        sinon.stub(vscode.window, 'withProgress').callsFake((_options: any, action: any) => action());
        showQuickPick = sinon.stub(vscode.window, 'showQuickPick') as any;
        showQuickPick.resolves(undefined);
        sinon.stub(ffmpegUtils, 'locate').resolves(ffmpeg);
        sinon.stub(ffmpegUtils, 'listCaptureDevices').resolves([{ name: 'USB Video', id: 'video=USB Video' }]);
    });

    afterEach(() => {
        vscode.workspace._configuration = originalConfiguration;
        sinon.restore();
    });

    /**
     * Answer the nth quick pick by choosing the item whose label contains the text
     */
    function choose(...labels: string[]) {
        labels.forEach((label, i) => {
            showQuickPick.onCall(i).callsFake((items: any[]) => Promise.resolve(items.find(x => x.label.includes(label))));
        });
    }

    function offeredLabels(): string[] {
        return showQuickPick.firstCall.args[0].map(x => x.label);
    }

    it('still offers screenshots and cloud emulators when ffmpeg is missing', async () => {
        (ffmpegUtils.locate as sinonImport.SinonStub).resolves(undefined);
        choose('my-emulator');
        const device = { id: 5, name: 'my-emulator', status: 'running' };

        const result = await screenshotSourcePicker.pick({ cloudDevices: [device], hasCloudAccount: true });

        expect(result).to.eql({ source: 'cloud', device: device });
        expect(offeredLabels().join()).to.contain('Roku screenshots').and.to.contain('ffmpeg not found');
        expect(updates).to.eql({});
    });

    it('saves the picked capture device and forgets the previous device\'s mode', async () => {
        vscode.workspace._configuration['brightscript.deviceView.captureDevice.device'] = 'video=Other';
        choose('USB Video');

        expect(await screenshotSourcePicker.pick(context)).to.eql({ source: 'captureDevice' });

        expect(updates).to.eql({ 'captureDevice.inputMode': '', 'captureDevice.device': 'video=USB Video', 'screenshotSource': 'captureDevice' });
    });

    it('keeps the mode when the same device is picked again', async () => {
        vscode.workspace._configuration['brightscript.deviceView.captureDevice.device'] = 'USB Video';
        choose('USB Video');
        await screenshotSourcePicker.pick(context);
        expect(updates).not.to.have.property('captureDevice.inputMode');
    });

    it('sets up the test pattern', async () => {
        choose('Custom ffmpeg input', 'Test pattern');
        expect(await screenshotSourcePicker.pick(context)).to.eql({ source: 'ffmpeg' });
        expect(updates).to.eql({ 'ffmpegInput': testPatternInput, 'screenshotSource': 'ffmpeg' });
    });

    it('marks only the streaming cloud emulator as current', async () => {
        await screenshotSourcePicker.pick({ cloudDevices: [{ id: 5, name: 'my-emulator', status: 'running' }], activeCloudDeviceId: 5, hasCloudAccount: true });
        const current = showQuickPick.firstCall.args[0].filter(x => x.description === 'current').map(x => x.label);
        expect(current).to.eql(['$(cloud) my-emulator']);
    });

    describe('pickFfmpeg', () => {
        beforeEach(() => {
            sinon.stub(ffmpegUtils, 'locateAll').resolves([ffmpeg, { path: '/opt/ffmpeg', version: '6.0' }]);
        });

        it('saves the chosen binary', async () => {
            choose('ffmpeg 6.0');
            await screenshotSourcePicker.pickFfmpeg();
            expect(updates).to.eql({ 'captureDevice.ffmpegPath': '/opt/ffmpeg' });
        });

        it('can return to automatic detection', async () => {
            vscode.workspace._configuration['brightscript.deviceView.captureDevice.ffmpegPath'] = '/broken/ffmpeg';
            sinon.stub(ffmpegUtils, 'probe').resolves(undefined);
            choose('Detect automatically');
            await screenshotSourcePicker.pickFfmpeg();
            expect(offeredLabels().join()).to.contain('Not a working ffmpeg');
            expect(updates).to.eql({ 'captureDevice.ffmpegPath': '' });
        });
    });
});
