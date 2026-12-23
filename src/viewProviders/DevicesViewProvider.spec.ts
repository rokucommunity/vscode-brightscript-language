import { expect } from 'chai';
import * as sinonImport from 'sinon';
import { EventEmitter } from 'eventemitter3';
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

import { DevicesViewProvider } from './DevicesViewProvider';
import { vscodeContextManager } from '../managers/VscodeContextManager';
import type { DeviceFilters } from '../deviceFilters';

if (!(vscode as any).TreeItemCollapsibleState) {
    (vscode as any).TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
}
if (!(vscode as any).ConfigurationTarget) {
    (vscode as any).ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 };
}

const FILTERS_SECTION = 'brightscript.devicesView.filters';

function ensureConfigStore(): Record<string, any> {
    (vscode.workspace as any)._configuration ??= {};
    return (vscode.workspace as any)._configuration;
}

function seedFilters(partial: Partial<DeviceFilters>): void {
    const store = ensureConfigStore();
    for (const [key, value] of Object.entries(partial)) {
        store[`${FILTERS_SECTION}.${key}`] = value;
    }
}

function clearFilters(): void {
    const store = ensureConfigStore();
    for (const key of Object.keys(store)) {
        if (key.startsWith(`${FILTERS_SECTION}.`)) {
            delete store[key];
        }
    }
}

function readSavedFilters(): Record<string, boolean> {
    const store = ensureConfigStore();
    const result: Record<string, boolean> = {};
    for (const key of Object.keys(store)) {
        if (key.startsWith(`${FILTERS_SECTION}.`)) {
            result[key.slice(FILTERS_SECTION.length + 1)] = store[key];
        }
    }
    return result;
}

let sinon: sinonImport.SinonSandbox;
beforeEach(() => {
    sinon = sinonImport.createSandbox();
});
afterEach(() => {
    sinon.restore();
});

