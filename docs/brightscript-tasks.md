# BrightScript Tasks

The extension adds a `brightscript` task type to VS Code's [task system](https://code.visualstudio.com/docs/debugtest/tasks). Use it for the shell commands you run while building a Roku app, such as compiling, linting or running tests, and to build your app before each debug session with [`preLaunchTask`](#building-before-you-debug).

A `brightscript` task works like VS Code's built-in `shell` task, with one addition: the [`${folderForFile}`](#folderforfile) variable, which finds a project folder for you. That's especially useful in a workspace with more than one Roku app.

## Defining a task
Tasks live in `.vscode/tasks.json`. Each one needs a `type`, a `label` and a `command`:

```json title=".vscode/tasks.json"
{
    "version": "2.0.0",
    "tasks": [
        {
            "type": "brightscript",
            "label": "build",
            "command": "npx bsc"
        }
    ]
}
```

| Property | Description |
| --- | --- |
| `type` | Always `"brightscript"` |
| `label` | The name shown in the task picker, and the name to use in `preLaunchTask` |
| `command` | The shell command to run |
| `options.cwd` | The absolute path of the folder to run the command in. Defaults to the workspace folder. |
| `options.env` | Extra environment variables for the command |
| `options.shell` | The shell to run the command with (`executable` and `args`). Defaults to your VS Code terminal's shell. |
| `isBackground` | Set to `true` for commands that keep running, like watchers |
| `problemMatcher` | How to turn the command's output into entries in the **Problems** panel |
| `group` | Makes the task the default build or test task, so **Ctrl+Shift+B** (**Cmd+Shift+B**) runs it |

Run a task with **Tasks: Run Task** from the Command Palette.

## `${folderForFile}`
`${folderForFile: <glob>}` resolves to the folder that contains a file matching the glob. If more than one file matches, the extension asks you which one to use, so one task can work on any project in the workspace:

```json title=".vscode/tasks.json"
{
    "type": "brightscript",
    "label": "build selected project",
    "command": "cd ${folderForFile: **/bsconfig.json} && npx bsc"
}
```

| Glob | Matches |
| --- | --- |
| `**/bsconfig.json` | A `bsconfig.json` at any depth |
| `apps/**/manifest` | A `manifest` anywhere under `apps/` |
| `*.config.js` | Config files at the root of the workspace only |

Files under `node_modules` are always skipped.

## Other variables
`command` also supports most of VS Code's standard [variables](https://code.visualstudio.com/docs/reference/variables-reference). They're resolved when the task runs.

| Variable | Resolves to | Example |
| --- | --- | --- |
| `${workspaceFolder}` | The workspace folder | `/Users/me/project` |
| `${workspaceFolderBasename}` | The workspace folder's name | `project` |
| `${fileWorkspaceFolderBasename}` | The name of the workspace folder that contains the active file | `project` |
| `${file}` | The active file | `/Users/me/project/source/main.brs` |
| `${fileWorkspaceFolder}` | The workspace folder that contains the active file | `/Users/me/project` |
| `${relativeFile}` | The active file, relative to the workspace folder | `source/main.brs` |
| `${relativeFileDirname}` | The active file's folder, relative to the workspace folder | `source` |
| `${fileBasename}` | The active file's name | `main.brs` |
| `${fileBasenameNoExtension}` | The active file's name without its extension | `main` |
| `${fileExtname}` | The active file's extension | `.brs` |
| `${fileDirname}` | The active file's folder | `/Users/me/project/source` |
| `${fileDirnameBasename}` | The name of the active file's folder | `source` |
| `${lineNumber}` | The cursor's line in the active file (1-based) | `42` |
| `${columnNumber}` | The cursor's column in the active file (1-based) | `15` |
| `${selectedText}` | The selected text in the active file | `function main()` |
| `${userHome}` | Your home folder | `/Users/me` |
| `${cwd}` | VS Code's working folder | `/Users/me/project` |
| `${execPath}` | The path to the VS Code executable | `/Applications/Visual Studio Code.app` |
| `${pathSeparator}` or `${/}` | `/` on macOS and Linux, `\` on Windows | `/` |

The file and editor variables need an open file; the task fails with an error if there isn't one.

## Examples

### Showing compiler errors in the Problems panel
A problem matcher reads errors and warnings from the command's output. This one matches `file(line,col): error message` lines:

```json title=".vscode/tasks.json"
{
    "type": "brightscript",
    "label": "build",
    "command": "npx bsc",
    "problemMatcher": {
        "owner": "brightscript",
        "fileLocation": "relative",
        "pattern": {
            "regexp": "^(.*)\\((\\d+),(\\d+)\\):\\s+(error|warning)\\s+(.*)$",
            "file": 1,
            "line": 2,
            "column": 3,
            "severity": 4,
            "message": 5
        }
    }
}
```

### Running a watcher
```json title=".vscode/tasks.json"
{
    "type": "brightscript",
    "label": "watch",
    "command": "npx bsc --watch",
    "isBackground": true
}
```

### Setting environment variables
```json title=".vscode/tasks.json"
{
    "type": "brightscript",
    "label": "build for production",
    "command": "cd ${workspaceFolder}/apps/my-roku-app && npm run build",
    "options": {
        "env": {
            "NODE_ENV": "production"
        }
    }
}
```

## Building before you debug
Set `preLaunchTask` in your launch configuration to the `label` of a task, and VS Code runs it before every debug session. The session only starts if the task succeeds.

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}/dist",
    "preLaunchTask": "build"
}
```

See [Advanced Project Setup](debugging/advanced-project-setup.md) for how to debug the build output while setting breakpoints in your source files.

## Troubleshooting
- **The task doesn't show up in the task picker:** check that `type` is `"brightscript"` and that `tasks.json` is valid JSON.
- **`${folderForFile}` doesn't resolve:** check that a file matching the glob exists, and that it isn't under `node_modules`.
- **The command fails:** run the same command in a terminal to see the full error, and make sure the programs it uses are on your `PATH`.
