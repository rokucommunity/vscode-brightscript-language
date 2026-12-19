# Remote Control Mode

Remote control mode turns your keyboard into a Roku remote. While it's on, the arrow keys move around your app, **Enter** presses OK, **Escape** goes back, and typing sends text to the device, so you can test your app without picking up a physical remote.

## Turning it on and off
- Press **Ctrl+K** (**Cmd+K** on Mac).
- Click the remote icon in the status bar.

    ![Toggling remote control mode from the status bar](../images/remote-control-mode-status-bar.gif)

- Run **BrightScript: Toggle remote control mode** from the Command Palette.

    ![The remote control mode commands in the Command Palette](../images/remote-control-mode-command-palette.png)

The status bar item flashes while remote control mode is on. To stop the animation, set [`brightscript.remoteControlMode.enableActiveAnimation`](../extension-settings.md#brightscriptremotecontrolmodeenableactiveanimation) to `false`.

To turn it on automatically for every debug session, set [`remoteControlMode`](launch-configuration.md#remotecontrolmode) to `true` in your launch configuration. It turns on when the session starts and off when it ends.

## How it works
Remote control mode adds key bindings for most of the keys on a standard US keyboard. While it's on, those keys go to the Roku instead of the editor. Keys still work normally in the Command Palette, input boxes and search boxes.

Typing sends text, including shifted characters: **Shift+B** sends `B`. Letters, numbers and the symbols you can type with or without **Shift** are supported, but the numeric keypad isn't. To send other characters, such as accented letters, run **BrightScript: Send text characters to the Roku Device** (`extension.brightscript.sendRemoteText`) from the Command Palette. It remembers the text you've sent before, so you can resend it.

## Key bindings

| Windows / Linux | Mac | Roku button | Notes |
| --- | --- | --- | --- |
| `Up` / `Down` / `Left` / `Right` | same | Up / Down / Left / Right | |
| `Enter` | `Enter` | OK | |
| `Escape` or `Delete` | same | Back | |
| `Home`, `Shift+Escape` or `Ctrl+Escape` | `Home`, `Shift+Escape` or `Cmd+Escape` | Home | |
| `Backspace` | `Backspace` | Instant Replay | Also deletes a character in an on-screen keyboard |
| `Ctrl+Backspace` | `Cmd+Backspace` | Backspace | Deletes the character to the left of the cursor in an on-screen keyboard |
| `Ctrl+Enter` or `End` | `Cmd+Enter` or `End` | Play/Pause | |
| `Ctrl+Left` or `PageUp` | `Cmd+Left` or `PageUp` | Rewind | |
| `Ctrl+Right` or `PageDown` | `Cmd+Right` or `PageDown` | Fast Forward | |
| `Ctrl+8`, `Ctrl+Shift+8` or `Insert` | `Cmd+8`, `Cmd+Shift+8` or `Insert` | Star (Options) | |
| `MediaPlayPause` | same | Play/Pause | |
| `MediaTrackPrevious` | same | Rewind | |
| `MediaTrackNext` | same | Fast Forward | |
| `AudioVolumeMute` | same | Volume Mute | |

> [!NOTE]
> VS Code can't stop the media keys (the last four rows) from also controlling your computer, so they'll pause or skip whatever audio is playing.

Every binding is listed under `contributes.keybindings` in the extension's [package.json](https://github.com/rokucommunity/vscode-brightscript-language/blob/master/package.json).

## Customizing key bindings
Add your own bindings in [keybindings.json](https://code.visualstudio.com/docs/configure/keybindings#_advanced-customization). Every remote button has a command, such as `extension.brightscript.pressBackButton` or `extension.brightscript.pressHomeButton` (search for `press` in the Keyboard Shortcuts editor to see them all). Copy the `when` clause from this example so your binding only applies while remote control mode is on:

```json title="keybindings.json"
{
    "key": "Delete",
    "command": "extension.brightscript.pressBackButton",
    "when": "!searchInputBoxFocus && !findInputFocussed && !inCommandsPicker && !inQuickOpen && brightscript.isRemoteControlMode"
}
```
