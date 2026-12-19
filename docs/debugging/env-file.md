# .env File

Values like your Roku's IP address and developer password are different on every developer's machine, and the password shouldn't be committed. Put them in a `.env` file instead, and reference them from `launch.json` with `${env:NAME}`. That way, the `launch.json` file can be shared in source control while each developer keeps their own `.env`.

```dotenv title=".env"
# the IP address of your Roku
ROKU_HOST=192.168.1.17
# the developer password you chose when you turned on developer mode
ROKU_PASSWORD=password123
```

```jsonc title=".vscode/launch.json"
{
    "type": "brightscript",
    "request": "launch",
    "name": "BrightScript Debug: Launch",
    "rootDir": "${workspaceFolder}",
    "envFile": "${workspaceFolder}/.env",
    "host": "${env:ROKU_HOST}",
    "password": "${env:ROKU_PASSWORD}"
}
```

Add `.env` to your `.gitignore`.

The file is parsed with [dotenv](https://www.npmjs.com/package/dotenv); see its [rules](https://github.com/motdotla/dotenv#rules) for the full syntax.

## Using environment variables without a file
[`envFile`](launch-configuration.md#envfile) is optional. `${env:NAME}` also reads the environment VS Code was started with, which is handy in CI or when you set variables in your shell profile.

When both have a value, the one in the `.env` file wins. If the `envFile` you set doesn't exist, the extension falls back to the process environment instead of failing the launch.
