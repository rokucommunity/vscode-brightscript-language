/**
 * Renders code files to PNG images, colored by this extension's TextMate grammars and VS Code's Dark+ theme.
 * This makes it possible to actually look at the result of a grammar change (and to show a before/after in a pull request).
 *
 *   npm run syntax-colorize -- path/to/file.bs path/to/other.brs
 *   npm run syntax-colorize -- path/to/file.bs --compare origin/master
 *
 * The tokenizer (vscode-textmate + vscode-oniguruma) is the same one VS Code uses, and the font ships as an npm package,
 * so the images don't depend on what's installed on the machine.
 */
import * as childProcess from 'child_process';
import * as fsExtra from 'fs-extra';
import * as glob from 'glob';
import * as path from 'path';
import * as yargs from 'yargs';
import { Resvg } from '@resvg/resvg-js';
import * as oniguruma from 'vscode-oniguruma';
import * as textmate from 'vscode-textmate';

const projectDir = path.resolve(__dirname, '..');
const nodeModulesDir = path.join(projectDir, 'node_modules');

/**
 * Grammars that VS Code ships with, which ours inject into or are embedded in
 */
const builtInGrammars = {
    'text.xml': 'xml',
    'source.java': 'java'
};
const builtInLanguages = {
    '.xml': 'text.xml'
};

const fontFamily = 'DejaVu Sans Mono';
const fontDir = path.join(nodeModulesDir, 'dejavu-fonts-ttf', 'ttf');
const fontFiles = ['', '-Bold', '-Oblique', '-BoldOblique'].map(x => path.join(fontDir, `DejaVuSansMono${x}.ttf`));

const fontSize = 14;
//every glyph in DejaVu Sans Mono is 1233 units wide, out of 2048 per em
const charWidth = fontSize * 1233 / 2048;
const lineHeight = 19;
const headerHeight = 30;
const padding = 12;
const tabSize = 4;
const changedColor = '#E2A33B';
//the image renderer (and most image viewers) can't cope with images taller than this many pixels
const maxImageHeight = 32000;

export interface Segment {
    text: string;
    foreground: string;
    background: string;
    italic: boolean;
    bold: boolean;
    underline: boolean;
    strikethrough: boolean;
    /**
     * The TextMate scopes, outermost first. These don't affect how the segment looks
     */
    scopes: string[];
}

export type Line = Segment[];

export interface LineRange {
    start: number;
    end: number;
}

/**
 * Tokenizes code using the grammars from the working tree, or from any git ref
 */
export class Colorizer {
    /**
     * @param ref the git ref to read package.json and the grammars from. Omit to use the working tree
     */
    constructor(private ref?: string) {
        const { contributes } = JSON.parse(this.readProjectFile('package.json'));
        this.grammars = contributes.grammars;
        this.languages = contributes.languages;
        this.theme = fsExtra.readJsonSync(path.join(nodeModulesDir, 'tm-themes', 'themes', 'dark-plus.json'));
        this.registry = new textmate.Registry({
            onigLib: loadOniguruma(),
            theme: {
                name: this.theme.name,
                settings: [
                    //the first entry is the default color for text that no other rule matches
                    { settings: { foreground: this.foreground, background: this.background } },
                    ...this.theme.tokenColors
                ]
            },
            loadGrammar: (scopeName) => Promise.resolve(this.loadGrammar(scopeName)),
            getInjections: (scopeName) => this.grammars.filter(x => x.injectTo?.includes(scopeName)).map(x => x.scopeName)
        });
    }

    private grammars: Array<{ language?: string; scopeName: string; path: string; injectTo?: string[] }>;

    private languages: Array<{ id: string; extensions?: string[] }>;

    private theme: { name: string; colors: Record<string, string>; tokenColors: textmate.IRawTheme['settings'] };

    private registry: textmate.Registry;

    public get foreground() {
        return this.theme.colors['editor.foreground'];
    }

    public get background() {
        return this.theme.colors['editor.background'];
    }

