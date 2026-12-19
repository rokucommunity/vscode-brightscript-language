# Advanced Project Setup

Many projects don't deploy their source folder as-is. A build step might compile BrighterScript, merge in shared code, or copy files from several folders into one output folder. This page covers how to debug those projects while still setting breakpoints in your original files.

The pattern is always the same:

- [`preLaunchTask`](https://code.visualstudio.com/docs/debugtest/debugging-configuration#_launchjson-attributes) runs your build before every launch.
- [`rootDir`](launch-configuration.md#rootdir) points at the build output, which is what gets deployed.
- The debugger maps device locations back to your source files, either through [source maps](source-maps.md) or through [`sourceDirs`](launch-configuration.md#sourcedirs).

## Build tools that write source maps
If your build tool writes source maps (BrighterScript does), you only need `rootDir` and `preLaunchTask`. See [Source Maps](source-maps.md).

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}/dist",
    "preLaunchTask": "build"
}
```

`preLaunchTask` is the `label` of a task in `.vscode/tasks.json`. See [BrightScript Tasks](../brightscript-tasks.md) for how to define one.

## Build steps that copy files without changing them
If your build only copies files and doesn't change their line numbers, you don't need source maps. List the folders the files came from in [`sourceDirs`](launch-configuration.md#sourcedirs) instead.

For example, this build copies `src/` into `dist/`:

```text
my-workspace/
├─ src/
│  ├─ manifest
│  └─ source/
│     └─ main.brs
└─ dist/            ← build output
   ├─ manifest
   └─ source/
      └─ main.brs
```

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}/dist",
    "sourceDirs": ["${workspaceFolder}/src"],
    "preLaunchTask": "build"
}
```

Set a breakpoint in `src/source/main.brs` and the extension places it in `dist/source/main.brs` when it deploys. When the app pauses, the debugger opens the matching file in `src/`.

> [!WARNING]
> `sourceDirs` matches files by their relative path and line number. If your build changes line numbers (for example, by adding a header or removing comments), breakpoints will land on the wrong lines. Use source maps for those builds.

## Code from several folders
`sourceDirs` can list more than one folder. This is useful when your build combines a shared library and an app, or merges a base project with a brand-specific one.

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}/dist",
    "sourceDirs": [
        "${workspaceFolder}/brand",
        "${workspaceFolder}/shared",
        "${workspaceFolder}/../common-lib"
    ],
    "preLaunchTask": "build"
}
```

To find the source for a deployed file, the extension checks each folder in order and uses the first one that has a file at the same relative path. Put the folders whose files win during your build first.

## Packaging with your own tools
If your build already produces the final `.zip`, you can skip the extension's packaging step entirely:

- [`packageTask`](launch-configuration.md#packagetask): a task that builds the `.zip`, run instead of the extension's packaging
- [`packagePath`](launch-configuration.md#packagepath): the `.zip` file to side-load
