import * as fs from 'fs';
import * as fsExtra from 'fs-extra';
import * as net from 'net';
import * as url from 'url';
import { debounce } from 'debounce';
import * as vscode from 'vscode';
import { Cache } from 'brighterscript/dist/Cache';
import undent from 'undent';
import { EXTENSION_ID, ROKU_DEBUG_VERSION } from './constants';
import type { DeviceConfig, DeviceInfo } from 'roku-deploy';
import { isLocalDeviceConfig, isRceDeviceConfigByUrl, isRceDeviceConfigById, isRceDeviceConfigByEsn, rokuDeploy } from 'roku-deploy';
import * as childProcess from 'child_process';
import * as minimatch from 'minimatch';

class Util {
    public async readDir(dirPath: string) {
        return new Promise<string[]>((resolve, reject) => {
            fs.readdir(dirPath, (err, result) => {
                if (err) {
                    reject(err);
                }
                resolve(result);
            });
        });
    }

    /**
     * If the path does not have a trailing slash, one is appended to it
     * @param dirPath
     */
    public ensureTrailingSlash(dirPath: string) {
        return dirPath.substr(dirPath.length - 1) !== '/' ? dirPath + '/' : dirPath;
    }

    public async stat(filePath: string) {
        return new Promise((resolve, reject) => {
            fs.stat(filePath, (err, result) => {
                if (err) {
                    reject(err);
                }
                resolve(result);
            });
        });
    }

    /**
     * Determine if a file exists
     * @param filePath
     */
    public fileExists(filePath: string) {
        return new Promise((resolve) => {
            fsExtra.exists(filePath, resolve);
        });
    }

    /**
     * Removes any leading scheme in the file path
     * @param filePath
     */
    public removeFileScheme(filePath: string): string {
        let scheme = this.getFileScheme(filePath);
        if (scheme) {
            return filePath.substring(scheme.length);
        } else {
            return filePath;
        }
    }

    /**
     * Normalizes the file path to only have one forward slash
     * @param filePath
     */
    public normalizeFileScheme(filePath: string): string {
        return filePath.replace(/^file:[\/\\]*/, 'file:/');
    }

    /**
     * Gets any leading scheme in the file path
     * @param filePath
     */
    public getFileScheme(filePath: string): string | null {
        return url.parse(filePath).protocol;
    }

    /**
     * Creates a delay in execution
     * @param ms time to delay in milliseconds
     */
    public delay(ms: number) {
        return new Promise((resolve) => {
            setTimeout(resolve, ms);
        });
    }

    /**
     * Remove a single trailing newline from a string (\n or \r\n)
     */
    public removeTrailingNewline(value: string) {
        return value.replace(/(.*?)\r?\n$/, '$1');
    }

    /**
     * Reads the the manifest file and converts to a javascript object skipping empty lines and comments
     * @param path location of the manifest file
     */
    public async convertManifestToObject(path: string): Promise<Record<string, string> | undefined> {
        if (await this.fileExists(path) === false) {
            return undefined;
        } else {
            let fileContents = (await fsExtra.readFile(path)).toString();
            let manifestLines = fileContents.split('\n');

            let manifestValues = {};
            for (const line of manifestLines) {
                let match;
                // eslint-disable-next-line no-cond-assign
                if (match = /(\w+)=(.+)/.exec(line)) {
                    manifestValues[match[1]] = match[2];
                }
            }

            return manifestValues;
        }
    }

    /**
     * Read the `ts_path` manifest entry from a built app's `rootDir`, which identifies a
     * TypeScript/JS (Solid) app and points at the compiled JS bundle. Returns undefined when the
     * manifest is missing (e.g. the app hasn't been built yet) or has no `ts_path` (a
     * BrightScript-only app). Kept synchronous so non-async callers (like `onDidStartDebugSession`)
     * can use it directly.
     */
    public getTsPath(rootDir: string): string | undefined {
        if (!rootDir) {
            return undefined;
        }
        //strip any trailing slash(es) so we don't produce `rootDir//manifest`
        const manifestPath = `${rootDir.replace(/[\\/]+$/, '')}/manifest`;
        if (!fsExtra.existsSync(manifestPath)) {
            return undefined;
        }
        const contents = fsExtra.readFileSync(manifestPath).toString();
        // https://regex101.com/r/qgLxGh/1
        const match = /ts_path[ \t]*=[ \t]*(.*)?(?=[\r?\n]|$)/ig.exec(contents);
        return match?.[1]?.trim() || undefined;
    }