    private readProjectFile(filePath: string) {
        if (!this.ref) {
            return fsExtra.readFileSync(path.join(projectDir, filePath), 'utf8');
        }
        const gitPath = path.posix.normalize(filePath);
        try {
            return childProcess.execFileSync('git', ['show', `${this.ref}:${gitPath}`], {
                cwd: projectDir,
                encoding: 'utf8',
                maxBuffer: 100 * 1024 * 1024,
                stdio: 'pipe'
            });
        } catch (e) {
            throw new Error(`Unable to read '${gitPath}' from git ref '${this.ref}': ${e.stderr || e.message}`);
        }
    }

    private loadGrammar(scopeName: string) {
        const grammar = this.grammars.find(x => x.scopeName === scopeName);
        if (grammar) {
            return textmate.parseRawGrammar(this.readProjectFile(grammar.path), grammar.path);
        }
        const builtIn = builtInGrammars[scopeName];
        if (builtIn) {
            return fsExtra.readJsonSync(path.join(nodeModulesDir, 'tm-grammars', 'grammars', `${builtIn}.json`));
        }
        return null;
    }

    private getScopeName(filePath: string) {
        const extension = path.extname(filePath).toLowerCase();
        const language = this.languages.find(x => x.extensions?.includes(extension));
        const scopeName = this.grammars.find(x => language && x.language === language.id)?.scopeName ?? builtInLanguages[extension];
        if (!scopeName) {
            throw new Error(`Don't know how to colorize '${filePath}': no grammar for '${extension}' files`);
        }
        return scopeName;
    }

    /**
     * @param filePath only used to figure out the language
     */
    public async colorize(filePath: string, code: string): Promise<Line[]> {
        const grammar = await this.registry.loadGrammar(this.getScopeName(filePath));
        const colorMap = this.registry.getColorMap();
        const result: Line[] = [];
        let colorState = textmate.INITIAL;
        let scopeState = textmate.INITIAL;

        for (const text of splitLines(code)) {
            //this is what VS Code calls to get the colors. The tokens are pairs of [startIndex, metadata]
            const { tokens, ruleStack } = grammar.tokenizeLine2(text, colorState);
            colorState = ruleStack;
            //that doesn't include the scope names, so get those separately
            const scopeResult = grammar.tokenizeLine(text, scopeState);
            scopeState = scopeResult.ruleStack;

            const line: Line = [];
            //tokenizeLine2 merges neighbors that look the same, so every one of its boundaries is also a boundary here
            for (const { startIndex, endIndex, scopes } of scopeResult.tokens) {
                let tokenIndex = 0;
                while (tokenIndex + 2 < tokens.length && tokens[tokenIndex + 2] <= startIndex) {
                    tokenIndex += 2;
                }
                const metadata = tokens[tokenIndex + 1];
                //see EncodedTokenDataConsts in vscode-textmate
                const fontStyle = (metadata >>> 11) & 0b1111;
                const segmentText = text.slice(startIndex, endIndex);
                if (segmentText) {
                    line.push({
                        text: segmentText,
                        foreground: colorMap[(metadata >>> 15) & 0b111111111],
                        background: colorMap[metadata >>> 24],
                        italic: (fontStyle & 1) > 0,
                        bold: (fontStyle & 2) > 0,
                        underline: (fontStyle & 4) > 0,
                        strikethrough: (fontStyle & 8) > 0,
                        scopes: scopes
                    });
                }
            }
            result.push(line);
        }
        return result;
    }
}

let onigurumaPromise: Promise<textmate.IOnigLib>;
function loadOniguruma() {
    onigurumaPromise ??= (async () => {
        const wasm = await fsExtra.readFile(path.join(nodeModulesDir, 'vscode-oniguruma', 'release', 'onig.wasm'));
        await oniguruma.loadWASM(wasm);
        return {
            createOnigScanner: oniguruma.createOnigScanner,
            createOnigString: oniguruma.createOnigString
        };
    })();
    return onigurumaPromise;
}

function splitLines(code: string) {
    const lines = code.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
    //don't show an empty line for the trailing newline
    if (lines.length > 1 && lines[lines.length - 1] === '') {
        lines.pop();
    }
    return lines;
}

