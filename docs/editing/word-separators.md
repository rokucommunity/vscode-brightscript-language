# Editor Word Separators

BrightScript uses type designator suffixes on variable names: `name$` is a string, `count%` an integer, `ratio!` a float, `total#` a double and `id&` a long integer. VS Code treats `$`, `%`, `!`, `#` and `&` as word separators by default, so double-clicking `name$` selects only `name`, and word navigation stops before the suffix.

To treat the suffix as part of the name, remove those characters from `editor.wordSeparators` for BrightScript and BrighterScript files in your settings:

```json title="settings.json"
{
    "[brightscript]": {
        "editor.wordSeparators": "`~@^*()-=+[{]}\\|;:'\",.<>/?"
    },
    "[brighterscript]": {
        "editor.wordSeparators": "`~@^*()-=+[{]}\\|;:'\",.<>/?"
    }
}
```
