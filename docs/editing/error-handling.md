# Ignoring Errors and Warnings

Sometimes a diagnostic is wrong for your code, or a warning just isn't useful to you. You can hide diagnostics for a single line, a block of code, a whole file, or your whole project.

Every diagnostic has a code, shown next to its message in the **Problems** panel and in the hover (for example, `1001`). Use the code to hide that one diagnostic while still seeing the rest.

## The quickest way: quick fixes
Put the cursor on a diagnostic and open the quick fix menu (the lightbulb, or **Ctrl+.** / **Cmd+.**). Every diagnostic has two quick fixes:

- **Disable _code_ for this line** adds the code to a `bs:disable-next-line` comment above the line, creating the comment if there isn't one.
- **Disable _code_ for this file** adds the code to a `bs:disable` comment at the top of the file, creating the comment if there isn't one.

## For one line
Add a comment on the line, or on the line before it:

| Comment | Hides |
| --- | --- |
| `'bs:disable-line` | Every diagnostic on this line |
| `'bs:disable-line: 1001 1002` | Only the listed codes on this line |
| `'bs:disable-next-line` | Every diagnostic on the next line |
| `'bs:disable-next-line: 1001 1002` | Only the listed codes on the next line |

```brightscript
sub main()
    'bs:disable-next-line
    doSomething(

    doSomething( 'bs:disable-line

    'hide only "expected 0 arguments, but got 3"
    doSomething(1, 2, 3) 'bs:disable-line: 1002
end sub

sub doSomething()
end sub
```

## For a block of code or a whole file
`bs:disable` hides diagnostics from that line until a matching `bs:enable`, or to the end of the file if there isn't one. So a `bs:disable` at the top of a file covers the whole file.

| Comment | Effect |
| --- | --- |
| `'bs:disable` | Hide every diagnostic until `bs:enable` |
| `'bs:disable: 1001 1002` | Hide only the listed codes until `bs:enable` |
| `'bs:enable` | End the `bs:disable` block |
| `'bs:enable: 1001` | Show the listed codes again, while the rest stay hidden |

```brightscript
' bs:disable: 1001 1002

sub main()
    doSomething()
end sub
```

To hide everything except one code:

```brightscript
' bs:disable
' bs:enable: 1001

sub main()
    doSomething()
end sub
```

The same comments work in XML files:

```xml
<?xml version="1.0" encoding="utf-8" ?>
<!-- bs:disable: 1006 -->
<component name="Foo">
</component>
```

## For the whole project
To hide a diagnostic everywhere, or in a set of files, use `diagnosticFilters` in your [`bsconfig.json`](index.md#other-layouts-bsconfigjson):

```jsonc title="bsconfig.json"
{
    "diagnosticFilters": [
        // hide this code everywhere
        1013,
        // hide everything in third-party code
        "source/vendor/**/*",
        // hide one code in some files
        { "src": "components/legacy/**/*", "codes": [1001] }
    ]
}
```

See the [BrighterScript docs](https://github.com/rokucommunity/brighterscript#bsconfigjson-options) for every option.
