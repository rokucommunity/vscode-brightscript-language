# Installation

BrightScript Language is published to the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=RokuCommunity.brightscript) and to [Open VSX](https://open-vsx.org/extension/RokuCommunity/brightscript), so it installs like any other extension. Its extension ID is `RokuCommunity.brightscript`.

## From the Extensions view
1. Open the Extensions view (**Ctrl+Shift+X**, or **Cmd+Shift+X** on Mac).
2. Search for **BrightScript Language**.
3. Click **Install** on the extension published by **RokuCommunity**.

![Installing the extension from the VS Code Extensions view](images/install-from-marketplace.png)

Editors that use Open VSX instead of the Marketplace (like VSCodium or Cursor) find it the same way.

## From the command line
```bash
code --install-extension RokuCommunity.brightscript
```

## From a `.vsix` file
Every release is also attached to its [GitHub release](https://github.com/rokucommunity/vscode-brightscript-language/releases) as a `.vsix` file. Install one this way when you need a specific older version, or a [pre-release build](prerelease-versions.md).

1. Download the `.vsix` file from the release.

    ![The .vsix file attached to a GitHub release](images/github-release-vsix.png)

2. In the Extensions view, open the **...** menu, choose **Install from VSIX...**, and select the file you downloaded.

    ![The Install from VSIX menu item](images/install-from-vsix.png)

You can also install it from a terminal with `code --install-extension path/to/brightscript-x.y.z.vsix`.

## Next steps
Head to the [Quick Start](quick-start.md) to open a project and launch it on a Roku device.
