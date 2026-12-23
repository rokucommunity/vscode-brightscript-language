import { expect } from 'chai';
import * as sinonImport from 'sinon';
import { EventEmitter } from 'eventemitter3';
import { rokuDeploy, RceManagementApiError } from 'roku-deploy';
import type { RceDevice, RceManagementClient } from 'roku-deploy';
import { vscode } from '../mockVscode.spec';
import { RceManager } from '../managers/RceManager';
import { RceManagementViewProvider } from './RceManagementViewProvider';
import { ViewProviderCommand } from './ViewProviderCommand';
import { ViewProviderEvent } from './ViewProviderEvent';
import { VscodeCommand } from '../commands/VscodeCommand';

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
beforeEach(() => {
    sinon = sinonImport.createSandbox();
});
afterEach(() => {
    sinon.restore();
});

function createFakeManagementClient() {
    return {
        getUserInfo: sinon.stub().resolves({ organisation: { maxProjectRuntime: 172800 } }),
        listDevices: sinon.stub(),
        createDevice: sinon.stub(),
        startDevice: sinon.stub(),
        stopDevice: sinon.stub(),
        listFirmwareVersions: sinon.stub(),
        listSnapshots: sinon.stub().resolves([]),
        getDeviceRuns: sinon.stub().resolves([]),
        updateDevice: sinon.stub(),
        deleteSnapshot: sinon.stub(),
        createSnapshot: sinon.stub()
    };
}

/**
 * RceManager with the client construction stubbed out so tests can control the management api responses
 */
class TestRceManager extends RceManager {
    public fakeManagementClient = createFakeManagementClient();

    protected override createClient(token: string): RceManagementClient {
        return this.fakeManagementClient as unknown as RceManagementClient;
    }
}

/**
 * Minimal stand-in for RceFinder: a real EventEmitter (so `.on`/`.off`/`.emit` behave exactly like the
 * genuine finder) with a stubbed `scan()` so tests can observe the transition watch's polling
 */
class FakeRceFinder extends EventEmitter {
    public scan = sinon.stub().resolves();
}

/**
 * Lets any pending microtasks (chained promise callbacks from a fire-and-forget async handler) settle
 * before assertions run
 */
function flushMicrotasks(): Promise<void> {
    return new Promise((resolve) => {
        setImmediate(resolve);
    });
}

