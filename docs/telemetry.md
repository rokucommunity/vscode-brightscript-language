# Telemetry

The extension sends a small amount of anonymous usage data, focused on which features get used and how often. The maintainers use it to decide what to work on next, and real usage numbers carry a lot of weight when asking Roku for platform features.

## What's sent
When a debug session starts, the extension records which launch options are turned on (for example, whether `bsConst` or `componentLibraries` is set, but not their values) and a few facts about the target device: its Roku OS version, debugger version, country, locale and UI resolution. It also records when you turn features like remote control mode on or off, but not what you send to the device. It doesn't send your code, file paths, passwords or IP addresses.

Every telemetry event, and every property it includes, is defined in one file: [`src/managers/TelemetryManager.ts`](https://github.com/rokucommunity/vscode-brightscript-language/blob/master/src/managers/TelemetryManager.ts). Other parts of the extension call into it to say which path a feature took (for example, how the target device was picked), but nothing is sent from anywhere else. If you have questions about any of it, [open an issue](https://github.com/rokucommunity/vscode-brightscript-language/issues).

## Turning it off
The extension follows VS Code's own telemetry setting. Set `telemetry.telemetryLevel` to `off` in your user settings to turn it off for VS Code and every extension that respects it. See [Disable telemetry reporting](https://code.visualstudio.com/docs/getstarted/telemetry#_disable-telemetry-reporting) in the VS Code docs.