    /**
     * Checks to see if the port is already in use
     * @param port target port to check
     */
    public async isPortInUse(port: number): Promise<boolean> {
        return new Promise<boolean>((resolve, reject) => {
            const tester = net.createServer()
                .once('error', (err: any) => (err.code === 'EADDRINUSE' ? resolve(true) : reject(err)))
                .once('listening', () => tester.once('close', () => resolve(false)).close())
                .listen(port);
        });
    }

    /**
     * With return the differences in two objects
     * @param obj1 base target
     * @param obj2 comparison target
     * @param exclude fields to exclude in the comparison
     */
    public objectDiff(obj1: object, obj2: object, exclude?: string[]) {
        let r = {};

        if (!exclude) {
            exclude = [];
        }

        for (let prop in obj1) {
            if (obj1.hasOwnProperty(prop) && prop !== '__proto__') {
                if (!exclude.includes(obj1[prop])) {

                    // check if obj2 has prop
                    if (!obj2.hasOwnProperty(prop)) {
                        r[prop] = obj1[prop];
                    } else if (obj1[prop] === Object(obj1[prop])) {
                        let difference = this.objectDiff(obj1[prop], obj2[prop]);
                        if (Object.keys(difference).length > 0) {
                            r[prop] = difference;
                        }
                    } else if (obj1[prop] !== obj2[prop]) {
                        if (obj1[prop] === undefined) {
                            r[prop] = 'undefined';
                        }

                        if (obj1[prop] === null) {
                            r[prop] = null;
                        } else if (typeof obj1[prop] === 'function') {
                            r[prop] = 'function';
                        } else if (typeof obj1[prop] === 'object') {
                            r[prop] = 'object';
                        } else {
                            r[prop] = obj1[prop];
                        }
                    }
                }
            }
        }
        return r;
    }

    private debounceByKey = {} as Record<string, any>;

    /**
     * Get a debounce function that runs a separate debounce for every unique key provided
     */
    public keyedDebounce<T>(key: string, fn: () => T, waitMilliseconds: number) {
        if (!this.debounceByKey[key]) {
            this.debounceByKey[key] = debounce(fn, waitMilliseconds);
        }
        this.debounceByKey[key]();
    }

    /**
     * Wraps a function and calls a callback before calling the original function
     */
    public wrap<T, K extends keyof T>(subject: T, name: K, callback) {
        const fn = subject[name] as any;
        (subject as any)[name] = (...args) => {
            callback(...args);
            fn.call(subject, ...args);
        };
    }

    /**
     * Creates an output channel but wraps the `append` and `appendLine`
     * functions so a function can be called with their values
     */
    public createOutputChannel(name: string, interceptor: (value: string) => void) {
        const channel = vscode.window.createOutputChannel(name);
        this.wrap(channel, 'append', interceptor);
        this.wrap(channel, 'appendLine', (line: string) => {
            if (line) {
                interceptor(line + '\n');
            }
        });
        return channel;
    }

    /**
     * Shows ether a QuickPick or InputBox to the user and allows them to enter
     * items not in the QuickPick list of items
     */
    public async showQuickPickInputBox(configuration: { placeholder?: string; items?: vscode.QuickPickItem[]; matchOnDescription?: boolean; matchOnDetail?: boolean } = {}): Promise<string | null> {
        if (configuration?.items?.length) {
            // We have items so use QuickPick
            const quickPick = vscode.window.createQuickPick();
            Object.assign(quickPick, { ...configuration });
            const deffer = new Promise<string | null>(resolve => {
                quickPick.onDidChangeValue(() => {
                    // Clear the active item as the user started typing and we want
                    // to handle this as a new option not in the supplied list.

                    // VsCode does not have a strict match items to typed value option
                    // so this is a workaround to that limitation.
                    quickPick.activeItems = [];
                });

                quickPick.onDidAccept(() => {
                    quickPick.hide();

                    // Since we clear the active item when the user types (onDidChangeValue)
                    // there will only be an active item if the user clicked on an item with
                    // the mouse or used the arrows keys and then hit enter with one selected.
                    resolve(quickPick.activeItems?.[0]?.label ?? quickPick.value);
                });

                quickPick.onDidHide(() => {
                    // Make sure to dispose this view
                    quickPick.dispose();
                    resolve(null);
                });
            });
            quickPick.show();
            return deffer;
        } else {
            // There are no items to suggest to the user. Just use a normal InputBox
            return vscode.window.showInputBox({
                placeHolder: configuration.placeholder ?? '',
                value: ''
            });
        }
    }

