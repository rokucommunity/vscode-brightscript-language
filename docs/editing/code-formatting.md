# Code Formatting

The extension formats BrightScript and BrighterScript files with [brighterscript-formatter](https://github.com/rokucommunity/brighterscript-formatter). Run **Format Document** (**Shift+Alt+F**, or **Shift+Option+F** on Mac), or turn on VS Code's `editor.formatOnSave` setting to format every time you save.

By default, the formatter fixes indentation, lowercases keywords and types, splits composite keywords like `endif` into `end if`, and removes trailing whitespace.

## Indentation
Indentation follows the editor's own settings for the file: tabs or spaces, and the tab size. Change them with VS Code's `editor.insertSpaces` and `editor.tabSize` settings, or from the indentation item in the status bar.

## Changing the formatting rules
Configure everything else in one of two places.

### In VS Code settings
Use the [`brightscript.format.*`](../extension-settings.md#formatting) settings. For example, to leave keywords as you typed them and keep `endif` as one word:

```json title=".vscode/settings.json"
{
    "brightscript.format.keywordCase": "original",
    "brightscript.format.compositeKeywords": "combine"
}
```

### In a `bsfmt.json` file
A `bsfmt.json` file at the root of your workspace applies the same rules for everyone on the project, and is also read by the [`bsfmt`](https://github.com/rokucommunity/brighterscript-formatter#cli-usage) command line tool, so you can check formatting in CI:

```json title="bsfmt.json"
{
    "keywordCase": "original",
    "compositeKeywords": "combine"
}
```

See the [bsfmt.json options](https://github.com/rokucommunity/brighterscript-formatter#bsfmtjson-options) for the full list.

> [!IMPORTANT]
> When a `bsfmt.json` file exists, the extension uses only the options in it and ignores the `brightscript.format.*` settings.

To keep `bsfmt.json` somewhere else, such as a folder shared by several projects, set [`brightscript.format.bsfmtPath`](../extension-settings.md#brightscriptformatbsfmtpath) to its path. It can be absolute, or relative to the workspace folder.