function getStyleKey(segment: Segment) {
    return [
        segment.foreground,
        segment.background,
        segment.italic && 'italic',
        segment.bold && 'bold',
        segment.underline && 'underline',
        segment.strikethrough && 'strikethrough'
    ].filter(x => x).join(' ');
}

export interface Change {
    /**
     * 1-based
     */
    line: number;
    /**
     * 1-based
     */
    column: number;
    text: string;
    before: Segment;
    after: Segment;
}

/**
 * Find the text that looks different between two colorizations of the same code. Scope changes that have no visible effect are ignored.
 */
export function findChanges(before: Line[], after: Line[]) {
    const changes: Change[] = [];
    for (let i = 0; i < after.length; i++) {
        //one entry per character
        const beforeChars = before[i].flatMap(segment => segment.text.split('').map(() => segment));
        const afterChars = after[i].flatMap(segment => segment.text.split('').map(char => ({ char: char, segment: segment })));
        let current: Change;
        for (let column = 0; column < afterChars.length; column++) {
            const { char, segment } = afterChars[column];
            const isVisible = char.trim() !== '' || segment.background !== beforeChars[column].background || segment.underline !== beforeChars[column].underline;
            if (!isVisible) {
                continue;
            }
            if (getStyleKey(beforeChars[column]) === getStyleKey(segment)) {
                current = undefined;
            } else if (current?.before === beforeChars[column] && current?.after === segment) {
                //include any whitespace that was skipped since the last character
                current.text = afterChars.slice(current.column - 1, column + 1).map(x => x.char).join('');
            } else {
                current = { line: i + 1, column: column + 1, text: char, before: beforeChars[column], after: segment };
                changes.push(current);
            }
        }
    }
    return changes;
}

function escapeXml(text: string) {
    return text
        //characters that aren't allowed in xml
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '\uFFFD')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

//characters that are two columns wide (east asian and emoji)
const wideCharacter = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Emoji_Presentation}/u;

/**
 * Lay out a line of code on the character grid. Returns pieces of text that can be drawn in one go, along with the column they start at.
 */
function layoutLine(line: Line) {
    const pieces: Array<{ text: string; column: number; width: number; segment: Segment }> = [];
    //the column of each character (by string index), plus where the line ends
    const charColumns: number[] = [];
    let column = 0;
    for (const segment of line) {
        let piece: typeof pieces[0];
        for (const char of segment.text) {
            const isWide = wideCharacter.test(char);
            const width = char === '\t' ? tabSize - (column % tabSize) : (isWide ? 2 : 1);
            if (!piece || isWide || char === '\t') {
                piece = { text: '', column: column, width: 0, segment: segment };
                pieces.push(piece);
            }
            piece.text += char === '\t' ? ' ' : char;
            piece.width += width;
            //emoji are two characters long in a js string
            charColumns.push(...char.split('').map(() => column));
            column += width;
            //whatever comes after an oddly sized character needs its own position
            if (width !== 1 || char === '\t') {
                piece = undefined;
            }
        }
    }
    charColumns.push(column);
    return { pieces: pieces, columns: column, charColumns: charColumns };
}

export interface RenderOptions {
    title: string;
    foreground: string;
    background: string;
    /**
     * Only render these (1-based, inclusive) lines
     */
    range?: LineRange;
    /**
     * Text to underline
     */
    changes?: Array<Pick<Change, 'line' | 'column' | 'text'>>;
    /**
     * Image pixels per css pixel
     */
    scale?: number;
}

