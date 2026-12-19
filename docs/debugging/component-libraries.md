# Component Libraries

A [component library](https://developer.roku.com/docs/developer-program/core-concepts/component-libraries.md) is a set of SceneGraph components that an app loads at runtime, usually from a URL. The extension can build your component libraries alongside your app and make them available to it during a debug session, so you can set breakpoints in library code without publishing the library anywhere first.

Add each library to [`componentLibraries`](launch-configuration.md#componentlibraries) in your launch configuration. Each one needs:

- `rootDir`: the folder that contains the library's `manifest`. It can be anywhere on your machine, including outside the workspace.
- `files`: the file patterns to package, relative to `rootDir`.
- `outFile`: the name of the `.zip` to create. It can include values from the library's manifest, like `${title}.zip`.

## Example
This project has its app at the root of the workspace and a library in `customLibrary/`:

```text
my-workspace/
├─ manifest
├─ components/
│  ├─ HomeScene.brs
│  └─ HomeScene.xml
├─ source/
│  └─ main.brs
└─ customLibrary/
   ├─ manifest
   └─ components/
      ├─ CustomButton.brs
      └─ CustomButton.xml
```

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}",
    "files": [
        "manifest",
        "source/**/*.*",
        "components/**/*.*"
    ],
    "componentLibraries": [
        {
            "rootDir": "${workspaceFolder}/customLibrary",
            "outFile": "customLibrary.zip",
            "files": [
                "manifest",
                "components/**/*.*"
            ]
        }
    ]
}
```

To debug more than one library, add another entry to the array.

## Loading the library from your app
When the session starts, the extension zips each library and serves it from a small web server on your computer, on port [`componentLibrariesPort`](launch-configuration.md#componentlibrariesport) (`8080` by default). Point your app's `ComponentLibrary` node at your computer's IP address and the `outFile` name:

```brightscript
m.library = createObject("roSGNode", "ComponentLibrary")
m.library.uri = "http://192.168.1.50:8080/customLibrary.zip"
```

Your computer's firewall must allow incoming connections on that port, and the Roku must be able to reach your computer on the network.

## Installing the library on the device
Instead of hosting a library, you can install it on the Roku as a dev component library by setting `install` to `true` on its entry. Installed libraries are installed in the order they appear in the array, before the app, so list each library after the libraries it depends on, and keep all `install: true` entries at the top. See the [`componentLibraries`](launch-configuration.md#componentlibraries) reference for how to reference an installed library from your app's manifest.

## Libraries with a build step
Each entry supports its own `sourceDirs`, `packageTask` and `packagePath`, which work the same way as the top-level options described in [Advanced Project Setup](advanced-project-setup.md).
