# RALE

The [Roku Advanced Layout Editor (RALE)](https://developer.roku.com/docs/developer-program/dev-tools/roku-advanced-layout-editor.md) lets you inspect and edit a running app's SceneGraph node tree from your computer. To connect, your app has to start RALE's `TrackerTask` component. The extension can add that component to your app for each debug session, so it never has to be committed to your project.

## Setting it up
1. Download `TrackerTask.xml` from Roku's RALE page and save it somewhere on your computer.
2. Set the [`brightscript.debug.raleTrackerTaskFileLocation`](../extension-settings.md#brightscriptdebugraletrackertaskfilelocation) setting in your user settings to the absolute path of that file.
3. Add this comment to your code at the point where the tracker task should start, after your scene is shown:

    ```brightscript title="source/main.brs"
    screen.show() ' vscode_rale_tracker_entry
    ```

4. Set [`injectRaleTrackerTask`](launch-configuration.md#injectraletrackertask) to `true` in your launch configuration:

    ```jsonc title=".vscode/launch.json"
    {
        "type": "brightscript",
        "request": "launch",
        "name": "Debug with RALE",
        "rootDir": "${workspaceFolder}",
        "injectRaleTrackerTask": true
    }
    ```

When you launch, the extension copies `TrackerTask.xml` into the staged app's `components/` folder, and replaces the `' vscode_rale_tracker_entry` comment with the code that creates the tracker task. Then connect to the device from RALE as usual.

The comment can go in any `.brs` or `.xml` file, on a line by itself or after other code. If you'd rather start the tracker task yourself, skip step 3; the extension still copies `TrackerTask.xml` into the app.

> [!TIP]
> For a node tree inspector built into VS Code, try the **SceneGraph Inspector** panel in the Run and Debug view. See [Device tools](../features.md#device-tools).