    /**
     * Get a promise that resolves after the given number of milliseconds.
     */
    /**
     * Settles with the promise, or rejects with `message` if it hasn't settled within `milliseconds`.
     * The underlying work is not cancelled; its late result is ignored.
     */
    public async withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                promise,
                new Promise<never>((resolve, reject) => {
                    timeoutId = setTimeout(() => reject(new Error(message)), milliseconds);
                })
            ]);
        } finally {
            clearTimeout(timeoutId);
        }
    }

    /**
     * Advice for an https request that timed out because this extension is being debugged with F5, or
     * undefined when that can't be the cause (always the case for an installed extension).
     *
     * F5 starts the extension host with `--inspect-brk`, which freezes every worker thread until a
     * debugger releases it, and vscode's debugger never does. On Windows and macOS, vscode loads the
     * system certificates in a worker and holds every https request until it finishes.
     */
    public getFrozenHttpsAdvice(): string | undefined {
        const isPausedForDebugger = process.execArgv.some(arg => arg.startsWith('--inspect-brk'));
        const loadsCertificatesInWorker = process.platform === 'win32' || process.platform === 'darwin';
        if (!isPausedForDebugger || !loadsCertificatesInWorker) {
            return undefined;
        }
        const httpConfig = this.getConfiguration('http');
        if (httpConfig.get('systemCertificates') !== true || httpConfig.get('systemCertificatesNode') !== true) {
            return undefined;
        }
        return 'This is probably a VS Code bug that blocks all HTTPS requests while debugging this extension with F5. To fix it, add "http.systemCertificatesNode": false to your VS Code user settings, then restart the debug session.';
    }

    public sleep(milliseconds: number) {
        let handle: NodeJS.Timeout;
        const promise = new Promise((resolve) => {
            handle = setTimeout(resolve, milliseconds);
        }) as Promise<void> & { cancel: () => void };
        promise.cancel = () => {
            clearTimeout(handle);
        };
        return promise;
    }

    /**
     * Convert an arbitrary range-like object into a proper vscode.Range instance
     */
    public toRange(range: { start: { line: number; character: number }; end: { line: number; character: number } }) {
        return new vscode.Range(
            new vscode.Position(range.start.line, range.start.character),
            new vscode.Position(range.end.line, range.end.character)
        );
    }

    /**
     * Is the value null or undefined
     */
    public isNullish(value?: any) {
        return value === undefined || value === null;
    }

    /**
      * Conceals (scrambles/obfuscates) any of the specified keys across all string properties in the object
      */
    public concealObject(object: Record<string, any>, secretKeys: string[]) {
        const result = new Map<string, { value: string; originalValue: string }>();
        const secretValues = Object.entries(object)
            //only keep the non-blank string keys
            .filter(([key, value]) => secretKeys.includes(key) && typeof value === 'string' && value?.toString() !== '')
            .map(([, value]) => value) as string[];

        //build the initial result
        for (const [key, value] of Object.entries(object)) {
            result.set(key, {
                value: value,
                originalValue: value
            });
        }

        //do value transforms
        for (let [, entry] of result) {
            let { value } = entry;
            for (const secretValue of secretValues) {
                if (typeof value === 'string') {
                    const regexp = new RegExp(
                        //escape the regex, or use an unmatchable regex if unable to escape it
                        util.escapeRegex(secretValue) ?? /(?!)/,
                        'g'
                    );
                    entry.value = entry.value.replace(regexp, this.concealString(secretValue));
                }
            }
        }

        return result;
    }

    private concealCache = new Cache<string, string>();

    /**
     * Given a string, replace the alphanumeric characters with random values.
     * This is useful for things like scrambling a uuid
     */
    public concealString(text: string) {
        return this.concealCache.getOrAdd(text, () => {
            if (this.isNullish(text)) {
                return text;
            } else {
                return text.replace(/[a-z0-9]/ig, (match) => {
                    // is a number
                    if (parseInt(match)) {
                        return this.getRandomChar('0123456789');

                        //is an uppercase letter
                    } else if (match.toUpperCase() === match) {
                        return this.getRandomChar('ABCDEFGHIJKLMNOPQRSTUVWXYZ');

                        //is a lower case number
                    } else {
                        return this.getRandomChar('abcdefghijklmnopqrstuvwxyz');
                    }
                });
            }
        });
    }

    private getRandomChar(dictionary: string) {
        return dictionary.charAt(Math.floor(Math.random() * dictionary.length));
    }

    /**
     * Escapes a string so that it can be used as a regex pattern
     */
    public escapeRegex(text: string) {
        return text?.toString().replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    }

    public async openIssueReporter(options: { title?: string; body?: string; deviceInfo?: DeviceInfo }) {
        if (!options.body) {
            options.body = undent`
                Please describe the issue you are experiencing:

                Steps to reproduce:

                Additional feedback:
            `;
        }
        options.body += `\n\nroku-debug version: ${ROKU_DEBUG_VERSION}`;
        if (options.deviceInfo) {
            options.body += '\n' + undent`
                Device firmware: ${options.deviceInfo.softwareVersion}.${options.deviceInfo.softwareBuild}
                Debug protocol version: ${options.deviceInfo.brightscriptDebuggerVersion}
                Device model: ${options.deviceInfo.modelNumber}
            `;
        }
        await vscode.commands.executeCommand('vscode.openIssueReporter', {
            extensionId: EXTENSION_ID,
            issueTitle: options.title ?? 'Problem with Debug Protocol',
            issueBody: options.body
        });
    }

    public createStatusbarSpinner(message: string) {
        const statusbarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9_999_999);
        statusbarItem.text = `$(sync~spin) ${message}`;
        statusbarItem.show();
        return statusbarItem;
    }

    /**
     * Show a notification with a progress bar that auto-dismisses after the specified duration.
     * @param message the message to display in the notification
     * @param durationMs how long (in milliseconds) to show the notification before it dismisses
     */
    public async showTimedNotification(message: string, durationMs = 2000) {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: message
        }, async (progress) => {
            const intervalMs = 100;
            const steps = durationMs / intervalMs;
            const increment = 100 / steps;
            for (let i = 0; i < steps; i++) {
                await new Promise<void>(resolve => {
                    setTimeout(resolve, intervalMs);
                });
                progress.report({ increment: increment });
            }
        });
    }

    /**
     * Show a statusbar spinner that is hidden once the callback resolves
     * @param message the message that should be shown in the statusbar spinner
     * @param callback the function to run, that when completed will hide the spinner
     * @returns
     */
    public async spinAsync<T>(message: string, callback: () => Promise<T>) {
        const spinner = this.createStatusbarSpinner(message);
        try {
            const result = await callback();
            return result;
        } finally {
            spinner.dispose();
        }
    }

    /**
     * Execute a command and get a promise for when it finishes.
     * @param command the command to execute
     * @param options the options to pass to exec
     * @returns the stdout if successful, or an error if failed
     */
    public async exec(command: string, options?: childProcess.ExecOptions): Promise<string> {
        return new Promise<string>((resolve, reject) => {
            childProcess.exec(command, options, (error, stdout) => {
                if (error) {
                    reject(error);
                } else {
                    resolve(stdout);
                }
            });
        });
    }

    /**
     * Determine if the current OS is running a version of windows
     */
    private isWindowsPlatform() {
        return process.platform.startsWith('win');
    }

    /**
     * Spawn an npm command and return a promise.
     * This is necessary because spawn requires the file extension (.cmd) on windows.
     * @param args - the list of args to pass to npm. Any undefined args will be removed from the list, so feel free to use ternary outside to simplify things
     */
    spawnNpmAsync(args: Array<string | undefined>, options?: childProcess.SpawnOptions) {
        //filter out undefined args
        args = args.filter(arg => arg !== undefined);

        if (this.isWindowsPlatform()) {
            return this.spawnAsync('npm.cmd', args, {
                ...options,
                shell: true,
                detached: false,
                windowsHide: true
            });
        } else {
            return this.spawnAsync('npm', args, options);
        }
    }

    /**
     * Executes an exec command and returns a promise that completes when it's finished
     */
    spawnAsync(command: string, args?: string[], options?: childProcess.SpawnOptions) {
        return new Promise((resolve, reject) => {
            const child = childProcess.spawn(command, args ?? [], {
                ...(options ?? {}),
                stdio: 'inherit'
            });
            child.addListener('error', reject);
            child.addListener('exit', resolve);
        });
    }


    /**
     * Run an action with option for a progress spinner. If `showProgress` is `false` then no progress is shown and instead the action is run directly
     */
    public async runWithProgress<T>(options: Partial<vscode.ProgressOptions> & { showProgress?: boolean }, action: () => PromiseLike<T>): Promise<T> {
        //show a progress spinner if configured to do so
        if (options?.showProgress !== false) {
            return vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                cancellable: false,
                ...options
            }, action);
        } else {
            return action();
        }
    }

    /**
     * Is the value a non-empty string?
     */
    public isNonEmptyString(value: any): value is string {
        return typeof value === 'string' && value.trim() !== '';
    }

    /**
     * Wrapper around `vscode.workspace.getConfiguration` that defaults the resource to `null`.
     * This avoids VS Code warnings when accessing resource-scoped settings without a URI.
     *
    * Get a workspace configuration object.
    *
    * When a section-identifier is provided only that part of the configuration
    * is returned. Dots in the section-identifier are interpreted as child-access,
    * like `{ myExt: { setting: { doIt: true }}}` and `getConfiguration('myExt.setting').get('doIt') === true`.
    *
    * When a scope is provided configuration confined to that scope is returned. Scope can be a resource or a language identifier or both.
    *
    * @param section A dot-separated identifier.
    * @param scope A scope for which the configuration is asked for.
    * @return The full configuration or a subset.
    */
    public getConfiguration(section?: string, scope?: vscode.ConfigurationScope): vscode.WorkspaceConfiguration {
        return vscode.workspace.getConfiguration(section, scope ?? null);
    }

    /**
     * Capture a screenshot from a device. The bytes are copied out of the buffer's backing store
     * exactly (a Node Buffer is often a view into a larger shared allocation).
     */
    public async captureScreenshot(device: DeviceConfig, password: string) {
        const { buffer, format } = await rokuDeploy.captureScreenshot({ device: device, password: password });
        return {
            bytes: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
            format: format
        };
    }

    public getConfigurationValueIfDefined(key: string, defaultValue = undefined) {
        const [, configurationKey, settingKey] = /(.+?)\.([^\.]+)$/.exec(key) ?? [];
        let settings = this.getConfiguration(configurationKey);
        const inspection = settings.inspect(settingKey);

        if (
            inspection.defaultLanguageValue !== undefined ||
            inspection.globalLanguageValue !== undefined ||
            inspection.globalValue !== undefined ||
            inspection.workspaceFolderLanguageValue !== undefined ||
            inspection.workspaceFolderValue !== undefined ||
            inspection.workspaceLanguageValue !== undefined ||
            inspection.workspaceValue !== undefined
        ) {
            return settings.get(settingKey, defaultValue);
        }
        return defaultValue;
    }

    /**
     * Writes a configuration value to the closest scope where it is already defined, falling back to global (user) settings.
     * In a single-folder workspace, "closest" means `.vscode/settings.json`.
     * In a `.code-workspace`, "closest" means the top-level `settings` block — per-folder `.vscode/settings.json`
     * files are ignored because VS Code gives the workspace block higher priority than them.
     */
    public async setConfigurationValueAtUserOrClosestScope(key: string, value: any) {
        const match = /(.+?)\.([^.]+)$/.exec(key);
        if (!match) {
            throw new Error(`Invalid configuration key format: '${key}'. Expected 'namespace.settingName'.`);
        }
        const [, configurationKey, settingKey] = match;
        const scope = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.workspace.workspaceFile;
        const inspection = vscode.workspace.getConfiguration(configurationKey, scope).inspect(settingKey);

        let target: vscode.ConfigurationTarget;
        let resource: vscode.Uri | undefined;
        if (!vscode.workspace.workspaceFile && inspection?.workspaceFolderValue !== undefined) {
            // Single-folder: write to .vscode/settings.json
            target = vscode.ConfigurationTarget.WorkspaceFolder;
            resource = vscode.workspace.workspaceFolders?.[0]?.uri;
        } else if (inspection?.workspaceValue !== undefined) {
            // .code-workspace: write to the top-level settings block
            target = vscode.ConfigurationTarget.Workspace;
        } else {
            // Not defined anywhere closer — fall back to user (global) settings
            target = vscode.ConfigurationTarget.Global;
        }

        await vscode.workspace.getConfiguration(configurationKey, resource).update(settingKey, value, target);
    }

    /**
     * Returns the deduplicated set of active exclude patterns by combining enabled entries from
     * the user's `files.exclude` and `search.exclude` settings with any additional patterns provided.
     *
     * @param additionalExcludes Extra glob patterns to exclude on top of the VS Code settings.
     * @param scope A scope for which the configuration is asked for.
     */
    public getExcludePatterns(additionalExcludes: string[], scope?: vscode.ConfigurationScope): string[] {
        const filesExclude = this.getConfiguration('files', scope).get<Record<string, boolean>>('exclude') ?? {};
        const searchExclude = this.getConfiguration('search', scope).get<Record<string, boolean>>('exclude') ?? {};

        return [...new Set([
            ...Object.entries(filesExclude).filter(([, enabled]) => enabled).map(([pattern]) => pattern),
            ...Object.entries(searchExclude).filter(([, enabled]) => enabled).map(([pattern]) => pattern),
            ...additionalExcludes
        ])];
    }

    /**
     * Builds a single exclude glob pattern suitable for passing directly to `vscode.workspace.findFiles`
     * as the `exclude` argument. Returns `undefined` when there are no patterns, which preserves
     * `findFiles`' default exclude behavior.
     *
     * @param additionalExcludes Extra glob patterns to exclude on top of the VS Code settings.
     * @param scope A scope for which the configuration is asked for.
     */
    public buildExcludeGlob(additionalExcludes: string[], scope?: vscode.ConfigurationScope): string | undefined {
        const patterns = this.getExcludePatterns(additionalExcludes, scope);
        if (patterns.length === 0) {
            return undefined;
        }
        if (patterns.length === 1) {
            return patterns[0];
        }
        return `{${patterns.join(',')}}`;
    }

    /**
     * Returns true if the given URI matches any of the active exclude patterns from `files.exclude`,
     * `search.exclude`, or the provided additional patterns. Intended for filtering file watcher events.
     *
     * @param uri The file URI to test.
     * @param additionalExcludes Extra glob patterns to exclude on top of the VS Code settings.
     * @param scope A scope for which the configuration is asked for.
     */
    public isUriExcluded(uri: vscode.Uri, additionalExcludes: string[], scope?: vscode.ConfigurationScope): boolean {
        const patterns = this.getExcludePatterns(additionalExcludes, scope);
        if (patterns.length === 0) {
            return false;
        }
        const relativePath = vscode.workspace.asRelativePath(uri, false);
        // Check the path itself and each ancestor so that directory-level patterns
        // (e.g. `**/.git`) also match files nested inside them (e.g. `.git/config`).
        const segments = relativePath.split('/');
        for (let i = segments.length; i > 0; i--) {
            const candidate = segments.slice(0, i).join('/');
            if (patterns.some(pattern => minimatch(candidate, pattern, { dot: true }))) {
                return true;
            }
        }
        return false;
    }

    /**
     * Describe a roku-deploy device config (a local `{host}` config, or a Roku Cloud Emulator
     * config addressed by instanceUrl/id/esn) by whichever address field it has, for dialogs and
     * error messages. A Roku Cloud Emulator config has no host, so the host cannot be printed
     * directly.
     * @param device the device config to describe
     * @param fallback the label to use when the config carries no recognizable address
     */
    public describeDevice(device: DeviceConfig | undefined, fallback = 'unknown'): string {
        if (!device) {
            return fallback;
        }
        if (isLocalDeviceConfig(device)) {
            return device.host;
        }
        if (isRceDeviceConfigByUrl(device)) {
            return device.instanceUrl;
        }
        if (isRceDeviceConfigById(device)) {
            return String(device.id);
        }
        if (isRceDeviceConfigByEsn(device)) {
            return device.esn;
        }
        return fallback;
    }
}

const util = new Util();
export { util };
