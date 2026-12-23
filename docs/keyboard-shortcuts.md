# Keyboard Shortcuts

These are the shortcuts the extension adds. To change one, run **Preferences: Open Keyboard Shortcuts** from the Command Palette and search for the command ID.

## Editing

| Windows / Linux | Mac | Command ID | What it does |
| --- | --- | --- | --- |
| `Ctrl+Shift+V` | `Ctrl+Shift+V` | `brighterscript.showPreview` | Preview the BrightScript that the current BrighterScript (`.bs`) file compiles to |

The standard VS Code shortcuts work for BrightScript too: **F12** for go to definition, **Alt+F12** to peek it, **Shift+F12** for find all references, and **Ctrl+Shift+O** (**Cmd+Shift+O**) for the symbols in the current file.

## BrightScript Log output

These work in the **BrightScript Log** output panel. See [Device logs](features.md#device-logs) for what each filter does.

| Windows / Linux | Mac | Command ID | What it does |
| --- | --- | --- | --- |
| `Ctrl+L` | `Ctrl+L` | `extension.brightscript.markLogOutput` | Add a marker line to the log |
| `Ctrl+Alt+K` | `Ctrl+Option+K` | `extension.brightscript.clearLogOutput` | Clear the log |
| `Win+Ctrl+L` | `Cmd+Ctrl+L` | `extension.brightscript.setOutputLogLevelFilter` | Filter the log by log level |
| `Win+Ctrl+I` | `Cmd+Ctrl+I` | `extension.brightscript.setOutputIncludeFilter` | Show only lines that contain some text |
| `Win+Ctrl+X` | `Cmd+Ctrl+X` | `extension.brightscript.setOutputExcludeFilter` | Hide lines that contain some text |

## Remote control mode

| Windows / Linux | Mac | Command ID | What it does |
| --- | --- | --- | --- |
| `Ctrl+K` | `Cmd+K` | `extension.brightscript.toggleRemoteControlMode` | Turn [remote control mode](debugging/remote-control-mode.md) on or off |

While remote control mode is on, most other keys are sent to the Roku instead of the editor. See [Remote Control Mode](debugging/remote-control-mode.md#key-bindings) for the full list.
