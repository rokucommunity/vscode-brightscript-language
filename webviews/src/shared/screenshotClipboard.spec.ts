import { expect } from 'chai';
import { createSandbox } from 'sinon';
import { intermediary } from '../ExtensionIntermediary';
import { ViewProviderCommand } from '../../../src/viewProviders/ViewProviderCommand';
import { copyImageToClipboard, copyRceStreamScreenshot, requestScreenshot } from './screenshotClipboard';

describe('screenshotClipboard', () => {
    const sinon = createSandbox();
    let sendCommand: sinon.SinonStub;
    let clipboardWrites: Array<Record<string, Blob>>;
    let clipboardError: Error | undefined;
    const globals = globalThis as any;
    const originals: Record<string, PropertyDescriptor | undefined> = {};

    function setGlobal(name: string, value: unknown) {
        if (!(name in originals)) {
            originals[name] = Object.getOwnPropertyDescriptor(globals, name);
        }
        Object.defineProperty(globals, name, { value: value, configurable: true, writable: true });
    }

    /** The messages the webview sent to the extension host via `showScreenshotMessage` */
    function reportedMessages() {
        return sendCommand.getCalls()
            .filter((call) => call.args[0] === ViewProviderCommand.showScreenshotMessage)
            .map((call) => call.args[1] as { severity: string; message: string });
    }

    function mockHostScreenshot(response: unknown) {
        sendCommand.withArgs(ViewProviderCommand.getScreenshot).resolves(response);
    }

    beforeEach(() => {
        clipboardWrites = [];
        clipboardError = undefined;
        sendCommand = sinon.stub(intermediary, 'sendCommand').resolves({});
        setGlobal('ClipboardItem', class {
            constructor(public items: Record<string, Blob>) { }
        });
        setGlobal('navigator', {
            clipboard: {
                write: (items: Array<{ items: Record<string, Blob> }>) => {
                    if (clipboardError) {
                        return Promise.reject(clipboardError);
                    }
                    clipboardWrites.push(items[0].items);
                    return Promise.resolve();
                }
            }
        });
    });

    afterEach(() => {
        sinon.restore();
        for (const [name, descriptor] of Object.entries(originals)) {
            if (descriptor) {
                Object.defineProperty(globals, name, descriptor);
            } else {
                delete globals[name];
            }
            delete originals[name];
        }
    });

    describe('requestScreenshot', () => {
        it('labels a png response as image/png and passes the capture delay through', async () => {
            mockHostScreenshot({ success: true, bytes: new Uint8Array([1, 2]).buffer, format: 'png', nextCaptureDelay: 750 });

            const result = await requestScreenshot({ streaming: false });

            expect(result.success).to.be.true;
            expect(result.blob.type).to.equal('image/png');
            expect(result.blob.size).to.equal(2);
            expect(result.nextCaptureDelay).to.equal(750);
            expect(sendCommand.calledWith(ViewProviderCommand.getScreenshot, { streaming: false })).to.be.true;
        });

        it('labels a jpg response as image/jpeg', async () => {
            mockHostScreenshot({ success: true, bytes: new Uint8Array([1]).buffer, format: 'jpg' });

            expect((await requestScreenshot({ streaming: true })).blob.type).to.equal('image/jpeg');
        });

        it('resolves with the host message instead of throwing when the capture fails', async () => {
            mockHostScreenshot({ success: false, message: 'device offline' });

            expect(await requestScreenshot({ streaming: false })).to.eql({ success: false, message: 'device offline' });
        });
    });

    describe('copyImageToClipboard', () => {
        it('writes a png straight to the clipboard', async () => {
            const image = new Blob([new Uint8Array([1])], { type: 'image/png' });

            expect(await copyImageToClipboard(image)).to.be.true;

            expect(clipboardWrites).to.have.length(1);
            expect(clipboardWrites[0]['image/png']).to.equal(image);
            expect(reportedMessages()).to.eql([]);
        });

        it('reports the error and returns false when the clipboard write fails', async () => {
            clipboardError = new Error('document is not focused');

            const copied = await copyImageToClipboard(new Blob([new Uint8Array([1])], { type: 'image/png' }));

            expect(copied).to.be.false;
            expect(reportedMessages()).to.eql([{ severity: 'error', message: 'Failed to copy the screenshot: document is not focused' }]);
        });

        it('reports the error instead of writing when a non-png image cannot be converted', async () => {
            //no createImageBitmap in the test environment, so conversion fails like it would for corrupt data
            setGlobal('createImageBitmap', () => Promise.reject(new Error('bad image')));

            const copied = await copyImageToClipboard(new Blob([new Uint8Array([1])], { type: 'image/jpeg' }));

            expect(copied).to.be.false;
            expect(clipboardWrites).to.eql([]);
            expect(reportedMessages()[0].message).to.equal('Failed to copy the screenshot: bad image');
        });
    });

    describe('copyRceStreamScreenshot', () => {
        const pngBytes = new Uint8Array([1, 2, 3]).buffer;

        it('copies the real screenshot and does not touch the video frame', async () => {
            mockHostScreenshot({ success: true, bytes: pngBytes, format: 'png' });
            const captureVideoFrame = sinon.stub().resolves(new Blob([], { type: 'image/png' }));

            await copyRceStreamScreenshot(captureVideoFrame);

            expect(sendCommand.calledWith(ViewProviderCommand.getScreenshot, { streaming: true })).to.be.true;
            expect(captureVideoFrame.called).to.be.false;
            expect(clipboardWrites).to.have.length(1);
            expect(clipboardWrites[0]['image/png'].size).to.equal(3);
            expect(reportedMessages()).to.eql([]);
        });

        it('falls back to the video frame and says why the screenshot failed', async () => {
            mockHostScreenshot({ success: false, message: 'password required' });
            const frame = new Blob([new Uint8Array([7])], { type: 'image/png' });

            await copyRceStreamScreenshot(() => Promise.resolve(frame));

            expect(clipboardWrites[0]['image/png']).to.equal(frame);
            expect(reportedMessages()).to.eql([{ severity: 'information', message: 'Copied the video frame; screenshot failed: password required' }]);
        });

        it('falls back to the video frame when the request itself rejects', async () => {
            sendCommand.withArgs(ViewProviderCommand.getScreenshot).rejects(new Error('channel closed'));
            const frame = new Blob([new Uint8Array([7])], { type: 'image/png' });

            await copyRceStreamScreenshot(() => Promise.resolve(frame));

            expect(clipboardWrites).to.have.length(1);
            expect(reportedMessages()[0].message).to.equal('Copied the video frame; screenshot failed: channel closed');
        });

        it('reports an error when neither a screenshot nor a video frame is available', async () => {
            mockHostScreenshot({ success: false, message: 'password required' });

            await copyRceStreamScreenshot(() => Promise.resolve(undefined));

            expect(clipboardWrites).to.eql([]);
            expect(reportedMessages()).to.eql([{ severity: 'error', message: 'Unable to copy a screenshot: password required' }]);
        });

        it('treats a throwing video frame capture like a missing one', async () => {
            mockHostScreenshot({ success: false });

            await copyRceStreamScreenshot(() => Promise.reject(new Error('canvas tainted')));

            expect(clipboardWrites).to.eql([]);
            expect(reportedMessages()).to.eql([{ severity: 'error', message: 'Unable to copy a screenshot.' }]);
        });

        it('does not claim the frame was copied when the clipboard write fails', async () => {
            mockHostScreenshot({ success: false, message: 'x' });
            clipboardError = new Error('denied');

            await copyRceStreamScreenshot(() => Promise.resolve(new Blob([new Uint8Array([7])], { type: 'image/png' })));

            const messages = reportedMessages();
            expect(messages).to.have.length(1);
            expect(messages[0].severity).to.equal('error');
        });
    });
});
