# Pre-release Versions

Pre-release builds let you try a fix or feature before it ships to the Marketplace. You'll find them in two places:

- **Pull requests.** When a pull request changes the extension, a bot builds it and comments with a download link.
- **[GitHub releases](https://github.com/RokuCommunity/vscode-brightscript-language/releases)**, for builds the maintainers want wider testing on.

## Installing a pre-release build
1. Download the build. Pull request builds download as a `.zip` from GitHub Actions; extract the `.vsix` file from it.
2. In the Extensions view, open the **...** menu and choose **Install from VSIX...**

    ![The Install from VSIX menu item](images/install-from-vsix-menu.png)

3. Select the `.vsix` file, then reload VS Code when it asks.

A `.vsix` build replaces the version you installed from the Marketplace.

## Side-by-side builds
Pull request comments also link a **side-by-side build**. It installs as a separate extension, so your Marketplace version stays installed. Disable the Marketplace version while you test the side-by-side build, because the two conflict when both are enabled.

## Going back to the Marketplace version
Uninstall the pre-release build, reload VS Code, then install **BrightScript Language** from the Extensions view again (or re-enable it, if you used a side-by-side build). Your settings and `launch.json` files aren't affected.
