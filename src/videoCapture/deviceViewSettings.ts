import * as vscode from 'vscode';
import type { VideoCaptureConfig } from './VideoCaptureManager';

export type ScreenshotSource = 'roku' | 'captureDevice';

export const deviceViewSettingsSection = 'brightscript.deviceView';

const resolutions = {
    '640x360': { width: 640, height: 360 },
    '960x540': { width: 960, height: 540 },
    '1280x720': { width: 1280, height: 720 },
    '1920x1080': { width: 1920, height: 1080 }
};

export class DeviceViewSettings {
    private getConfig() {
        return vscode.workspace.getConfiguration(deviceViewSettingsSection);
    }

    public getScreenshotSource(): ScreenshotSource {
        return this.getConfig().get<ScreenshotSource>('screenshotSource') === 'captureDevice' ? 'captureDevice' : 'roku';
    }

    /**
     * Turn an ffmpeg device id (`video=Name`, `Name:none`, `/dev/video0`) back into something readable
     */
    public getDeviceDisplayName(deviceId: string) {
        return (deviceId ?? '').replace(/^video=/i, '').replace(/:none$/i, '');
    }

    public getCaptureConfig(): VideoCaptureConfig {
        const config = this.getConfig();
        const deviceId = (config.get<string>('captureDevice.device') ?? '').trim();
        const resolution = resolutions[config.get<string>('captureDevice.resolution')] ?? resolutions['1280x720'];
        let frameRate = Number(config.get<number>('captureDevice.frameRate'));
        if (!Number.isFinite(frameRate) || frameRate <= 0) {
            frameRate = 30;
        }
        const extraInputArgs = config.get<string[]>('captureDevice.extraInputArgs');
        return {
            ffmpegPath: (config.get<string>('captureDevice.ffmpegPath') ?? '').trim(),
            deviceId: deviceId,
            deviceName: this.getDeviceDisplayName(deviceId),
            frameRate: Math.min(Math.round(frameRate), 120),
            width: resolution.width,
            height: resolution.height,
            extraInputArgs: Array.isArray(extraInputArgs) ? extraInputArgs.map(x => String(x)) : []
        };
    }

    /**
     * Update a `brightscript.deviceView.*` setting where it will actually take effect: the workspace
     * when the workspace already overrides it, otherwise user settings
     */
    public async update(key: string, value: any) {
        const config = this.getConfig();
        const inspected = config.inspect(key);
        const target = inspected?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await config.update(key, value, target);
    }
}

export const deviceViewSettings = new DeviceViewSettings();
