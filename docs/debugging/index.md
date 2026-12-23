# Debugging Setup

You can launch a project without any configuration: open the **Run and Debug** view and click **Debug Roku Project**, and the extension asks for a device and password. For anything you launch more than once, save those choices in a `launch.json` file. This page covers the parts of that file most projects need. Every option is listed in the [Launch Configuration](launch-configuration.md) reference.

## What happens when you launch
When you press **F5**, the extension:

1. Runs your `preLaunchTask`, if you set one (for example, your build).
2. Copies the files listed in [`files`](launch-configuration.md#files) from [`rootDir`](launch-configuration.md#rootdir) into a staging folder, and applies launch-time changes there, such as [`bsConst`](bs-const.md) values or the [RALE tracker task](rale.md). Your own files are never modified.
3. Zips the staging folder and side-loads it onto the Roku as the dev app, replacing whatever dev app was installed.
4. Connects the debugger, and streams the device's output to the **Debug Console**.

## A basic `launch.json`
Create `.vscode/launch.json` in your workspace. If your `manifest` is at the root of the workspace, this is all you need:

```json title=".vscode/launch.json"
{
    "version": "0.2.0",
    "configurations": [
        {
            "type": "brightscript",
            "request": "launch",
            "name": "BrightScript Debug: Launch",
            "host": "${promptForHost}",
            "password": "${promptForPassword}",
            "rootDir": "${workspaceFolder}"
        }
    ]
}
```

`${promptForHost}` uses your active device, or asks you to pick one from the devices found on your network. You can also put an IP address here directly. See [Variable Substitutions](../variable-substitutions.md) for the other prompts, and [.env File](env-file.md) to keep the password out of source control.

## Projects in a subfolder
[`rootDir`](launch-configuration.md#rootdir) must point at the folder that contains your `manifest`. If your app lives in a subfolder of the workspace:

```text
my-workspace/
└─ roku-app/
   ├─ manifest
   ├─ components/
   └─ source/
```

set `rootDir` to that folder:

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}/roku-app"
}
```

If your project has a build step, point `rootDir` at the build output instead. See [Advanced Project Setup](advanced-project-setup.md).

## Choosing which files are deployed
By default, the extension packages `manifest`, `source/**/*.*`, `components/**/*.*` and `images/**/*.*`. If your app needs anything else, such as a `fonts/` or `locale/` folder, list every file pattern in [`files`](launch-configuration.md#files). Setting `files` replaces the defaults, so include them too:

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}",
    "files": [
        "manifest",
        "source/**/*.*",
        "components/**/*.*",
        "images/**/*.*",
        "fonts/**/*.*"
    ]
}
```

## Sharing settings with `bsconfig.json`
If your workspace has a `bsconfig.json` (the [BrighterScript](https://github.com/rokucommunity/brighterscript) project file), the extension reads it first and then applies your launch configuration on top. Options like `rootDir` and `files` only need to be in one place: keep the shared ones in `bsconfig.json`, and put only debugging-specific options and overrides in `launch.json`.

## Settings that apply to every launch configuration
Most launch options have a matching `brightscript.debug.*` setting, such as [`brightscript.debug.host`](../extension-settings.md#brightscriptdebughost). Set one in your user or workspace settings to apply it to every launch configuration. A value in `launch.json` always wins.

## Breakpoints
Click in the gutter next to a line number to add a breakpoint. Conditional breakpoints, hit counts and logpoints work too (right-click the gutter).

How breakpoints behave depends on the device's Roku OS version:

- **Roku OS 12 and later:** add and remove breakpoints at any time while the app runs.
- **Roku OS 11.5:** breakpoint changes are sent the next time the app pauses. Conditional breakpoints and hit counts need 11.5 or later.
- **Older devices, or [`enableDebugProtocol`](launch-configuration.md#enabledebugprotocol) set to `false`:** the legacy telnet debugger can't add breakpoints to a running app, so the extension writes a `STOP` statement into the staged copy of your code for each one. Restart the debug session after changing breakpoints.

The extension also writes [source maps](source-maps.md) for any file it changes while staging, so breakpoints and stack traces always point at your original lines.

## Next steps
- [Advanced Project Setup](advanced-project-setup.md): build steps and code spread across several folders
- [Component Libraries](component-libraries.md) and [Deep Linking](deep-linking.md)
- [Launch Configuration](launch-configuration.md): every option