describe('RceManagementViewProvider', () => {
    let rceManager: TestRceManager;
    let rceFinder: FakeRceFinder;
    let provider: RceManagementViewProvider;
    let postOrQueueMessage: sinonImport.SinonStub;

    beforeEach(() => {
        rceFinder = undefined;
    });

    function createProvider() {
        if (!rceFinder) {
            rceFinder = new FakeRceFinder();
        }
        provider = new RceManagementViewProvider(vscode.context, { rceManager: rceManager, rceFinder: rceFinder } as any);
        postOrQueueMessage = sinon.stub(provider as any, 'postOrQueueMessage');
        return provider;
    }

    function findResponseMessage(command: ViewProviderCommand) {
        return postOrQueueMessage.getCalls().find((call) => call.args[0].command === command)?.args[0];
    }

    function findEventMessages(event: ViewProviderEvent) {
        return postOrQueueMessage.getCalls().map((call) => call.args[0]).filter((message) => message.event === event);
    }

    afterEach(() => {
        provider?.dispose();
    });

    describe('getRceState', () => {
        it('includes account names in the state but never leaks tokens', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            await rceManager.addAccount('personal', 'token-personal');
            rceManager.fakeManagementClient.listDevices.resolves([]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.accounts).to.eql(['work', 'personal']);
            expect(responseMessage.response.activeAccountName).to.equal('personal');
            expect(JSON.stringify(responseMessage)).not.to.contain('token-work');
            expect(JSON.stringify(responseMessage)).not.to.contain('token-personal');
        });

        it('projects devices to the fields the webview renders, leaving the stream credentials behind', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([{
                id: 5,
                name: 'my-device',
                deviceType: 'tv',
                status: 'running',
                createdAt: '2026-01-01',
                firmwareVersionId: 'rce-fw:1',
                runningDevice: {
                    startedAt: '2026-01-02',
                    maxRuntime: 3600,
                    janusToken: 'janus-secret',
                    janusPin: '1234',
                    janusWebsocketUrl: 'wss://device.rce.roku.com/instance/abc/janus',
                    janusIceServers: [{ urls: ['turn:ice.rce.roku.com'], username: 'turn-user', credential: 'turn-secret' }],
                    instanceApiUrl: 'https://device.rce.roku.com/instance/abc'
                }
            }]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            const device = responseMessage.response.devices[0];
            expect(device).to.include({ id: 5, name: 'my-device', status: 'running', firmwareVersionId: 'rce-fw:1' });
            expect(device.runningDevice).to.eql({ startedAt: '2026-01-02', maxRuntime: 3600 });
            for (const secret of ['janus-secret', '1234', 'turn-user', 'turn-secret', 'instance/abc']) {
                expect(JSON.stringify(responseMessage)).not.to.contain(secret);
            }
        });

        it('leaves devices undefined when no account is configured', async () => {
            rceManager = new TestRceManager(vscode.context as any);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.hasToken).to.be.false;
            expect(responseMessage.response.devices).to.be.undefined;
            expect(rceManager.fakeManagementClient.listDevices.called).to.be.false;
        });

        it('includes the org runtime cap in the state payload and only fetches the user info once per token', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.maxProjectRuntimeSeconds).to.equal(172800);
            expect(rceManager.fakeManagementClient.getUserInfo.callCount).to.equal(1);
        });

        it('includes the firmware versions in the state payload and only fetches them once per token', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([]);
            rceManager.fakeManagementClient.listFirmwareVersions.resolves([
                { firmwareVersionId: 'rce-fw:1', deviceType: 'tv', displayName: '15.2.4 TV' }
            ]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.firmwareVersions).to.eql([
                { firmwareVersionId: 'rce-fw:1', deviceType: 'tv', displayName: '15.2.4 TV' }
            ]);
            expect(rceManager.fakeManagementClient.listFirmwareVersions.callCount).to.equal(1);
        });

        it('leaves the firmware versions undefined but still returns devices when the fetch fails', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listFirmwareVersions.rejects(new Error('firmware list unavailable'));
            rceManager.fakeManagementClient.listDevices.resolves([]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.firmwareVersions).to.be.undefined;
            expect(responseMessage.response.devices).to.eql([]);
        });

        it('refetches the org runtime cap and firmware list after the active account changes', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            await rceManager.addAccount('personal', 'token-personal');
            rceManager.fakeManagementClient.listDevices.resolves([]);
            rceManager.fakeManagementClient.listFirmwareVersions.resolves([
                { firmwareVersionId: 'rce-fw:1', deviceType: 'tv', displayName: '15.2.4 TV' }
            ]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);
            expect(rceManager.fakeManagementClient.getUserInfo.callCount).to.equal(1);
            expect(rceManager.fakeManagementClient.listFirmwareVersions.callCount).to.equal(1);

            //fires token-changed, which must clear both caches (the pushState it triggers refetches)
            await rceManager.setActiveAccount('work');
            await flushMicrotasks();

            expect(rceManager.fakeManagementClient.getUserInfo.callCount).to.equal(2);
            expect(rceManager.fakeManagementClient.listFirmwareVersions.callCount).to.equal(2);
        });

        it('leaves the runtime cap undefined but still returns devices when the user info fetch fails', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.getUserInfo.rejects(new Error('user info unavailable'));
            rceManager.fakeManagementClient.listDevices.resolves([]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.maxProjectRuntimeSeconds).to.be.undefined;
            expect(responseMessage.response.devices).to.eql([]);
        });

        it('returns the account state with an error instead of hanging when the api never answers', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            const neverSettles = new Promise<never>(() => { });
            rceManager.fakeManagementClient.getUserInfo.returns(neverSettles);
            rceManager.fakeManagementClient.listFirmwareVersions.returns(neverSettles);
            rceManager.fakeManagementClient.listDevices.returns(neverSettles);
            createProvider();
            const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            const handled = provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);
            //let the handler reach the timeout race before advancing the clock
            await flushMicrotasks();
            clock.tick(RceManagementViewProvider['apiTimeoutMs']);
            await handled;

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.accounts).to.eql(['work']);
            expect(responseMessage.response.devices).to.be.undefined;
            expect(responseMessage.response.error).to.contain('Could not reach the Cloud Emulator API');
        });

        it('tells the user to replace the token when the api rejects it', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.rejects(new RceManagementApiError('RCE management GET /devices failed (status 401)', {
                method: 'GET',
                path: '/devices',
                statusCode: 401
            }));
            createProvider();

            const message = { command: ViewProviderCommand.getRceState, context: {} };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceState](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceState);
            expect(responseMessage.response.accounts).to.eql(['work']);
            expect(responseMessage.response.error).to.contain('rejected this account\'s token');
        });
    });

    describe('onViewReady', () => {
        it('pushes the account state right away, before the api has answered', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.returns(new Promise<never>(() => { }));
            createProvider();

            provider['onViewReady']();
            await flushMicrotasks();

            const [accountState] = findEventMessages(ViewProviderEvent.onRceStateChanged);
            expect(accountState.context).to.include({ activeAccountName: 'work', hasToken: true, devicesLoading: true });
            expect(accountState.context.devices).to.be.undefined;
        });

        it('does not flag devices as loading when no account is configured', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            createProvider();

            provider['onViewReady']();
            await flushMicrotasks();

            const [accountState] = findEventMessages(ViewProviderEvent.onRceStateChanged);
            expect(accountState.context.hasToken).to.be.false;
            expect(accountState.context.devicesLoading).to.be.false;
        });
    });

    describe('startRceDevice', () => {
        it('responds with an error when no snapshotId is sent, without resolving a fallback snapshot itself', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            //a live snapshot and lastSnapshotId both exist, but the picker is the single source
            //of truth, so neither gets resolved here
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10, 20, 30], firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1', live: false },
                { id: 20, createdAt: '2026-01-02', firmwareVersionId: 'rce-fw:2', live: false },
                { id: 30, createdAt: '2026-01-03', firmwareVersionId: 'rce-fw:3', live: true }
            ]);

            createProvider();

            const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.startRceDevice);
            expect(responseMessage.error.message).to.contain('snapshot');
            expect(rceManager.fakeManagementClient.startDevice.called).to.be.false;
        });

        it('starts the device with the picker-sent snapshotId', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10, 20], firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1' },
                { id: 20, createdAt: '2026-01-02', firmwareVersionId: 'rce-fw:2' }
            ]);
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });

            createProvider();

            const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5, snapshotId: 20 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            const startDeviceArgs = rceManager.fakeManagementClient.startDevice.getCall(0).args;
            expect(startDeviceArgs[0].deviceId).to.equal(5);
            expect(startDeviceArgs[0].start.snapshotId).to.equal(20);
            expect(startDeviceArgs[0].start.firmwareVersionId).to.equal('rce-fw:2');
        });

        it('starts the device with the picker-sent firmware version without resolving one itself', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });

            createProvider();

            const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5, snapshotId: 10, firmwareVersionId: 'rce-fw:9' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            const startDeviceArgs = rceManager.fakeManagementClient.startDevice.getCall(0).args;
            expect(startDeviceArgs[0].start.firmwareVersionId).to.equal('rce-fw:9');
            //the fallback resolution never runs when the picker sent a firmware (it always consults
            //the snapshot list first)
            expect(rceManager.fakeManagementClient.listSnapshots.called).to.be.false;
        });

        it('passes the webview-selected max runtime through to startDevice', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });

            createProvider();

            const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5, snapshotId: 10, maxRuntimeSeconds: 8 * 3600 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            const startDeviceArgs = rceManager.fakeManagementClient.startDevice.getCall(0).args;
            expect(startDeviceArgs[0].start.maxRuntime).to.equal(8 * 3600);
        });

        it('defaults max runtime to one hour when the message does not carry one', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });

            createProvider();

            const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5, snapshotId: 10 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            const startDeviceArgs = rceManager.fakeManagementClient.startDevice.getCall(0).args;
            expect(startDeviceArgs[0].start.maxRuntime).to.equal(3600);
        });

        describe('free-trial start failures', () => {
            const startingDevice = { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1', status: 'shutdown' };

            //the same error roku-deploy's RceManagementClient rejects with for a non-2xx response
            function createApiError(statusCode: number, apiCode: string | undefined) {
                return new RceManagementApiError(`RCE management POST /devices/5/start failed (status ${statusCode}): server text`, {
                    method: 'POST', path: '/devices/5/start', statusCode: statusCode, apiCode: apiCode
                });
            }

            async function setUpRejectedStart(startError: Error, otherDevices: any[] = []) {
                rceManager = new TestRceManager(vscode.context as any);
                await rceManager.addAccount('work', 'token-work');
                rceManager.fakeManagementClient.listDevices.resolves([startingDevice, ...otherDevices]);
                rceManager.fakeManagementClient.listSnapshots.resolves([
                    { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1' }
                ]);
                rceManager.fakeManagementClient.startDevice.rejects(startError);
                createProvider();
            }

            async function startAndCaptureError(maxRuntimeSeconds = 3600): Promise<Error> {
                try {
                    await provider['startDeviceCore']({
                        managementClient: rceManager.fakeManagementClient as unknown as RceManagementClient,
                        device: startingDevice as any,
                        snapshotId: 10,
                        firmwareVersionId: 'rce-fw:1',
                        maxRuntimeSeconds: maxRuntimeSeconds
                    });
                } catch (error) {
                    return error as Error;
                }
                throw new Error('expected startDeviceCore to reject');
            }

            it('maps trial_exhausted to a friendly message', async () => {
                await setUpRejectedStart(createApiError(402, 'trial_exhausted'));
                const thrown = await startAndCaptureError();
                expect(thrown.message).to.equal('Your Cloud Emulator free trial has been used up. A paid plan is required to start devices.');
            });

            it('maps trial_exhausted_impersonation to an organisation message', async () => {
                await setUpRejectedStart(createApiError(402, 'trial_exhausted_impersonation'));
                const thrown = await startAndCaptureError();
                expect(thrown.message).to.equal('This organisation\'s Cloud Emulator free trial has been used up. A paid plan is required to start devices.');
            });

            it('names the running device for trial_device_run_limit', async () => {
                await setUpRejectedStart(createApiError(429, 'trial_device_run_limit'), [
                    { id: 6, name: 'busy-device', deviceType: 'tv', status: 'running' }
                ]);
                const thrown = await startAndCaptureError();
                expect(thrown.message).to.equal('Free-trial accounts can run one device at a time. Stop \'busy-device\' first.');
            });

            it('names a device that is still starting up for trial_device_run_limit', async () => {
                await setUpRejectedStart(createApiError(429, 'trial_device_run_limit'), [
                    { id: 7, name: 'idle-device', deviceType: 'tv', status: 'shutdown' },
                    { id: 6, name: 'starting-device', deviceType: 'tv', status: 'pending' }
                ]);
                const thrown = await startAndCaptureError();
                expect(thrown.message).to.equal('Free-trial accounts can run one device at a time. Stop \'starting-device\' first.');
            });

            it('falls back to a generic stop message when no running device is found', async () => {
                await setUpRejectedStart(createApiError(429, 'trial_device_run_limit'));
                const thrown = await startAndCaptureError();
                expect(thrown.message).to.equal('Free-trial accounts can run one device at a time. Stop the running device first.');
            });

            it('falls back to a generic stop message when the device list cannot be fetched', async () => {
                await setUpRejectedStart(createApiError(429, 'trial_device_run_limit'));
                rceManager.fakeManagementClient.listDevices.rejects(new Error('offline'));
                const thrown = await startAndCaptureError();
                expect(thrown.message).to.equal('Free-trial accounts can run one device at a time. Stop the running device first.');
            });

            it('maps trial_max_runtime_exceeded to a message naming the requested runtime', async () => {
                await setUpRejectedStart(createApiError(400, 'trial_max_runtime_exceeded'));
                const thrown = await startAndCaptureError(5400);
                expect(thrown.message).to.equal('The requested runtime (1h 30m) is longer than your remaining free-trial time. Start the device from the Cloud Emulator panel with a shorter runtime.');
            });

            it('formats a sub-hour runtime in minutes', async () => {
                await setUpRejectedStart(createApiError(400, 'trial_max_runtime_exceeded'));
                const thrown = await startAndCaptureError(1800);
                expect(thrown.message).to.contain('(30m)');
            });

            it('does not query devices for codes other than trial_device_run_limit', async () => {
                await setUpRejectedStart(createApiError(402, 'trial_exhausted'));
                rceManager.fakeManagementClient.listDevices.resetHistory();
                await startAndCaptureError();
                expect(rceManager.fakeManagementClient.listDevices.called).to.be.false;
            });

            it('does not map a 400 firmware error that has no trial code', async () => {
                const apiError = createApiError(400, 'firmware_not_found');
                await setUpRejectedStart(apiError);
                expect(await startAndCaptureError()).to.equal(apiError);
            });

            it('rethrows an error that only looks like an api error unchanged', async () => {
                //only real RceManagementApiError instances are mapped, not anything carrying a matching details bag
                const lookalike = Object.assign(new Error('lookalike'), { details: { statusCode: 402, apiCode: 'trial_exhausted' } });
                await setUpRejectedStart(lookalike);
                expect(await startAndCaptureError()).to.equal(lookalike);
            });

            it('rethrows an unmapped api error unchanged', async () => {
                const apiError = createApiError(409, 'device_busy');
                await setUpRejectedStart(apiError);
                expect(await startAndCaptureError()).to.equal(apiError);
            });

            it('rethrows an api error without an api code unchanged', async () => {
                const apiError = createApiError(503, undefined);
                await setUpRejectedStart(apiError);
                expect(await startAndCaptureError()).to.equal(apiError);
            });

            it('rethrows a plain error unchanged', async () => {
                const plainError = new Error('socket hang up');
                await setUpRejectedStart(plainError);
                expect(await startAndCaptureError()).to.equal(plainError);
            });

            it('carries the friendly message in the panel start response', async () => {
                await setUpRejectedStart(createApiError(402, 'trial_exhausted'));

                const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5, snapshotId: 10 } };
                await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

                const responseMessage = findResponseMessage(ViewProviderCommand.startRceDevice);
                expect(responseMessage.error.message).to.equal('Your Cloud Emulator free trial has been used up. A paid plan is required to start devices.');
            });
        });

        it('does not call startDevice when a replaces-live-snapshot confirmation is declined', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1' }
            ]);
            sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);

            createProvider();

            const message = {
                command: ViewProviderCommand.startRceDevice,
                context: { deviceId: 5, snapshotId: 10, snapshotName: 'my-snapshot', replacesLiveSnapshot: true }
            };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            expect(rceManager.fakeManagementClient.startDevice.called).to.be.false;
            const responseMessage = findResponseMessage(ViewProviderCommand.startRceDevice);
            expect(responseMessage.response.started).to.be.false;
            expect(responseMessage.error).to.be.undefined;
        });

        it('calls startDevice when a replaces-live-snapshot confirmation is confirmed', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1' }
            ]);
            sinon.stub(vscode.window, 'showWarningMessage').resolves('Continue');
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });

            createProvider();

            const message = {
                command: ViewProviderCommand.startRceDevice,
                context: { deviceId: 5, snapshotId: 10, snapshotName: 'my-snapshot', replacesLiveSnapshot: true }
            };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            expect(rceManager.fakeManagementClient.startDevice.calledWith(sinonImport.match({ deviceId: 5, start: sinonImport.match({ snapshotId: 10 }) }))).to.be.true;
        });

        it('does not show the confirm modal when replacesLiveSnapshot is not sent', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1' }
            ]);
            const showWarningMessage = sinon.stub(vscode.window, 'showWarningMessage');
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });

            createProvider();

            const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5, snapshotId: 10 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

            expect(showWarningMessage.called).to.be.false;
            expect(rceManager.fakeManagementClient.startDevice.called).to.be.true;
        });
    });

    describe('getRceDeviceDetails', () => {
        it('returns snapshots and runs', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listSnapshots.resolves([{ id: 20, createdAt: '2026-01-01' }]);
            rceManager.fakeManagementClient.getDeviceRuns.resolves([{ id: 1, instanceId: 1, status: 'completed' }]);

            createProvider();

            const message = { command: ViewProviderCommand.getRceDeviceDetails, context: { deviceId: 5 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.getRceDeviceDetails](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.getRceDeviceDetails);
            expect(responseMessage.response.snapshots).to.have.length(1);
            expect(responseMessage.response.runs).to.have.length(1);
        });

        it('returns an error instead of hanging when the api never answers', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            const neverSettles = new Promise<never>(() => { });
            rceManager.fakeManagementClient.listSnapshots.returns(neverSettles);
            rceManager.fakeManagementClient.getDeviceRuns.returns(neverSettles);
            createProvider();
            const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

            const message = { command: ViewProviderCommand.getRceDeviceDetails, context: { deviceId: 5 } };
            const handled = provider['messageCommandCallbacks'][ViewProviderCommand.getRceDeviceDetails](message);
            await flushMicrotasks();
            clock.tick(RceManagementViewProvider['apiTimeoutMs']);
            await handled;

            expect(findResponseMessage(ViewProviderCommand.getRceDeviceDetails).response.error).to.contain('Could not reach the Cloud Emulator API');
        });
    });

    describe('updateRceDevice', () => {
        it('calls updateDevice with the new name and note', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.updateDevice.resolves({ id: 5, name: 'renamed' });

            createProvider();

            const message = { command: ViewProviderCommand.updateRceDevice, context: { deviceId: 5, name: 'renamed', note: 'new note' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.updateRceDevice](message);

            const updateDeviceArgs = rceManager.fakeManagementClient.updateDevice.getCall(0).args;
            expect(updateDeviceArgs[0].deviceId).to.equal(5);
            expect(updateDeviceArgs[0].update.name).to.equal('renamed');
            expect(updateDeviceArgs[0].update.note).to.equal('new note');
        });
    });

    describe('deleteRceSnapshot', () => {
        it('does not call deleteSnapshot when the confirmation modal is cancelled', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 20, name: 'my-snapshot', createdAt: '2026-01-01', live: false, base: false }
            ]);
            sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);

            createProvider();

            const message = { command: ViewProviderCommand.deleteRceSnapshot, context: { deviceId: 5, snapshotId: 20, snapshotName: 'my-snapshot' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.deleteRceSnapshot](message);

            expect(rceManager.fakeManagementClient.deleteSnapshot.called).to.be.false;
            const responseMessage = findResponseMessage(ViewProviderCommand.deleteRceSnapshot);
            expect(responseMessage.response.deleted).to.be.false;
        });

        it('calls deleteSnapshot when the deletion is confirmed', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 20, name: 'my-snapshot', createdAt: '2026-01-01', live: false, base: false }
            ]);
            sinon.stub(vscode.window, 'showWarningMessage').resolves('Delete');
            rceManager.fakeManagementClient.deleteSnapshot.resolves();

            createProvider();

            const message = { command: ViewProviderCommand.deleteRceSnapshot, context: { deviceId: 5, snapshotId: 20, snapshotName: 'my-snapshot' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.deleteRceSnapshot](message);

            expect(rceManager.fakeManagementClient.deleteSnapshot.calledWith({ deviceId: 5, snapshotId: 20 })).to.be.true;
        });

        it('refuses to delete the live snapshot without showing the confirm modal', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 20, name: 'my-snapshot', createdAt: '2026-01-01', live: true, base: false }
            ]);
            const showWarningMessage = sinon.stub(vscode.window, 'showWarningMessage').resolves('Delete');

            createProvider();

            const message = { command: ViewProviderCommand.deleteRceSnapshot, context: { deviceId: 5, snapshotId: 20, snapshotName: 'my-snapshot' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.deleteRceSnapshot](message);

            expect(showWarningMessage.called).to.be.false;
            expect(rceManager.fakeManagementClient.deleteSnapshot.called).to.be.false;
            const responseMessage = findResponseMessage(ViewProviderCommand.deleteRceSnapshot);
            expect(responseMessage.error.message).to.contain('live');
            expect(responseMessage.error.message).not.to.contain('base');
        });

        it('refuses to delete the base snapshot without showing the confirm modal', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 20, name: 'my-snapshot', createdAt: '2026-01-01', live: false, base: true }
            ]);
            const showWarningMessage = sinon.stub(vscode.window, 'showWarningMessage').resolves('Delete');

            createProvider();

            const message = { command: ViewProviderCommand.deleteRceSnapshot, context: { deviceId: 5, snapshotId: 20, snapshotName: 'my-snapshot' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.deleteRceSnapshot](message);

            expect(showWarningMessage.called).to.be.false;
            expect(rceManager.fakeManagementClient.deleteSnapshot.called).to.be.false;
            const responseMessage = findResponseMessage(ViewProviderCommand.deleteRceSnapshot);
            expect(responseMessage.error.message).to.contain('base');
            expect(responseMessage.error.message).not.to.contain('live');
        });

        it('responds with an error and does not show the modal when the snapshot no longer exists', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listSnapshots.resolves([]);
            const showWarningMessage = sinon.stub(vscode.window, 'showWarningMessage').resolves('Delete');

            createProvider();

            const message = { command: ViewProviderCommand.deleteRceSnapshot, context: { deviceId: 5, snapshotId: 20, snapshotName: 'my-snapshot' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.deleteRceSnapshot](message);

            expect(showWarningMessage.called).to.be.false;
            expect(rceManager.fakeManagementClient.deleteSnapshot.called).to.be.false;
            const responseMessage = findResponseMessage(ViewProviderCommand.deleteRceSnapshot);
            expect(responseMessage.error.message).to.contain('no longer exists');
        });
    });

    describe('enableRceDevMode', () => {
        it('responds with an error and sends nothing when the device is not running', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', status: 'shutdown' }
            ]);
            const sendDeveloperSettingsCombo = sinon.stub(rokuDeploy, 'sendDeveloperSettingsCombo').resolves();

            createProvider();

            const message = { command: ViewProviderCommand.enableRceDevMode, context: { deviceId: 5 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.enableRceDevMode](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.enableRceDevMode);
            expect(responseMessage.error.message).to.contain('must be running');
            expect(sendDeveloperSettingsCombo.called).to.be.false;
        });

        it('responds with an error and sends nothing when a running device has no instanceApiUrl', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', status: 'running', runningDevice: {} }
            ]);
            const sendDeveloperSettingsCombo = sinon.stub(rokuDeploy, 'sendDeveloperSettingsCombo').resolves();

            createProvider();

            const message = { command: ViewProviderCommand.enableRceDevMode, context: { deviceId: 5 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.enableRceDevMode](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.enableRceDevMode);
            expect(responseMessage.error.message).to.contain('must be running');
            expect(sendDeveloperSettingsCombo.called).to.be.false;
        });

        it('sends the developer-settings combo to a running device with an instance api url', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                {
                    id: 5,
                    name: 'my-device',
                    deviceType: 'tv',
                    status: 'running',
                    runningDevice: { instanceApiUrl: 'https://device.rce.roku.com/instance/abc' }
                }
            ]);
            const sendDeveloperSettingsCombo = sinon.stub(rokuDeploy, 'sendDeveloperSettingsCombo').resolves();

            createProvider();

            const message = { command: ViewProviderCommand.enableRceDevMode, context: { deviceId: 5 } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.enableRceDevMode](message);

            expect(sendDeveloperSettingsCombo.calledOnce).to.be.true;
            expect(sendDeveloperSettingsCombo.firstCall.args[0]).to.eql({
                device: {
                    instanceUrl: 'https://device.rce.roku.com/instance/abc',
                    rceToken: 'token-work'
                }
            });
            const responseMessage = findResponseMessage(ViewProviderCommand.enableRceDevMode);
            expect(responseMessage.response.success).to.be.true;
        });
    });

    describe('createRceSnapshot', () => {
        it('creates the snapshot and responds with it', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([]);
            rceManager.fakeManagementClient.createSnapshot.resolves({ id: 42, name: 'before-testing' });

            createProvider();

            const message = { command: ViewProviderCommand.createRceSnapshot, context: { deviceId: 5, name: 'before-testing', note: 'clean install' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.createRceSnapshot](message);

            const createSnapshotArgs = rceManager.fakeManagementClient.createSnapshot.getCall(0).args;
            expect(createSnapshotArgs[0].deviceId).to.equal(5);
            expect(createSnapshotArgs[0].snapshot).to.eql({ name: 'before-testing', note: 'clean install' });
            const responseMessage = findResponseMessage(ViewProviderCommand.createRceSnapshot);
            expect(responseMessage.response.snapshot).to.eql({ id: 42, name: 'before-testing' });
        });

        it('responds with an error when the create fails', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([]);
            rceManager.fakeManagementClient.createSnapshot.rejects(new Error('snapshot limit reached'));

            createProvider();

            const message = { command: ViewProviderCommand.createRceSnapshot, context: { deviceId: 5, name: 'before-testing' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.createRceSnapshot](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.createRceSnapshot);
            expect(responseMessage.error.message).to.equal('snapshot limit reached');
        });
    });

    describe('watchRceDevice', () => {
        it('opens the video editor tab command with the device id and name', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([]);
            const executeCommand = sinon.stub(vscode.commands, 'executeCommand').resolves();

            createProvider();

            const message = { command: ViewProviderCommand.watchRceDevice, context: { deviceId: 5, deviceName: 'my-device' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.watchRceDevice](message);

            expect(executeCommand.calledOnce).to.be.true;
            expect(executeCommand.getCall(0).args).to.eql([VscodeCommand.rceWatchDeviceInEditor, 5, 'my-device']);

            const responseMessage = findResponseMessage(ViewProviderCommand.watchRceDevice);
            expect(responseMessage.response.success).to.be.true;
        });

        it('responds with an error when the editor command rejects', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([]);
            sinon.stub(vscode.commands, 'executeCommand').rejects(new Error('editor exploded'));

            createProvider();

            const message = { command: ViewProviderCommand.watchRceDevice, context: { deviceId: 5, deviceName: 'my-device' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.watchRceDevice](message);

            const responseMessage = findResponseMessage(ViewProviderCommand.watchRceDevice);
            expect(responseMessage.error.message).to.equal('editor exploded');
        });

        it('registers rceWatchDeviceById as an internal command that resolves and shows the same stream config', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                {
                    id: 5,
                    name: 'my-device',
                    deviceType: 'tv',
                    status: 'running',
                    runningDevice: {
                        janusWebsocketUrl: 'wss://device.rce.roku.com/instance/abc/janus',
                        janusId: 7,
                        janusIceServers: []
                    }
                }
            ]);
            const registeredCommands = new Map<string, (...args: any[]) => any>();
            (sinon.stub(vscode.commands, 'registerCommand') as sinon.SinonStub).callsFake((commandId: string, callback: any) => {
                registeredCommands.set(commandId, callback);
                return { dispose: () => { } };
            });
            const executeCommand = sinon.stub(vscode.commands, 'executeCommand').resolves();

            createProvider();

            await registeredCommands.get(VscodeCommand.rceWatchDeviceById)(5);

            expect(executeCommand.calledOnce).to.be.true;
            const executeCommandArgs = executeCommand.getCall(0).args as any[];
            expect(executeCommandArgs[0]).to.equal(VscodeCommand.rokuDeviceViewShowRceStream);
            expect(executeCommandArgs[1].deviceId).to.equal(5);
        });

        it('rejects from rceWatchDeviceById when the device is not running, without posting a response', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', status: 'shutdown' }
            ]);
            const registeredCommands = new Map<string, (...args: any[]) => any>();
            (sinon.stub(vscode.commands, 'registerCommand') as sinon.SinonStub).callsFake((commandId: string, callback: any) => {
                registeredCommands.set(commandId, callback);
                return { dispose: () => { } };
            });
            sinon.stub(vscode.commands, 'executeCommand').resolves();

            createProvider();

            let caughtError: Error;
            try {
                await registeredCommands.get(VscodeCommand.rceWatchDeviceById)(5);
            } catch (error) {
                caughtError = error as Error;
            }
            expect(caughtError?.message).to.contain('is not running');
        });
    });

    describe('rceStartDeviceById', () => {
        function stubRegisterCommand() {
            const registeredCommands = new Map<string, (...args: any[]) => any>();
            (sinon.stub(vscode.commands, 'registerCommand') as sinon.SinonStub).callsFake((commandId: string, callback: any) => {
                registeredCommands.set(commandId, callback);
                return { dispose: () => { } };
            });
            return registeredCommands;
        }

        it('starts from the ready live snapshot without showing a confirmation modal', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1', live: false, ready: true },
                { id: 20, createdAt: '2026-01-02', firmwareVersionId: 'rce-fw:2', live: true, ready: true }
            ]);
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });
            const showWarningMessage = sinon.stub(vscode.window, 'showWarningMessage');
            const registeredCommands = stubRegisterCommand();

            createProvider();

            await registeredCommands.get(VscodeCommand.rceStartDeviceById)(5);

            const startDeviceArgs = rceManager.fakeManagementClient.startDevice.getCall(0).args;
            expect(startDeviceArgs[0].start.snapshotId).to.equal(20);
            expect(startDeviceArgs[0].start.firmwareVersionId).to.equal('rce-fw:2');
            expect(showWarningMessage.called).to.be.false;
        });

        it('falls back to the first ready snapshot when the live snapshot is not ready', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1', live: false, ready: true },
                { id: 20, createdAt: '2026-01-02', firmwareVersionId: 'rce-fw:2', live: true, ready: false }
            ]);
            rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });
            const registeredCommands = stubRegisterCommand();

            createProvider();

            await registeredCommands.get(VscodeCommand.rceStartDeviceById)(5);

            const startDeviceArgs = rceManager.fakeManagementClient.startDevice.getCall(0).args;
            expect(startDeviceArgs[0].start.snapshotId).to.equal(10);
        });

        it('throws when the device has no ready snapshot, without calling startDevice', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', firmwareVersionId: 'rce-fw:1' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1', live: true, ready: false }
            ]);
            const registeredCommands = stubRegisterCommand();

            createProvider();

            let caughtError: Error;
            try {
                await registeredCommands.get(VscodeCommand.rceStartDeviceById)(5);
            } catch (error) {
                caughtError = error as Error;
            }
            expect(caughtError?.message).to.contain('no ready snapshot');
            expect(rceManager.fakeManagementClient.startDevice.called).to.be.false;
        });

        it('throws the friendly free-trial message so the video tab and Device View can show it', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');
            rceManager.fakeManagementClient.listDevices.resolves([
                { id: 5, name: 'my-device', deviceType: 'tv', firmwareVersionId: 'rce-fw:1', status: 'shutdown' }
            ]);
            rceManager.fakeManagementClient.listSnapshots.resolves([
                { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1', live: true }
            ]);
            rceManager.fakeManagementClient.startDevice.rejects(new RceManagementApiError('RCE management POST /devices/5/start failed (status 400): too long', {
                method: 'POST', path: '/devices/5/start', statusCode: 400, apiCode: 'trial_max_runtime_exceeded'
            }));
            const registeredCommands = stubRegisterCommand();

            createProvider();

            let caughtError: Error;
            try {
                await registeredCommands.get(VscodeCommand.rceStartDeviceById)(5);
            } catch (error) {
                caughtError = error as Error;
            }
            expect(caughtError?.message).to.equal('The requested runtime (1h) is longer than your remaining free-trial time. Start the device from the Cloud Emulator panel with a shorter runtime.');
        });

        it('starts the finder transition watch on success', async () => {
            const clock = sinon.useFakeTimers();
            try {
                rceManager = new TestRceManager(vscode.context as any);
                await rceManager.addAccount('work', 'token-work');
                rceManager.fakeManagementClient.listDevices.resolves([
                    { id: 5, name: 'my-device', deviceType: 'tv', firmwareVersionId: 'rce-fw:1' }
                ]);
                rceManager.fakeManagementClient.listSnapshots.resolves([
                    { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1', live: true, ready: true }
                ]);
                rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });
                const registeredCommands = stubRegisterCommand();

                createProvider();

                await registeredCommands.get(VscodeCommand.rceStartDeviceById)(5);

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs']);
                expect(rceFinder.scan.callCount).to.equal(1);
            } finally {
                clock.restore();
            }
        });
    });

    describe('rceStopDeviceById', () => {
        it('stops the device by id and starts the finder transition watch', async () => {
            const clock = sinon.useFakeTimers();
            try {
                rceManager = new TestRceManager(vscode.context as any);
                await rceManager.addAccount('work', 'token-work');
                rceManager.fakeManagementClient.stopDevice.resolves({ id: 5 });
                const registeredCommands = new Map<string, (...args: any[]) => any>();
                (sinon.stub(vscode.commands, 'registerCommand') as sinon.SinonStub).callsFake((commandId: string, callback: any) => {
                    registeredCommands.set(commandId, callback);
                    return { dispose: () => { } };
                });

                createProvider();

                await registeredCommands.get(VscodeCommand.rceStopDeviceById)(5);

                expect(rceManager.fakeManagementClient.stopDevice.calledWith({ deviceId: 5 })).to.be.true;

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs']);
                expect(rceFinder.scan.callCount).to.equal(1);
            } finally {
                clock.restore();
            }
        });

        it('throws when no account is configured', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            const registeredCommands = new Map<string, (...args: any[]) => any>();
            (sinon.stub(vscode.commands, 'registerCommand') as sinon.SinonStub).callsFake((commandId: string, callback: any) => {
                registeredCommands.set(commandId, callback);
                return { dispose: () => { } };
            });

            createProvider();

            let caughtError: Error;
            try {
                await registeredCommands.get(VscodeCommand.rceStopDeviceById)(5);
            } catch (error) {
                caughtError = error as Error;
            }
            expect(caughtError?.message).to.contain('No active Cloud Emulator account');
        });
    });

    describe('runRceAccountCommand', () => {
        it('executes the matching rce vscode command', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            rceManager.fakeManagementClient.listDevices.resolves([]);

            createProvider();
            const executeCommand = sinon.stub(vscode.commands, 'executeCommand').resolves();

            const message = { command: ViewProviderCommand.runRceAccountCommand, context: { command: 'switchAccount' } };
            await provider['messageCommandCallbacks'][ViewProviderCommand.runRceAccountCommand](message);

            expect(executeCommand.calledOnce).to.be.true;
            const executeCommandArgs = executeCommand.getCall(0).args as any[];
            expect(executeCommandArgs[0]).to.equal('extension.brightscript.rce.switchAccount');
        });

        it('rejects a command that is not on the allowlist and never calls executeCommand', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            rceManager.fakeManagementClient.listDevices.resolves([]);

            createProvider();
            const executeCommand = sinon.stub(vscode.commands, 'executeCommand').resolves();

            let receivedMessage;
            sinon.stub(provider as any, 'postMessage').callsFake((message) => {
                receivedMessage = message;
                return Promise.resolve();
            });

            let onDidReceiveMessageCallback;
            const view = {
                webview: {
                    onDidReceiveMessage: (callback) => {
                        onDidReceiveMessageCallback = callback;
                    },
                    postMessage: () => Promise.resolve()
                }
            };
            await provider['resolveWebviewView'](view as any, {} as any, {} as any);

            await onDidReceiveMessageCallback({
                command: ViewProviderCommand.runRceAccountCommand,
                context: { command: 'deleteEverything' }
            });

            expect(executeCommand.called).to.be.false;
            expect(receivedMessage.error.message).to.contain('deleteEverything');
        });
    });

    describe('finder devices event', () => {
        it('pushes onRceStateChanged with the emitted devices without calling listDevices', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');

            createProvider();

            const emittedDevices: RceDevice[] = [
                { id: 5, name: 'my-device', deviceType: 'tv', status: 'running', createdAt: '2026-01-01' }
            ];
            rceFinder.emit('devices', emittedDevices);
            await flushMicrotasks();

            const eventMessages = findEventMessages(ViewProviderEvent.onRceStateChanged);
            expect(eventMessages.length).to.be.greaterThan(0);
            const pushedDevices = eventMessages[eventMessages.length - 1].context.devices;
            expect(pushedDevices).to.have.length(1);
            expect(pushedDevices[0]).to.include({ id: 5, name: 'my-device', deviceType: 'tv', status: 'running', createdAt: '2026-01-01' });
            expect(rceManager.fakeManagementClient.listDevices.called).to.be.false;
        });

        it('posts refreshing true on scanStarted and refreshing false once devices arrive', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            await rceManager.addAccount('work', 'token-work');

            createProvider();

            rceFinder.emit('scanStarted');
            const refreshingMessages = findEventMessages(ViewProviderEvent.onRceRefreshingChanged);
            expect(refreshingMessages.map((message) => message.context.refreshing)).to.eql([true]);

            rceFinder.emit('devices', []);
            await flushMicrotasks();

            expect(findEventMessages(ViewProviderEvent.onRceRefreshingChanged).map((message) => message.context.refreshing)).to.eql([true, false]);
        });

        it('posts refreshing false when the finder reports a scan error', () => {
            rceManager = new TestRceManager(vscode.context as any);
            createProvider();

            rceFinder.emit('scanStarted');
            rceFinder.emit('error', new Error('boom'));

            expect(findEventMessages(ViewProviderEvent.onRceRefreshingChanged).map((message) => message.context.refreshing)).to.eql([true, false]);
        });

        it('does not show background retries as refreshing until a scan succeeds again', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            createProvider();
            const refreshingStates = () => findEventMessages(ViewProviderEvent.onRceRefreshingChanged).map((message) => message.context.refreshing);

            rceFinder.emit('scanStarted');
            rceFinder.emit('error', new Error('no response after 20 seconds'));
            rceFinder.emit('scanStarted');
            expect(refreshingStates()).to.eql([true, false]);

            rceFinder.emit('devices', []);
            await flushMicrotasks();
            rceFinder.emit('scanStarted');
            expect(refreshingStates()).to.eql([true, false, false, true]);
        });
    });

    describe('transition watch', () => {
        it('starts polling the finder after a successful start, on the documented interval', async () => {
            const clock = sinon.useFakeTimers();
            try {
                rceManager = new TestRceManager(vscode.context as any);
                await rceManager.addAccount('work', 'token-work');
                rceManager.fakeManagementClient.listDevices.resolves([
                    { id: 5, name: 'my-device', deviceType: 'tv', lastSnapshotId: 10, snapshots: [10], firmwareVersionId: 'rce-fw:1' }
                ]);
                rceManager.fakeManagementClient.listSnapshots.resolves([
                    { id: 10, createdAt: '2026-01-01', firmwareVersionId: 'rce-fw:1' }
                ]);
                rceManager.fakeManagementClient.startDevice.resolves({ id: 5 });

                createProvider();

                const message = { command: ViewProviderCommand.startRceDevice, context: { deviceId: 5, snapshotId: 10 } };
                await provider['messageCommandCallbacks'][ViewProviderCommand.startRceDevice](message);

                expect(rceFinder.scan.called).to.be.false;

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs']);
                expect(rceFinder.scan.callCount).to.equal(1);

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs']);
                expect(rceFinder.scan.callCount).to.equal(2);
            } finally {
                clock.restore();
            }
        });

        it('stops polling once a finder emission shows no device pending', () => {
            const clock = sinon.useFakeTimers();
            try {
                rceManager = new TestRceManager(vscode.context as any);
                createProvider();

                provider['startTransitionWatch']();
                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs']);
                expect(rceFinder.scan.callCount).to.equal(1);

                //stopTransitionWatchIfSettled runs synchronously inside handleFinderDevices, so the
                //watch is already stopped by the time this call returns; no need to await anything
                provider['handleFinderDevices']([{ id: 5, name: 'my-device', deviceType: 'tv', status: 'running', createdAt: '2026-01-01' }]);

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs'] * 2);
                expect(rceFinder.scan.callCount).to.equal(1);
            } finally {
                clock.restore();
            }
        });

        it('keeps polling while a device is still pending', () => {
            const clock = sinon.useFakeTimers();
            try {
                rceManager = new TestRceManager(vscode.context as any);
                createProvider();

                provider['startTransitionWatch']();
                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs']);
                expect(rceFinder.scan.callCount).to.equal(1);

                provider['handleFinderDevices']([{ id: 5, name: 'my-device', deviceType: 'tv', status: 'pending', createdAt: '2026-01-01' }]);

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs']);
                expect(rceFinder.scan.callCount).to.equal(2);
            } finally {
                clock.restore();
            }
        });

        it('stops after the safety timeout even when a device never stops being pending', () => {
            const clock = sinon.useFakeTimers();
            try {
                rceManager = new TestRceManager(vscode.context as any);
                createProvider();

                provider['startTransitionWatch']();
                clock.tick(RceManagementViewProvider['transitionWatchTimeoutMs']);
                const callCountAtTimeout = rceFinder.scan.callCount;

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs'] * 2);
                expect(rceFinder.scan.callCount).to.equal(callCountAtTimeout);
            } finally {
                clock.restore();
            }
        });
    });

    describe('dispose', () => {
        it('unsubscribes from token-changed notifications', async () => {
            rceManager = new TestRceManager(vscode.context as any);
            rceManager.fakeManagementClient.listDevices.resolves([]);

            createProvider();
            provider.dispose();

            await rceManager.addAccount('work', 'token-work');

            expect(postOrQueueMessage.called).to.be.false;
        });

        it('clears the transition watch and unsubscribes from the finder devices event', () => {
            const clock = sinon.useFakeTimers();
            try {
                rceManager = new TestRceManager(vscode.context as any);
                createProvider();

                provider['startTransitionWatch']();
                provider.dispose();

                clock.tick(RceManagementViewProvider['transitionWatchIntervalMs'] * 3);
                expect(rceFinder.scan.called).to.be.false;

                postOrQueueMessage.resetHistory();
                //dispose() already removed the 'devices' listener, so this emit reaches no handler at all
                rceFinder.emit('devices', [{ id: 5, name: 'my-device', deviceType: 'tv', status: 'running', createdAt: '2026-01-01' }]);

                expect(postOrQueueMessage.called).to.be.false;
            } finally {
                clock.restore();
            }
        });
    });
});
