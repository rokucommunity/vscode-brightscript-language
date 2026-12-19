# bs_const

Roku apps use [manifest constants](https://developer.roku.com/docs/references/brightscript/language/conditional-compilation.md#manifest-constant) for conditional compilation: a `bs_const` line in the `manifest` defines flags that `#if` blocks in your code check at compile time.

```ini title="manifest"
bs_const=debug=false;logging=false
```

Use [`bsConst`](launch-configuration.md#bsconst) in a launch configuration to change those values for a debug session, without editing the manifest (and without the risk of committing the change):

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "Debug with logging",
    "rootDir": "${workspaceFolder}",
    "bsConst": {
        "debug": true,
        "logging": true
    }
}
```

The extension rewrites the `bs_const` line in the staged copy of your manifest. Your own `manifest` file isn't changed. This makes it easy to keep a few launch configurations side by side, such as one with logging turned on and one without.

## Rules
- Every constant in `bsConst` must already be defined in the `bs_const` line of your manifest. The launch fails if one isn't, or if the manifest has no `bs_const` line.
- Values are `true` or `false`.
- Component libraries in [`componentLibraries`](component-libraries.md) can have their own `bsConst`, applied to the library's manifest.