describe('DevicesViewProvider', () => {
    function makeDevice(overrides: { key: string; ip?: string; isTv?: boolean; isStick?: boolean; deviceState?: string; lastDeviceState?: string; developerEnabled?: 'true' | 'false' | undefined; isConfigured?: boolean; serialNumber?: string; softwareVersion?: string; configuredIn?: string[]; isRce?: boolean }) {
        return {
            key: overrides.key,
            ip: overrides.isRce ? undefined : (overrides.ip ?? '1.2.3.4'),
            rce: overrides.isRce ? { id: 83, status: 'running' } : undefined,
            deviceState: overrides.deviceState ?? 'online',
            lastDeviceState: overrides.lastDeviceState ?? 'unknown',
            isConfigured: overrides.isConfigured ?? false,
            ...(overrides.serialNumber !== undefined ? { serialNumber: overrides.serialNumber } : {}),
            ...(overrides.configuredIn !== undefined ? { configuredIn: overrides.configuredIn } : {}),
            deviceInfo: {
                'is-tv': overrides.isTv ? 'true' : 'false',
                'is-stick': overrides.isStick ? 'true' : 'false',
                ...(overrides.softwareVersion !== undefined ? { 'software-version': overrides.softwareVersion } : {}),
                ...(overrides.developerEnabled !== undefined ? { 'developer-enabled': overrides.developerEnabled } : {})
            } as any
        } as any;
    }

    function getDeviceKeys(items: any[]): string[] {
        return items.filter(item => item.key !== undefined).map(item => item.key);
    }

    function createProvider(devices: any[], options?: { storedPasswords?: Record<string, string>; hiddenDeviceKeys?: string[] }) {
        let hiddenKeys = [...(options?.hiddenDeviceKeys ?? [])];
        const emitter = new EventEmitter();
        const deviceManager: any = {
            on: (event: string, handler: any) => emitter.on(event, handler),
            getAllDevices: () => devices,
            getDevice: (key: string) => devices.find(d => d.key === key),
            getDeviceDisplayName: (device: any) => device.key,
            getAddressLabel: (device: any) => (device.rce ? 'cloud emulator' : device.ip),
            getWebPortalUrl: (device: any) => (device.rce ? `https://developer.roku.com/cloud-emulator-bff/devices/${device.rce.id}/sideload/` : `http://${device.ip}`),
            getIconPath: () => undefined,
            hasDeviceCache: () => false,
            refresh: () => undefined,
            healthCheckDevice: () => Promise.resolve(),
            getHiddenDeviceKeys: () => new Set(hiddenKeys),
            isDeviceHidden: (key: string) => hiddenKeys.includes(key),
            hideDevice: (key: string) => {
                if (!hiddenKeys.includes(key)) {
                    hiddenKeys.push(key);
                }
                emitter.emit('devices-changed');
                return Promise.resolve();
            },
            unhideDevice: (key: string) => {
                hiddenKeys = hiddenKeys.filter(existing => existing !== key);
                emitter.emit('devices-changed');
                return Promise.resolve();
            },
            unhideAllDevices: () => {
                hiddenKeys = [];
                emitter.emit('devices-changed');
                return Promise.resolve();
            }
        };
        const credentialStore: any = {
            on: () => undefined,
            getPassword: (serialNumber: string) => Promise.resolve(options?.storedPasswords?.[serialNumber])
        };
        const provider = new DevicesViewProvider(deviceManager, credentialStore, vscode.context as any);
        return {
            provider: provider,
            deviceManager: deviceManager,
            emitter: emitter,
            getHiddenKeys: () => [...hiddenKeys]
        };
    }

    beforeEach(async () => {
        clearFilters();
        (vscode.workspace as any)._onDidChangeConfigurationEmitter?.removeAllListeners();
        //make sure no active device leaks in from a previous test (the context manager is a module
        //singleton and the provider seeds it from workspaceState)
        await vscode.context.workspaceState.update('activeDeviceKey', undefined);
        await vscodeContextManager.set('activeDeviceKey', '');
    });

    describe('applyFilters via getChildren', () => {
        it('with the default filters: shows online TV/STB/Stick, hides offline and dev-mode-disabled', async () => {
            const devices = [
                makeDevice({ key: 'tv-online', isTv: true }),
                makeDevice({ key: 'stick-online', isStick: true }),
                makeDevice({ key: 'stb-online' }),
                makeDevice({ key: 'stb-offline', deviceState: 'offline' }),
                makeDevice({ key: 'stb-nondev', developerEnabled: 'false' })
            ];
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['tv-online', 'stick-online', 'stb-online']);
        });

        it('hides TVs when the TV filter is off', async () => {
            const devices = [
                makeDevice({ key: 'tv1', isTv: true }),
                makeDevice({ key: 'stb1' }),
                makeDevice({ key: 'stick1', isStick: true })
            ];
            seedFilters({ tv: false });
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['stb1', 'stick1']);
        });

        it('hides offline devices when the offline filter is off (pending with prior online stays visible)', async () => {
            const devices = [
                makeDevice({ key: 'on1' }),
                makeDevice({ key: 'off1', deviceState: 'offline' }),
                makeDevice({ key: 'pending-was-online', deviceState: 'pending', lastDeviceState: 'online' }),
                makeDevice({ key: 'pending-first-load', deviceState: 'pending', lastDeviceState: 'unknown' })
            ];
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['on1', 'pending-was-online']);
        });

        it('hides online devices when the online filter is off (pending with prior online counts as online)', async () => {
            const devices = [
                makeDevice({ key: 'on1' }),
                makeDevice({ key: 'off1', deviceState: 'offline' }),
                makeDevice({ key: 'pending-was-online', deviceState: 'pending', lastDeviceState: 'online' }),
                makeDevice({ key: 'pending-first-load', deviceState: 'pending', lastDeviceState: 'unknown' })
            ];
            seedFilters({ online: false, offline: true });
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['off1', 'pending-first-load']);
        });

        it('treats missing developer-enabled as enabled', async () => {
            const devices = [
                makeDevice({ key: 'unknown' }),
                makeDevice({ key: 'explicit-on', developerEnabled: 'true' }),
                makeDevice({ key: 'explicit-off', developerEnabled: 'false' })
            ];
            seedFilters({ devModeEnabled: false, devModeDisabled: true, offline: true });
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['explicit-off']);
        });

        it('hides user-defined devices when the userDefined filter is off', async () => {
            const devices = [
                makeDevice({ key: 'configured1', isConfigured: true }),
                makeDevice({ key: 'discovered1', isConfigured: false })
            ];
            seedFilters({ userDefined: false });
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['discovered1']);
        });

        it('hides auto-detected devices when the autoDetected filter is off', async () => {
            const devices = [
                makeDevice({ key: 'configured1', isConfigured: true }),
                makeDevice({ key: 'discovered1', isConfigured: false })
            ];
            seedFilters({ autoDetected: false });
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['configured1']);
        });

        it('uses defaults when no filter settings are present', async () => {
            const devices = [makeDevice({ key: 'stb-online' })];
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['stb-online']);
        });
    });

    describe('filtered devices group', () => {
        const mixedDevices = () => [
            makeDevice({ key: 'off1', deviceState: 'offline' }),
            makeDevice({ key: 'on1' }),
            makeDevice({ key: 'off2', deviceState: 'offline' }),
            makeDevice({ key: 'on2' }),
            makeDevice({ key: 'nondev', developerEnabled: 'false' })
        ];

        it('omits the group when nothing is hidden', async () => {
            const { provider } = createProvider([makeDevice({ key: 'on1' }), makeDevice({ key: 'on2' })]);
            const items = await provider.getChildren();
            expect(items).to.have.lengthOf(2);
            expect(items.every(item => (item as any).contextValue !== 'filteredDevicesGroup')).to.be.true;
        });

        it('appends a collapsed group as the last root item with the hidden count', async () => {
            const { provider } = createProvider(mixedDevices());
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['on1', 'on2']);
            const group = items[items.length - 1];
            expect(items).to.have.lengthOf(3);
            expect(group.label).to.equal('Filtered Devices (3)');
            expect(group.contextValue).to.equal('filteredDevicesGroup');
            expect(group.id).to.equal('filteredDevicesGroup');
            expect(group.collapsibleState).to.equal((vscode as any).TreeItemCollapsibleState.Collapsed);
        });

        it('greys out the group label and icon while leaving device decorations unchanged', async () => {
            const { provider } = createProvider(mixedDevices());
            const items = await provider.getChildren();
            const group = items[items.length - 1];
            const decorationProvider = provider['decorationProvider'];

            expect(group.label).to.equal('Filtered Devices (3)');
            expect((group.iconPath as any).id).to.equal('filter');
            expect((group.iconPath as any).color.id).to.equal('descriptionForeground');

            const groupDecoration = decorationProvider.provideFileDecoration(group.resourceUri);
            expect((groupDecoration.color as any).id).to.equal('descriptionForeground');
            expect(groupDecoration.badge).to.be.undefined;
            expect(groupDecoration.tooltip).to.be.undefined;

            expect(decorationProvider.provideFileDecoration({ scheme: 'roku-device', path: '/on1' } as any)).to.be.undefined;
            expect((decorationProvider.provideFileDecoration({ scheme: 'roku-device', path: '/off1' } as any).color as any).id).to.equal('disabledForeground');
        });

        it('lists exactly the hidden devices in input order as group children', async () => {
            const { provider } = createProvider(mixedDevices());
            const items = await provider.getChildren();
            const children = await provider.getChildren(items[items.length - 1]);
            expect(getDeviceKeys(children)).to.deep.equal(['off1', 'off2', 'nondev']);
        });

        it('builds child rows identical to root rows and parents them to the group', async () => {
            const { provider } = createProvider(mixedDevices());
            const group = (await provider.getChildren()).pop();
            const children = await provider.getChildren(group);

            seedFilters({ offline: true, devModeDisabled: true });
            const { provider: showAllProvider } = createProvider(mixedDevices());
            const rootItems = await showAllProvider.getChildren();

            expect(children).to.have.lengthOf(3);
            for (const child of children) {
                const rootItem = rootItems.find(item => (item as any).key === (child as any).key);
                expect(child.contextValue).to.equal(rootItem.contextValue);
                expect(child.label).to.equal(rootItem.label);
                expect(child.collapsibleState).to.equal(rootItem.collapsibleState);
                expect(String(child.resourceUri)).to.equal(String(rootItem.resourceUri));
                expect(child.iconPath).to.equal(rootItem.iconPath);
                expect(child.tooltip).to.equal(rootItem.tooltip);
                expect(provider.getParent(child as any)).to.equal(group);
            }
            expect(showAllProvider.getParent(rootItems[0] as any)).to.be.null;
        });

        it('shows only the group when every device is hidden', async () => {
            const { provider } = createProvider([
                makeDevice({ key: 'off1', deviceState: 'offline' }),
                makeDevice({ key: 'off2', deviceState: 'offline' })
            ]);
            const items = await provider.getChildren();
            expect(items).to.have.lengthOf(1);
            expect(items[0].label).to.equal('Filtered Devices (2)');
            expect(getDeviceKeys(await provider.getChildren(items[0]))).to.deep.equal(['off1', 'off2']);
        });
    });

    describe('device tree structure', () => {
        it('builds a capability-token contextValue for a fully-capable device', async () => {
            const devices = [makeDevice({ key: 'tv1', isTv: true, softwareVersion: '15.3.4', serialNumber: 'SERIAL1' })];
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(items[0].contextValue).to.equal('device-local-notInUser-notInWorkspace-noPassword-isTv-canViewRegistry-canRestart-notActive-notHidden');
        });

        it('includes hasPassword and configured-in tokens, and gates version-specific tokens', async () => {
            const devices = [makeDevice({ key: 'stb1', softwareVersion: '12.0.0', serialNumber: 'SERIAL2', configuredIn: ['user', 'workspace'] })];
            const { provider } = createProvider(devices, { storedPasswords: { SERIAL2: 'secret' } });
            const items = await provider.getChildren();
            expect(items[0].contextValue).to.equal('device-local-inUser-inWorkspace-hasPassword-canViewRegistry-notActive-notHidden');
        });

        it('omits password and version-gated tokens when serial number and software version are unknown', async () => {
            const devices = [makeDevice({ key: 'stb1' })];
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(items[0].contextValue).to.equal('device-local-notInUser-notInWorkspace-notActive-notHidden');
        });

        it('builds a cloud contextValue without the settings tokens', async () => {
            //an rce tv with a serial + modern firmware: only the save-to-settings tokens are
            //absent - password, tv-input, registry, and restart capabilities all apply
            const devices = [makeDevice({ key: 's:ESN1', isRce: true, isTv: true, softwareVersion: '15.2.4', serialNumber: 'ESN1' })];
            const { provider } = createProvider(devices);
            const items = await provider.getChildren();
            expect(items[0].contextValue).to.equal('device-cloud-noPassword-isTv-canViewRegistry-canRestart-notActive-notHidden');
        });

        it('lists the cloud action items for an rce device', async () => {
            const devices = [makeDevice({ key: 's:ESN1', isRce: true, softwareVersion: '15.2.4', serialNumber: 'ESN1' })];
            const { provider } = createProvider(devices);
            const [deviceItem] = await provider.getChildren();

            const deviceChildren = await provider.getChildren(deviceItem);
            expect(deviceChildren.map(child => child.label)).to.deep.equal([
                '🔗 Open device web portal',
                '🔁 Restart Device',
                '🔄 Check for Software Updates',
                '📋 View Registry',
                '🔑 Set Device Password',
                '⭐ Set as Active Device',
                '📷 Capture Screenshot',
                '🎥 Watch Device',
                'Device Info'
            ]);

            //the web portal points at the developer.roku.com dev-installer page for this device id
            const webPortalItem = deviceChildren[0] as any;
            expect(webPortalItem.command.arguments).to.deep.equal(['https://developer.roku.com/cloud-emulator-bff/devices/83/sideload/']);
            //view registry and set-active address the device by key (there is no ip)
            expect((deviceChildren[3] as any).command.arguments).to.deep.equal([{ key: 's:ESN1' }]);
            expect((deviceChildren[5] as any).command.arguments).to.deep.equal([{ key: 's:ESN1' }]);
        });

        it('lists the action items followed by an expandable Device Info group holding the info fields', async () => {
            const devices = [makeDevice({ key: 'stb1' })];
            const { provider } = createProvider(devices);
            const [deviceItem] = await provider.getChildren();

            const deviceChildren = await provider.getChildren(deviceItem);
            expect(deviceChildren.map(child => child.label)).to.deep.equal([
                '🔗 Open device web portal',
                '⭐ Set as Active Device',
                '📷 Capture Screenshot',
                'Device Info'
            ]);

            const deviceInfoGroup = deviceChildren[deviceChildren.length - 1];
            expect(deviceInfoGroup.collapsibleState).to.equal((vscode as any).TreeItemCollapsibleState.Collapsed);

            const infoItems = await provider.getChildren(deviceInfoGroup);
            expect(infoItems.map(item => (item as any).key)).to.include.members(['is-tv', 'is-stick']);
            for (const infoItem of infoItems) {
                expect((infoItem as any).command?.command).to.equal('extension.brightscript.copyToClipboard');
            }
        });

        it('includes the version-gated and device-specific action items when the device supports them', async () => {
            const devices = [makeDevice({ key: 'tv1', isTv: true, softwareVersion: '15.3.4', serialNumber: 'SERIAL1' })];
            const { provider } = createProvider(devices, { storedPasswords: { SERIAL1: 'secret' } });
            const [deviceItem] = await provider.getChildren();

            const deviceChildren = await provider.getChildren(deviceItem);
            expect(deviceChildren.map(child => child.label)).to.deep.equal([
                '🔗 Open device web portal',
                '🔁 Restart Device',
                '🔄 Check for Software Updates',
                '📋 View Registry',
                '🔑 Change Device Password',
                '🗑️ Clear Device Password',
                '⭐ Set as Active Device',
                '📷 Capture Screenshot',
                '📺 Switch TV Input',
                'Device Info'
            ]);
        });
    });

    describe('active device indicator', () => {
        it('marks the active device with an isActive contextValue token', async () => {
            const devices = [
                makeDevice({ key: 'stb1', ip: '1.1.1.1' }),
                makeDevice({ key: 'stb2', ip: '2.2.2.2' })
            ];
            await vscode.context.workspaceState.update('activeDeviceKey', 'stb2');
            const { provider } = createProvider(devices);

            const items = await provider.getChildren();

            expect(items[0].contextValue).to.contain('-notActive');
            expect(items[1].contextValue).to.contain('-isActive');
        });

        it('shows a star decoration badge on the active device only', async () => {
            const devices = [
                makeDevice({ key: 'stb1', ip: '1.1.1.1' }),
                makeDevice({ key: 'stb2', ip: '2.2.2.2' })
            ];
            await vscode.context.workspaceState.update('activeDeviceKey', 'stb2');
            const { provider } = createProvider(devices);
            const decorationProvider = provider['decorationProvider'];

            const activeDecoration = decorationProvider.provideFileDecoration({ scheme: 'roku-device', path: '/stb2' } as any);
            expect(activeDecoration?.badge).to.equal('⭐');
            expect(activeDecoration?.tooltip).to.equal('Active device');
            //the badge is the colored element; the row label keeps its normal theme color
            expect(activeDecoration?.color).to.be.undefined;

            const inactiveDecoration = decorationProvider.provideFileDecoration({ scheme: 'roku-device', path: '/stb1' } as any);
            expect(inactiveDecoration?.badge).to.be.undefined;
            expect(inactiveDecoration?.color).to.be.undefined;
        });

        it('keeps the offline coloring alongside the active badge', async () => {
            const devices = [makeDevice({ key: 'stb1', ip: '1.1.1.1', deviceState: 'offline' })];
            await vscode.context.workspaceState.update('activeDeviceKey', 'stb1');
            const { provider } = createProvider(devices);

            const decoration = provider['decorationProvider'].provideFileDecoration({ scheme: 'roku-device', path: '/stb1' } as any);
            expect(decoration?.badge).to.equal('⭐');
            expect((decoration?.color as any)?.id).to.equal('disabledForeground');
        });

        it('moves the badge and refreshes the tree when the active device changes', async () => {
            const devices = [
                makeDevice({ key: 'stb1', ip: '1.1.1.1' }),
                makeDevice({ key: 'stb2', ip: '2.2.2.2' })
            ];
            await vscode.context.workspaceState.update('activeDeviceKey', 'stb1');
            const { provider } = createProvider(devices);
            const decorationProvider = provider['decorationProvider'];

            let treeChanges = 0;
            provider.onDidChangeTreeData(() => treeChanges++);

            await vscodeContextManager.set('activeDeviceKey', 'stb2');

            expect(treeChanges).to.equal(1);
            expect(decorationProvider.provideFileDecoration({ scheme: 'roku-device', path: '/stb1' } as any)?.badge).to.be.undefined;
            expect(decorationProvider.provideFileDecoration({ scheme: 'roku-device', path: '/stb2' } as any)?.badge).to.equal('⭐');
        });

        it('shows Clear Active Device instead of Set as Active Device on the active device row', async () => {
            const devices = [
                makeDevice({ key: 'stb1', ip: '1.1.1.1' }),
                makeDevice({ key: 'stb2', ip: '2.2.2.2' })
            ];
            await vscode.context.workspaceState.update('activeDeviceKey', 'stb2');
            const { provider } = createProvider(devices);
            const [inactiveItem, activeItem] = await provider.getChildren();

            const inactiveChildren = await provider.getChildren(inactiveItem);
            const setItem = inactiveChildren.find(child => child.label === '⭐ Set as Active Device');
            expect((setItem as any)?.command?.command).to.equal('extension.brightscript.setActiveDevice');
            expect(inactiveChildren.map(child => child.label)).to.not.include('⭐ Clear Active Device');

            const activeChildren = await provider.getChildren(activeItem);
            const clearItem = activeChildren.find(child => child.label === '⭐ Clear Active Device');
            expect((clearItem as any)?.command?.command).to.equal('extension.brightscript.clearActiveDevice');
            expect(activeChildren.map(child => child.label)).to.not.include('⭐ Set as Active Device');
        });

        it('shows no badge when the active host does not match any device', async () => {
            const devices = [makeDevice({ key: 'stb1', ip: '1.1.1.1' })];
            await vscode.context.workspaceState.update('activeDeviceKey', 's:UNKNOWN');
            const { provider } = createProvider(devices);

            const decoration = provider['decorationProvider'].provideFileDecoration({ scheme: 'roku-device', path: '/stb1' } as any);
            expect(decoration?.badge).to.be.undefined;
        });
    });

    describe('toggleFilter', () => {
        it('persists a non-default value into the matching settings key', async () => {
            const { provider } = createProvider([]);
            const treeChanged = sinon.spy();
            provider.onDidChangeTreeData(treeChanged);

            await provider.toggleFilter('tv');

            expect(readSavedFilters()).to.deep.equal({ tv: false });
            expect(treeChanged.called).to.be.true;
        });

        it('clears the settings key when toggled back to its default', async () => {
            const { provider } = createProvider([]);
            await provider.toggleFilter('online');
            expect(readSavedFilters()).to.deep.equal({ online: false });
            await provider.toggleFilter('online');
            expect(readSavedFilters()).to.deep.equal({});
        });

        it('records a toggled-on facet that defaults off', async () => {
            const { provider } = createProvider([]);
            await provider.toggleFilter('offline');
            expect(readSavedFilters()).to.deep.equal({ offline: true });
        });

        it('ignores keys that are not part of the filter set', async () => {
            const { provider } = createProvider([]);
            await provider.toggleFilter('nonexistent' as any);
            expect(readSavedFilters()).to.deep.equal({});
        });

        it('updates each facet under its own settings key', async () => {
            const { provider } = createProvider([]);
            await provider.toggleFilter('tv');
            await provider.toggleFilter('online');
            await provider.toggleFilter('offline');
            expect(readSavedFilters()).to.deep.equal({ tv: false, online: false, offline: true });
        });
    });

    describe('resetFilters', () => {
        it('clears every persisted filter override', async () => {
            const { provider } = createProvider([]);
            await provider.toggleFilter('tv');
            await provider.toggleFilter('online');
            await provider.toggleFilter('offline');
            expect(readSavedFilters()).to.deep.equal({ tv: false, online: false, offline: true });

            await provider.resetFilters();
            expect(readSavedFilters()).to.deep.equal({});
        });

        it('restores the live filter set to defaults and fires a tree change', async () => {
            const devices = [
                makeDevice({ key: 'tv1', isTv: true }),
                makeDevice({ key: 'stb1' })
            ];
            seedFilters({ tv: false });
            const { provider } = createProvider(devices);
            // Confirm seeded override is honored before the reset
            let items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['stb1']);

            const treeChanged = sinon.spy();
            provider.onDidChangeTreeData(treeChanged);

            await provider.resetFilters();

            expect(treeChanged.called).to.be.true;
            items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['tv1', 'stb1']);
        });

        it('is a no-op on persistence when nothing was overridden', async () => {
            const { provider } = createProvider([]);
            await provider.resetFilters();
            expect(readSavedFilters()).to.deep.equal({});
        });
    });

    describe('configuration change subscription', () => {
        it('reloads filters and fires a tree change when a filter setting changes externally', async () => {
            const { provider } = createProvider([
                makeDevice({ key: 'tv1', isTv: true }),
                makeDevice({ key: 'stb1' })
            ]);
            const treeChanged = sinon.spy();
            provider.onDidChangeTreeData(treeChanged);

            // Simulate another window writing this setting — directly update the store, then fire the event
            (vscode.workspace as any)._configuration[`${FILTERS_SECTION}.tv`] = false;
            (vscode.workspace as any)._onDidChangeConfigurationEmitter.emit('event', {
                affectsConfiguration: (section: string) => `${FILTERS_SECTION}.tv` === section || `${FILTERS_SECTION}.tv`.startsWith(`${section}.`)
            });

            expect(treeChanged.called).to.be.true;
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['stb1']);
        });

        it('ignores changes to unrelated configuration sections', () => {
            const { provider } = createProvider([]);
            const treeChanged = sinon.spy();
            provider.onDidChangeTreeData(treeChanged);

            (vscode.workspace as any)._onDidChangeConfigurationEmitter.emit('event', {
                affectsConfiguration: (_section: string) => false
            });

            expect(treeChanged.called).to.be.false;
        });

        it('does not fire a tree change when the reload yields the same values (self-write)', async () => {
            const { provider } = createProvider([]);
            await provider.toggleFilter('tv'); // toggles and emits change — provider already up to date
            const treeChanged = sinon.spy();
            provider.onDidChangeTreeData(treeChanged);

            // Fire another change event with the same settings still in place — reload sees no diff
            (vscode.workspace as any)._onDidChangeConfigurationEmitter.emit('event', {
                affectsConfiguration: (section: string) => `${FILTERS_SECTION}.tv` === section || `${FILTERS_SECTION}.tv`.startsWith(`${section}.`)
            });

            expect(treeChanged.called).to.be.false;
        });
    });

    describe('hidden devices', () => {
        it('demotes hidden devices to the Filtered Devices group by default', async () => {
            const devices = [makeDevice({ key: 'a' }), makeDevice({ key: 'b' })];
            const { provider } = createProvider(devices, { hiddenDeviceKeys: ['b'] });

            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['a']);
            const group = items[items.length - 1];
            expect(group.label).to.equal('Filtered Devices (1)');
            const children = await provider.getChildren(group);
            expect(getDeviceKeys(children)).to.deep.equal(['b']);
            //the demoted row offers Unhide rather than Hide
            expect(children[0].contextValue).to.contain('-isHidden');
        });

        it('groups hidden devices with devices excluded by other facets, in input order', async () => {
            const devices = [
                makeDevice({ key: 'a' }),
                makeDevice({ key: 'b' }),
                makeDevice({ key: 'off', deviceState: 'offline' })
            ];
            const { provider } = createProvider(devices, { hiddenDeviceKeys: ['b'] });

            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['a']);
            const group = items[items.length - 1];
            expect(group.label).to.equal('Filtered Devices (2)');
            expect(getDeviceKeys(await provider.getChildren(group))).to.deep.equal(['b', 'off']);
        });

        it('includes hidden devices when the hidden filter facet is on', async () => {
            seedFilters({ hidden: true });
            const devices = [makeDevice({ key: 'a' }), makeDevice({ key: 'b' })];
            const { provider } = createProvider(devices, { hiddenDeviceKeys: ['b'] });

            const items = await provider.getChildren();
            expect(items.map(item => (item as any).key)).to.deep.equal(['a', 'b']);
            //the revealed row offers Unhide rather than Hide
            expect(items[0].contextValue).to.contain('-notHidden');
            expect(items[1].contextValue).to.contain('-isHidden');
        });

        it('toggling the hidden facet reveals and re-hides devices', async () => {
            const devices = [makeDevice({ key: 'a' }), makeDevice({ key: 'b' })];
            const { provider } = createProvider(devices, { hiddenDeviceKeys: ['b'] });

            await provider.toggleFilter('hidden');
            expect((await provider.getChildren()).map(item => (item as any).key)).to.deep.equal(['a', 'b']);

            await provider.toggleFilter('hidden');
            expect(getDeviceKeys(await provider.getChildren())).to.deep.equal(['a']);
        });

        it('demotes a device once it is hidden through the device manager', async () => {
            const devices = [makeDevice({ key: 'a' }), makeDevice({ key: 'b' })];
            const { provider, deviceManager, getHiddenKeys } = createProvider(devices);

            await deviceManager.hideDevice('b');

            expect(getHiddenKeys()).to.deep.equal(['b']);
            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['a']);
            expect(getDeviceKeys(await provider.getChildren(items[items.length - 1]))).to.deep.equal(['b']);
        });

        it('restores a device to the tree once it is unhidden', async () => {
            const devices = [makeDevice({ key: 'a' }), makeDevice({ key: 'b' })];
            const { provider, deviceManager } = createProvider(devices, { hiddenDeviceKeys: ['b'] });

            await deviceManager.unhideDevice('b');

            expect((await provider.getChildren()).map(item => (item as any).key)).to.deep.equal(['a', 'b']);
        });

        it('fires a tree change when the hidden list changes', async () => {
            const { provider, deviceManager } = createProvider([makeDevice({ key: 'a' })]);
            const treeChanged = sinon.spy();
            provider.onDidChangeTreeData(treeChanged);

            await deviceManager.hideDevice('a');

            expect(treeChanged.called).to.be.true;
        });

        it('a hidden device stays in Filtered Devices when another facet would have shown it', async () => {
            //hidden is strict-AND with the rest, so turning on the offline facet doesn't reveal it
            seedFilters({ offline: true });
            const devices = [makeDevice({ key: 'a' }), makeDevice({ key: 'b', deviceState: 'offline' })];
            const { provider } = createProvider(devices, { hiddenDeviceKeys: ['b'] });

            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['a']);
            expect(getDeviceKeys(await provider.getChildren(items[items.length - 1]))).to.deep.equal(['b']);
        });

        it('lists a hidden device under Filtered Devices when the hidden facet is on but another facet excludes it', async () => {
            seedFilters({ hidden: true });
            const devices = [makeDevice({ key: 'a' }), makeDevice({ key: 'b', deviceState: 'offline' })];
            const { provider } = createProvider(devices, { hiddenDeviceKeys: ['b'] });

            const items = await provider.getChildren();
            expect(getDeviceKeys(items)).to.deep.equal(['a']);
            const children = await provider.getChildren(items[items.length - 1]);
            expect(getDeviceKeys(children)).to.deep.equal(['b']);
            expect(children[0].contextValue).to.contain('-isHidden');
        });
    });
});
