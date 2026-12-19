# Editing Setup

The language features (validation, go to definition, completions and the rest) come from the [BrighterScript](https://github.com/rokucommunity/brighterscript) language server. To check your code, it needs to know which files make up your app. For a standard Roku project, it works that out on its own. For anything else, you describe your project in a `bsconfig.json` file.

## Standard projects
If the `manifest` is at the root of your workspace, and your code is in the usual folders, there's nothing to set up:

```text
my-app/
├─ manifest
├─ components/
│  ├─ HomeScene.brs
│  └─ HomeScene.xml
├─ images/
│  └─ logo.png
└─ source/
   └─ main.brs
```

By default, the language server includes these files:

```json
[
    "manifest",
    "source/**/*",
    "components/**/*",
    "images/**/*"
]
```

## Other layouts: `bsconfig.json`
For any other layout, create a `bsconfig.json` file at the root of your workspace. These are the options you'll need most. See the [BrighterScript docs](https://github.com/rokucommunity/brighterscript#bsconfigjson-options) for the rest.

| Option | Description |
| --- | --- |
| `rootDir` | The folder that contains your `manifest`, relative to `bsconfig.json`. Defaults to the folder `bsconfig.json` is in. |
| `files` | The file patterns that make up your app, relative to `rootDir`. Setting it replaces the defaults above. |
| `diagnosticFilters` | Diagnostics to hide, by code or file. See [Ignoring Errors and Warnings](error-handling.md). |

The extension also reads `bsconfig.json` when you launch a debug session, so options like `rootDir` and `files` don't need to be repeated in `launch.json`. See [Debugging Setup](../debugging/index.md#sharing-settings-with-bsconfigjson).

### App in a subfolder
```text
my-workspace/
├─ docs/
└─ src/
   ├─ manifest
   ├─ components/
   └─ source/
```

```json title="bsconfig.json"
{
    "rootDir": "src"
}
```

### Extra folders
If your app uses folders outside the defaults, list every pattern in `files`, including the defaults you still want:

```text
my-app/
├─ manifest
├─ components/
├─ images/
├─ source/
└─ config/
   ├─ dev.json
   └─ prod.json
```

```jsonc title="bsconfig.json"
{
    "files": [
        "manifest",
        "source/**/*",
        "components/**/*",
        "images/**/*",
        // folders that aren't part of the defaults
        "config/**/*"
    ]
}
```

To include everything under `rootDir`, use `"files": ["**/*"]`.

### Several projects in one workspace
If your workspace has more than one app, give each its own `bsconfig.json`. The extension finds every `bsconfig.json` in the workspace and validates each project on its own. To list the projects yourself instead, use the [`brightscript.projects`](../extension-settings.md#brightscriptprojects) setting.

## Choosing a BrighterScript version
The extension includes a recent version of BrighterScript. If your project builds with a different version (for example, one pinned in your `package.json`), set [`brightscript.bsdk`](../extension-settings.md#brightscriptbsdk) so the editor shows the same errors as your build. You can also click the BrighterScript item in the status bar and choose **Change Selected BrighterScript Version**.
