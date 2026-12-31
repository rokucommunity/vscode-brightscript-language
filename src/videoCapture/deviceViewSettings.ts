import * as vscode from 'vscode';
import type { VideoCaptureConfig } from './VideoCaptureManager';
import { ffmpegUtils } from './ffmpegUtils';

export type ScreenshotSource = 'roku' | 'captureDevice' | 'ffmpeg';

export const deviceViewSettingsSection = 'brightscript.deviceView';

const defaultResolution = { width: 1280, height: 720 };

export class DeviceViewSettings {
    private getConfig() {
        return vscode.workspace.getConfiguration(deviceViewSettingsSection);
    }

    public getScreenshotSource(): ScreenshotSource {
        const source = this.getConfig().get<ScreenshotSource>('screenshotSource');
        return source === 'captureDevice' || source === 'ffmpeg' ? source : 'roku';
    }

    /**
     * Turn an ffmpeg device id (`video=Name`, `Name:none`, `/dev/video0`) back into something readable
     */
    public getDeviceDisplayName(deviceId: string) {
        return (deviceId ?? '').replace(/^video=/i, '').replace(/:none$/i, '');
    }

    /**
     * `native` (no scaling) or `<width>x<height>`; anything else falls back to the default
     */
    private parseResolution(value: string | undefined): { width?: number; height?: number } {
        if (value?.trim().toLowerCase() === 'native') {
            return {};
        }
        const match = /^\s*([1-9]\d{1,3})\s*x\s*([1-9]\d{1,3})\s*$/i.exec(value ?? '');
        return match ? { width: Number(match[1]), height: Number(match[2]) } : defaultResolution;
    }

    private getStringArray(key: string) {
        const value = this.getConfig().get<string[]>(key);
        return Array.isArray(value) ? value.map(x => String(x)) : [];
    }

    public getCaptureConfig(): VideoCaptureConfig {
        const config = this.getConfig();
        const deviceId = (config.get<string>('captureDevice.device') ?? '').trim();
        const resolution = this.parseResolution(config.get<string>('captureDevice.resolution'));
        const kind = this.getScreenshotSource() === 'ffmpeg' ? 'ffmpeg' : 'captureDevice';
        const quality = Number(config.get<number>('captureDevice.quality') ?? 5);
        let frameRate = Number(config.get<number>('captureDevice.frameRate'));
        if (!Number.isFinite(frameRate) || frameRate <= 0) {
            frameRate = 30;
        }
        return {
            kind: kind,
            ffmpegPath: (config.get<string>('captureDevice.ffmpegPath') ?? '').trim(),
            deviceId: deviceId,
            deviceName: kind === 'ffmpeg' ? 'custom ffmpeg input' : this.getDeviceDisplayName(deviceId),
            customInputArgs: ffmpegUtils.normalizeCustomInput(this.getStringArray('ffmpegInput')),
            inputMode: (config.get<string>('captureDevice.inputMode') ?? '').trim(),
            frameRate: Math.min(Math.round(frameRate), 120),
            width: resolution.width,
            height: resolution.height,
            quality: Number.isFinite(quality) ? Math.min(Math.max(Math.round(quality), 2), 31) : 5,
            latencyMode: config.get<string>('captureDevice.latencyMode') === 'lowest' ? 'lowest' : 'balanced',
            extraInputArgs: this.getStringArray('captureDevice.extraInputArgs'),
            extraOutputArgs: this.getStringArray('captureDevice.extraOutputArgs')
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
