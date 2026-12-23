# Syntax Highlighting

The TextMate grammars in [`syntaxes/`](https://github.com/RokuCommunity/vscode-brightscript-language/tree/master/syntaxes) color BrightScript, BrighterScript, and the BrightScript inside of XML `CDATA` blocks.

## See what a change looks like
`npm run syntax-colorize` renders code files (`.brs`, `.bs` and `.xml`) to PNG images, using the grammars from your working tree and VS Code's Dark+ theme. It prints the path of each image.

```bash
npm run syntax-colorize -- path/to/main.bs "path/to/components/**/*.xml"
```

Use `--compare` with any git ref to see what your change does. You get a `.before.png` (the grammars from that ref) and an `.after.png` (your working tree), with the text that looks different underlined in both. It also lists every visible change, along with its colors and scopes.

```bash
npm run syntax-colorize -- path/to/main.bs --compare origin/master
```

Pull requests that change a grammar need to include the before and after images. Drag them into the description on GitHub. AI agents can't do that, so [`CLAUDE.md`](https://github.com/RokuCommunity/vscode-brightscript-language/blob/master/CLAUDE.md) has steps for publishing them from the command line.

| Option | Description |
| --- | --- |
| `--compare <ref>` | Render before and after images, compared to this git ref |
| `--lines <start-end>` | Only render these lines, like `10-25` |
| `--out-dir <dir>` | Where to write the images. Defaults to `out/syntax-colorize` |
| `--scale <number>` | Image resolution multiplier. Defaults to `2` |

## What the images don't show
The images show only what the grammars do. VS Code draws a few things on top of that, so an editor can look slightly different:

- **Bracket pair colors**, which are on by default and recolor `()`, `[]` and `{}`
- **Semantic highlighting** from the language server, once it has parsed the project
