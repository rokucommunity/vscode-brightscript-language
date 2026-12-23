# Source Maps

If a build tool changes your code before it's deployed, the line numbers on the device no longer match the lines in your editor. [Source maps](https://developer.mozilla.org/en-US/docs/Glossary/Source_map) fix that. When your build writes a `.map` file next to each output file, the debugger uses it to:

- move each breakpoint from your source file to the matching line in the deployed file
- show your source files, not the built ones, in the call stack and when the app pauses
- turn file paths in crash logs and the device output back into links to your source

[BrighterScript](https://github.com/rokucommunity/brighterscript) writes source maps when `sourceMap` is `true` in your `bsconfig.json`. Any other tool that writes standard source maps works too.

## Setting it up
Point [`rootDir`](launch-configuration.md#rootdir) at your build output, and run your build with [`preLaunchTask`](https://code.visualstudio.com/docs/debugtest/debugging-configuration#_launchjson-attributes):

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    // where your build writes its output, including the .map files
    "rootDir": "${workspaceFolder}/dist",
    // the label of the task in tasks.json that runs your build
    "preLaunchTask": "build"
}
```

After the build, each output file should have a `.map` file next to it:

```text
dist/
├─ manifest
├─ source/
│  ├─ main.brs
│  └─ main.brs.map
└─ components/
   ├─ HomeScene.xml
   ├─ HomeScene.xml.map
   ├─ HomeScene.brs
   └─ HomeScene.brs.map
```

The extension leaves `.map` files out of the package it deploys, so they don't take up space on the device.

## Turning it off
Source maps are on by default. Set [`enableSourceMaps`](launch-configuration.md#enablesourcemaps) to `false` to debug the built files directly.
