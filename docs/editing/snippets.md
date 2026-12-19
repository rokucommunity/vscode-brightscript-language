# Snippets

The extension includes snippets for common BrightScript, BrighterScript and SceneGraph XML code. Type a snippet's prefix and press **Tab** (or pick it from the completion list) to insert it. Press **Tab** again to move between the placeholders.

## BrightScript and BrighterScript
These work in `.brs` and `.bs` files.

| Prefix | Inserts |
| --- | --- |
| `sub` | A `sub` |
| `function` | A `function` |
| `function-as` | A `function` with a return type |
| `if` | An `if` block |
| `if-else` | An `if` / `else` block |
| `for-each` | A `for each` loop |

For example, `sub` inserts:

```brightscript
sub subName(params)

end sub
```

with `subName` and `params` selected for you to replace, and the cursor ending up inside the block.

## BrighterScript only
These work in `.bs` files.

| Prefix | Inserts |
| --- | --- |
| `class` | A class with a constructor |
| `class-extends` | A class that extends another class |
| `namespace` | A namespace |
| `import` | An `import` statement |

## SceneGraph XML

| Prefix | Inserts |
| --- | --- |
| `<component` | A `<component>` with a `<script>` tag for its code-behind file |
| `<component-extends` | The same, with an `extends` attribute |
| `<interface` | An `<interface>` block |
| `<field` | A `<field>`, with a list of every field type to pick from |
| `<field-alias` | A `<field>` with an `alias` attribute |
| `<function` | A `<function>` (a callable field) |
| `<children` | A `<children>` block |
| `<script` | A `<script>` tag that imports a file |
| `<script-inline` | A `<script>` tag with inline code in a `CDATA` block |

For example, `<component` inserts:

```xml
<component name="ComponentName">
    <script type="text/brightscript" uri="ComponentName.brs" />

</component>
```

Typing a new name for the component updates the script's file name too.

## Adding your own
To add snippets of your own, run **Snippets: Configure Snippets** from the Command Palette and choose `brightscript`, `brighterscript` or `xml`. See [Snippets in Visual Studio Code](https://code.visualstudio.com/docs/editing/userdefinedsnippets).
