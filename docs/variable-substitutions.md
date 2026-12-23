# Variable Substitutions

Launch configurations support a few variables of their own, on top of VS Code's [built-in variables](https://code.visualstudio.com/docs/reference/variables-reference) like `${workspaceFolder}`. Most of them pick the device or password when the session starts, so one `launch.json` works for everyone on a team, whichever Roku they're using.

| Variable | Use it in | Resolves to |
| --- | --- | --- |
| [`${promptForHost}`](#promptforhost) | `host` | Your active device, or a device you pick when the session starts |
| [`${promptForPassword}`](#promptforpassword) | `password` | A password you type when the session starts |
| [`${activeHostPassword}`](#activehostpassword) | `password` | The password saved for the active device |
| `${host}` | `deepLinkUrl` | The device the session is using. See [Deep Linking](debugging/deep-linking.md). |
| `${env:NAME}` | any option | An environment variable, or a value from your [`.env` file](debugging/env-file.md) |

## `${promptForHost}`
This is the default for `host`. When the session starts:

1. If you've set an **active device** and it responds, the extension uses it without asking.
2. Otherwise, it shows the device picker, which lists the Roku devices found on your network, lets you type an IP address, and remembers the last device you used.

To set the active device, run **BrightScript: Set Active Device** from the Command Palette, or expand a device in the **Devices** panel and click **Set as Active Device**.

`${activeHost}` is an older name for `${promptForHost}`. It still works, but use `${promptForHost}` in new configurations.

## `${promptForPassword}`
This is the default for `password`. Before asking, the extension tries the passwords it already knows for the device: one you saved for it in the **Devices** panel, one set for it in [`brightscript.devices`](extension-settings.md#brightscriptdevices), the [`brightscript.defaultDevicePassword`](extension-settings.md#brightscriptdefaultdevicepassword) setting, and the last password that worked. It checks each one against the device and uses the first one it accepts. If none work, it asks, and asks again if the device rejects what you type.

## `${activeHostPassword}`
Uses the password you've saved for the active device. This is useful when your devices don't all share the same developer password:

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "host": "${promptForHost}",
    "password": "${activeHostPassword}"
}
```

To save a device's password, expand the device in the **Devices** panel and click **Set Device Password**. If the active device has no saved password, or the device rejects it, the extension falls back to the same steps as `${promptForPassword}`.
