# Deep Linking

Set [`deepLinkUrl`](launch-configuration.md#deeplinkurl) to start a debug session with a [deep link](https://developer.roku.com/docs/developer-program/discovery/implementing-deep-linking.md), so you can test how your app handles a `contentId` and `mediaType` without navigating there by hand.

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "Debug: deep link to a movie",
    "host": "${promptForHost}",
    "rootDir": "${workspaceFolder}",
    "deepLinkUrl": "http://${host}:8060/launch/dev?contentId=movie-1234&mediaType=movie"
}
```

The URL is a standard [ECP](https://developer.roku.com/docs/developer-program/dev-tools/external-control-api.md) `launch` request for the dev app. Roku can't side-load an app straight into a deep link, so the extension side-loads the app as usual, closes it once it starts, and then launches it again with your URL.

## Placeholders
You can use these in `deepLinkUrl`:

| Placeholder | Replaced with |
| --- | --- |
| `${host}` | The device you're debugging on, so you don't have to repeat its address |
| `${promptForQueryParams}` | A query string you type when the session starts, such as `contentId=movie-1234&mediaType=movie` |
| `${promptForDeepLinkUrl}` | A whole URL you type when the session starts. Use it as the entire value of `deepLinkUrl`. |

To pick the content each time you launch:

```jsonc title=".vscode/launch.json"
{
    "deepLinkUrl": "http://${host}:8060/launch/dev?${promptForQueryParams}"
}
```

Query parameters must be URL-encoded.
