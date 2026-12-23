# Contributing

Contributions are welcome, from typo fixes to new features. If you're planning something big, open an issue or ask in the `#vscode-bs-lang-ext` channel of the [Roku Developers Slack](https://join.slack.com/t/rokudevelopers/shared_invite/zt-4vw7rg6v-NH46oY7hTktpRIBM_zGvwA) first, so we can help you find the right approach.

## How the code is organized
Much of what the extension does happens in other RokuCommunity projects. The fix you're after might belong in one of them:

| Project | What it does |
| --- | --- |
| [vscode-brightscript-language](https://github.com/rokucommunity/vscode-brightscript-language) | This repo: the VS Code integration, the sidebar panels, commands, device discovery and settings |
| [brighterscript](https://github.com/rokucommunity/brighterscript) | The compiler and language server: validation, completions, go to definition and the other language features |
| [roku-debug](https://github.com/rokucommunity/roku-debug) | The debug adapter: connecting to the device, breakpoints, variables, the debug console |
| [roku-deploy](https://github.com/rokucommunity/roku-deploy) | Packaging apps, side-loading them, and other device requests |
| [brighterscript-formatter](https://github.com/rokucommunity/brighterscript-formatter) | Code formatting |

## Setting up
You need [Node.js](https://nodejs.org) and git.

If you're only working in this repo:

```bash
git clone https://github.com/rokucommunity/vscode-brightscript-language
cd vscode-brightscript-language
npm install
npm run build
```

Open the folder in VS Code, pick the **Extension** launch configuration in the Run and Debug view, and press **F5**. That opens a second VS Code window (the Extension Development Host) with your build of the extension loaded. To debug roku-debug or the language server at the same time, use one of the combined launch configurations, like **Extension + Debug Server**.

### HTTPS requests hang when debugging with F5
On Windows and macOS, a VS Code bug makes every HTTPS request from the extension hang while you're debugging it with **F5**. For example, the Cloud Emulator panel never loads its devices. Installed extensions and **Run Without Debugging** (Ctrl+F5) aren't affected.

To fix it, add this to your VS Code **user** settings, then restart the debug session:

```json
"http.systemCertificatesNode": false
```

This happens because F5 starts the extension host with `--inspect-brk`, which freezes new worker threads until a debugger releases them, and VS Code's debugger doesn't. VS Code loads your system certificates in one of those workers, and HTTPS requests wait for it. The setting loads the same certificates without a worker. Any worker thread that the extension itself starts in the extension host also freezes under F5.

### Working on the other projects too
To change one of the projects above and see the result in the extension, link local copies of them. This command clones all of them next to this repo, builds them, and points this project at the local copies:

```bash
mkdir RokuCommunity
cd RokuCommunity
git clone https://github.com/rokucommunity/vscode-brightscript-language
cd vscode-brightscript-language
npm run install-local
```

It changes the dependencies in `package.json` to `file:` links like `"roku-debug": "file:../roku-debug"`. Don't commit those changes.

To link only some of the projects, clone the ones you want next to this repo, run `npm install && npm run build` in each, and change their entries in this project's `package.json` to `file:../<project>`. Then run `npm install` here.

## Making a change
- Follow the [developer guidelines](developer-guidelines.md).
- Add or update unit tests for what you changed. Run them with `npm test`.
- Make sure `npm run lint` and `npm run build` pass.
- Open a pull request. A bot comments on it with a build of the extension that anyone can install to try your change.

For how the larger systems work, see [Device Discovery Internals](device-discovery.md).

## Working on these docs
The docs live in the [`docs/`](https://github.com/rokucommunity/vscode-brightscript-language/tree/master/docs) folder of this repo. Run `npm run docs` for a local preview that reloads as you edit. [docs/README.md](https://github.com/rokucommunity/vscode-brightscript-language/blob/master/docs/README.md) covers how the site is built.

`extension-settings.md` and `debugging/launch-configuration.md` are generated from `package.json`. To change a setting's description, edit it in `package.json` and run `npm run build-docs`.

## Releases (maintainers)
Releases of every RokuCommunity project are run from this repo:

1. Run the release script and follow the prompts:

    ```bash
    npm run releases
    ```

2. For each project with changes, you're asked to edit its changelog.

    ![The changelog editing prompt](../images/releases-edit-changelog.png)

3. Change `UNRELEASED` to the version you're releasing. Trim the entries that don't matter to users (the list includes every commit, plus changes from the other RokuCommunity projects), save the changelog, then press **Enter** in the terminal to start the release.

    ![Setting the version in the changelog](../images/releases-set-version.png)
