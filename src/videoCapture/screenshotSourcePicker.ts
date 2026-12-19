import * as vscode from 'vscode';
import type { FfmpegInfo } from './ffmpegUtils';
import { ffmpegUtils } from './ffmpegUtils';
import { deviceViewSettings, deviceViewSettingsSection } from './deviceViewSettings';

export const ffmpegDownloadUrl = 'https://ffmpeg.org/download.html';

/**
 * The one-line install command for the platform's usual package manager
 */
export function getFfmpegInstallCommand(platform: NodeJS.Platform = process.platform): { label: string; command: string } | undefined {
    if (platform === 'win32') {
        return { label: 'Install with winget', command: 'winget install --id Gyan.FFmpeg -e' };
    } else if (platform === 'darwin') {
        return { label: 'Install with Homebrew', command: 'brew install ffmpeg' };
    } else if (platform === 'linux') {
        return { label: 'Install with apt', command: 'sudo apt install ffmpeg' };
    }
    return undefined;
}

export class ScreenshotSourcePicker {
    /**
     * Explain that ffmpeg is missing and offer every way forward: install it, point at an existing
     * binary, or read the download page. Resolves with the ffmpeg that was located, if any.
     */
    public async promptForMissingFfmpeg(message = 'Streaming from a capture device requires ffmpeg, which was not found.'): Promise<FfmpegInfo | undefined> {
        const install = getFfmpegInstallCommand();
        const locate = 'Locate ffmpeg...';
        const download = 'Download Page';
        const choice = await vscode.window.showWarningMessage(
            message,
            ...[install?.label, locate, download].filter(x => !!x)
        );
        if (choice && choice === install?.label) {
            const terminal = vscode.window.createTerminal({ name: 'Install ffmpeg' });
            terminal.show();
            terminal.sendText(install.command, true);
            void vscode.window.showInformationMessage('Once ffmpeg finishes installing, select the capture device again (Device View: Select Screenshot Source).');
        } else if (choice === locate) {
            return this.locateFfmpeg();
        } else if (choice === download) {
            await vscode.env.openExternal(vscode.Uri.parse(ffmpegDownloadUrl));
        }
        return undefined;
    }

    /**
     * Let the user browse to an ffmpeg executable, verify it runs, and save it to settings
     */
    public async locateFfmpeg(): Promise<FfmpegInfo | undefined> {
        const uris = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            title: 'Select the ffmpeg executable',
            openLabel: 'Use this ffmpeg',
            filters: process.platform === 'win32' ? { 'Executables': ['exe'] } : undefined
        });
        const selectedPath = uris?.[0]?.fsPath;
        if (!selectedPath) {
            return undefined;
        }
        const info = await ffmpegUtils.probe(selectedPath);
        if (!info) {
            void vscode.window.showErrorMessage(`'${selectedPath}' does not appear to be a working ffmpeg executable.`);
            return undefined;
        }
        await deviceViewSettings.update('captureDevice.ffmpegPath', selectedPath);
        void vscode.window.showInformationMessage(`Using ffmpeg ${info.version}`);
        return info;
    }

    /**
     * Quick pick between the Roku's own screenshot API and any capture devices ffmpeg can see
     */
    public async pick(): Promise<void> {
        const captureConfig = deviceViewSettings.getCaptureConfig();
        const currentSource = deviceViewSettings.getScreenshotSource();

        let ffmpeg = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Looking for ffmpeg...'
        }, () => ffmpegUtils.locate(captureConfig.ffmpegPath));

        if (!ffmpeg) {
            const message = captureConfig.ffmpegPath
                ? `ffmpeg could not be run from the configured path '${captureConfig.ffmpegPath}'.`
                : undefined;
            ffmpeg = await this.promptForMissingFfmpeg(message);
        }

        const devices = ffmpeg ? await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Looking for capture devices...'
        }, () => ffmpegUtils.listCaptureDevices(ffmpeg.path)) : [];

        type Item = vscode.QuickPickItem & { action?: 'roku' | 'device' | 'settings' | 'locate'; deviceId?: string };
        const isCurrent = (source: string, deviceId?: string) => {
            return source === currentSource && (source === 'roku' || deviceId === captureConfig.deviceId || deviceViewSettings.getDeviceDisplayName(deviceId) === captureConfig.deviceName);
        };

        const items: Item[] = [{
            label: '$(device-desktop) Roku screenshots',
            description: isCurrent('roku') ? 'current' : undefined,
            detail: 'Uses the device\'s screenshot API. Needs a sideloaded dev channel and pauses during deploys.',
            action: 'roku'
        }, {
            label: 'Capture devices',
            kind: vscode.QuickPickItemKind.Separator
        }];

        if (!ffmpeg) {
            items.push({ label: '$(warning) ffmpeg not found', detail: 'Locate an existing ffmpeg executable', action: 'locate' });
        } else if (devices.length === 0) {
            items.push({ label: '$(info) No capture devices found', detail: 'Connect an HDMI capture device (UVC) between your Roku and TV, then try again.', action: 'settings' });
        } else {
            for (const device of devices) {
                items.push({
                    label: `$(device-camera-video) ${device.name}`,
                    description: isCurrent('captureDevice', device.id) ? 'current' : undefined,
                    detail: 'Live, low-latency video through ffmpeg. Works without a sideloaded channel and during deploys.',
                    action: 'device',
                    deviceId: device.id
                });
            }
        }
        items.push({ label: '', kind: vscode.QuickPickItemKind.Separator }, {
            label: '$(gear) Capture device settings...',
            action: 'settings'
        });

        const choice = await vscode.window.showQuickPick(items, {
            title: 'Device View: Screenshot Source',
            placeHolder: ffmpeg ? `ffmpeg ${ffmpeg.version}` : 'ffmpeg not found'
        });

        if (choice?.action === 'roku') {
            await deviceViewSettings.update('screenshotSource', 'roku');
        } else if (choice?.action === 'device') {
            await deviceViewSettings.update('captureDevice.device', choice.deviceId);
            await deviceViewSettings.update('screenshotSource', 'captureDevice');
        } else if (choice?.action === 'locate') {
            if (await this.locateFfmpeg()) {
                return this.pick();
            }
        } else if (choice?.action === 'settings') {
            await vscode.commands.executeCommand('workbench.action.openSettings', deviceViewSettingsSection);
        }
    }
}

export const screenshotSourcePicker = new ScreenshotSourcePicker();