export function renderSvg(lines: Line[], options: RenderOptions) {
    const start = options.range?.start ?? 1;
    const end = Math.min(options.range?.end ?? lines.length, lines.length);
    const layouts = lines.slice(start - 1, end).map(x => layoutLine(x));

    const gutterColumns = String(end).length;
    const codeX = padding + ((gutterColumns + 2) * charWidth);
    const contentWidth = Math.max(...layouts.map(x => codeX + (x.columns * charWidth)), padding + (options.title.length * charWidth));
    const width = Math.ceil(contentWidth + padding);
    const height = headerHeight + (layouts.length * lineHeight) + padding;

    const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="${fontFamily}" font-size="${fontSize}">`,
        `<rect width="100%" height="100%" fill="${options.background}"/>`,
        `<rect width="100%" height="${headerHeight - 8}" fill="#252526"/>`,
        `<text x="${padding}" y="16" fill="#CCCCCC" xml:space="preserve">${escapeXml(options.title)}</text>`
    ];
    for (let i = 0; i < layouts.length; i++) {
        const lineNumber = start + i;
        const top = headerHeight + (i * lineHeight);
        const baseline = top + 14;
        const changes = options.changes?.filter(x => x.line === lineNumber) ?? [];
        svg.push(`<text x="${padding}" y="${baseline}" fill="${changes.length > 0 ? changedColor : '#858585'}" xml:space="preserve">${String(lineNumber).padStart(gutterColumns)}</text>`);

        for (const { text, column, width: columns, segment } of layouts[i].pieces) {
            const x = (codeX + (column * charWidth)).toFixed(3);
            const pieceWidth = (columns * charWidth).toFixed(3);
            if (segment.background !== options.background) {
                svg.push(`<rect x="${x}" y="${top}" width="${pieceWidth}" height="${lineHeight}" fill="${segment.background}"/>`);
            }
            //draw these by hand because text-decoration skips whitespace
            if (segment.underline) {
                svg.push(`<rect x="${x}" y="${baseline + 2}" width="${pieceWidth}" height="1" fill="${segment.foreground}"/>`);
            }
            if (segment.strikethrough) {
                svg.push(`<rect x="${x}" y="${baseline - 5}" width="${pieceWidth}" height="1" fill="${segment.foreground}"/>`);
            }
            if (text.trim()) {
                const style = `${segment.bold ? ' font-weight="bold"' : ''}${segment.italic ? ' font-style="oblique"' : ''}`;
                svg.push(`<text x="${x}" y="${baseline}" fill="${segment.foreground}"${style} xml:space="preserve">${escapeXml(text)}</text>`);
            }
        }
        for (const change of changes) {
            const startColumn = layouts[i].charColumns[change.column - 1];
            const endColumn = layouts[i].charColumns[change.column - 1 + change.text.length];
            svg.push(`<rect class="change" x="${(codeX + (startColumn * charWidth)).toFixed(3)}" y="${baseline + 3}" width="${((endColumn - startColumn) * charWidth).toFixed(3)}" height="1.5" fill="${changedColor}"/>`);
        }
    }
    svg.push('</svg>');
    return { svg: svg.join('\n'), height: height };
}

export function renderPng(lines: Line[], options: RenderOptions) {
    const { svg, height } = renderSvg(lines, options);
    const scale = options.scale ?? 2;
    if (height * scale > maxImageHeight) {
        throw new Error(`${options.title} is too long to fit in one image. Use --lines to pick a part of it (or a smaller --scale)`);
    }
    return new Resvg(svg, {
        fitTo: { mode: 'zoom', value: scale },
        font: {
            fontFiles: fontFiles,
            defaultFontFamily: fontFamily,
            monospaceFamily: fontFamily,
            //the bundled font doesn't have east asian characters or emoji, so those have to come from the system
            loadSystemFonts: wideCharacter.test(svg)
        }
    }).render().asPng();
}

export function parseLineRange(text: string): LineRange {
    const [, start, end] = /^(\d+)(?:-(\d+))?$/.exec(text) ?? [];
    const range = { start: Number(start), end: Number(end ?? start) };
    if (!start || range.start < 1 || range.end < range.start) {
        throw new Error(`Invalid line range '${text}'. Expected something like '10-25'`);
    }
    return range;
}

/**
 * The path of a file relative to the cwd, or just its name if it's somewhere else
 */
function getDisplayPath(filePath: string) {
    const relativePath = path.relative(process.cwd(), filePath);
    const isOutside = relativePath.startsWith('..') || path.isAbsolute(relativePath);
    return (isOutside ? path.basename(filePath) : relativePath).replace(/\\/g, '/');
}

function describeSegment(segment: Segment) {
    return `${getStyleKey({ ...segment, background: undefined })} (${segment.scopes[segment.scopes.length - 1]})`;
}

export interface RunOptions {
    files: string[];
    outDir: string;
    compare?: string;
    lines?: string;
    scale?: number;
}

/**
 * @returns the paths to the images
 */
export async function run(options: RunOptions) {
    const range = options.lines ? parseLineRange(options.lines) : undefined;
    const files = options.files.flatMap(file => {
        //the file might have glob characters in its name
        const matches = fsExtra.pathExistsSync(file) ? [file] : glob.sync(file.replace(/\\/g, '/'), { nodir: true });
        if (matches.length === 0) {
            throw new Error(`File not found: ${file}`);
        }
        return matches.map(x => path.resolve(x));
    });

    const after = new Colorizer();
    const before = options.compare ? new Colorizer(options.compare) : undefined;
    const imagePaths: string[] = [];
    const nameCounts = new Map<string, number>();

    for (const file of new Set(files)) {
        const code = await fsExtra.readFile(file, 'utf8');
        const name = getDisplayPath(file);
        //keep the folder structure, and number the leftover duplicates, so files with the same name don't overwrite each other
        const count = (nameCounts.get(name) ?? 0) + 1;
        nameCounts.set(name, count);
        const outputName = count > 1 ? `${name}.${count}` : name;
        const lineCount = splitLines(code).length;
        if (range?.start > lineCount) {
            throw new Error(`Line ${range.start} is past the end of ${name}, which has ${lineCount} lines`);
        }

        const write = async (lines: Line[], suffix: string, label: string, changes?: Change[]) => {
            const imagePath = path.join(options.outDir, `${outputName}${suffix}.png`);
            await fsExtra.outputFile(imagePath, renderPng(lines, {
                title: name + label,
                foreground: after.foreground,
                background: after.background,
                range: range,
                changes: changes,
                scale: options.scale
            }));
            imagePaths.push(imagePath);
            console.log(imagePath);
        };

        const afterLines = await after.colorize(file, code);
        if (!before) {
            await write(afterLines, '', '');
            continue;
        }

        const beforeLines = await before.colorize(file, code);
        const changes = findChanges(beforeLines, afterLines).filter(x => !range || (x.line >= range.start && x.line <= range.end));
        const changedLines = new Set(changes.map(x => x.line));
        await write(beforeLines, '.before', ` (before: ${options.compare})`, changes);
        await write(afterLines, '.after', ' (after)', changes);

        console.log(changes.length === 0 ? '  no visible changes' : `  visible changes on ${changedLines.size} line(s):`);
        for (const change of changes) {
            console.log(`  ${change.line}:${change.column} '${change.text}' ${describeSegment(change.before)} -> ${describeSegment(change.after)}`);
        }
    }
    return imagePaths;
}

if (require.main === module) {
    const argv = yargs
        .usage('npm run syntax-colorize -- <files..> [options]\n\nRender code files to PNG images, using the TextMate grammars from this repo and the Dark+ theme')
        .option('files', { type: 'array', string: true, description: 'The files (or globs) to render. Same as listing them without a flag' })
        .option('compare', { type: 'string', requiresArg: true, description: 'Git ref to compare with. Renders a before image (grammars from that ref) and an after image (grammars from the working tree), and lists what changed' })
        .option('lines', { type: 'string', requiresArg: true, description: 'Only render these lines, like 10-25' })
        .option('out-dir', { type: 'string', requiresArg: true, default: path.join(projectDir, 'out', 'syntax-colorize'), description: 'Where to write the images' })
        .option('scale', { type: 'number', requiresArg: true, default: 2, description: 'Image resolution multiplier' })
        .check((args) => {
            if (!(args.scale > 0)) {
                throw new Error('--scale must be a number greater than 0');
            }
            if (args._.length === 0 && !args.files?.length) {
                throw new Error('No files specified');
            }
            return true;
        })
        .strict()
        .argv;

    run({
        files: [...argv._.map(x => String(x)), ...(argv.files ?? [])],
        outDir: path.resolve(argv['out-dir']),
        compare: argv.compare,
        lines: argv.lines,
        scale: argv.scale
    }).catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
    });
}
