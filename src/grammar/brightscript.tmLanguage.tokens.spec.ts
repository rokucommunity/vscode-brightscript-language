import { expect } from 'chai';
import { createRegistry } from 'vscode-tmgrammar-test/dist/src/unit/index.js';
import { standardizePath as s } from 'brighterscript';

const grammarPath = s`${__dirname}/../../syntaxes/brightscript.tmLanguage.json`;

/**
 * Token-based grammar tests. Unlike the caret-assertion tests in `brightscript.tmLanguage.spec.ts`, these tokenize real
 * multi-line source and compare the *complete* list of meaningful tokens (text + innermost scope), so any token that
 * gets colored differently than expected (or that stops being colored) fails the test.
 *
 * Tokens are reported with their full scope stack (excluding `source.brs` and `meta.*`). Whitespace-only tokens and tokens
 * that have no other scope (like `,` and most `(`) are omitted.
 */

const VAR = 'entity.name.variable.local.brs';
const FUNC = 'entity.name.function.brs';
const MEMBER_FUNC = 'entity.name.function.member.brs';
const CUSTOM_TYPE = 'support.type.brs entity.name.type.brs';
const OP = 'keyword.operator.brs';
const LOGICAL = 'keyword.operator.logical.word';
const NUM = 'constant.numeric.brs';
const STR = 'string.quoted.double.brs';
const KW = 'keyword.control.brs';
const FLOW_RETURN = 'keyword.control.flow.return.brs';
const LOOP = 'keyword.control.loop.brs';
const TRY = 'keyword.control.trycatch.brs';
const DECL = 'keyword.declaration.function.brs';
const TYPE = 'storage.type.brs';
const AS = 'keyword.control.as.brs';
const PROP = 'variable.other.object.property.brs';
const THIS = 'keyword.other.this.brs';
const COMMENT = 'comment.line.apostrophe.brs punctuation.definition.comment.brs';
const REM = 'comment.line.rem.brs';
const TRUE = 'constant.language.boolean.true.brs';
const FALSE = 'constant.language.boolean.false.brs';
const NULL = 'constant.language.null.brs';
const MODIFIER = 'storage.modifier.brs';
const IFACE_PROP = 'variable.object.property.brs';
const PAREN_BEGIN = 'punctuation.definition.parameters.begin.brs';
const PAREN_END = 'punctuation.definition.parameters.end.brs';

let registryPromise: Promise<any>;
async function getGrammar() {
    registryPromise ??= Promise.resolve(createRegistry([grammarPath]));
    const registry = await registryPromise;
    return registry.loadGrammar('source.brs');
}

/**
 * Tokenize the code and return `text|scope` strings, where scope is the innermost scope of the token
 */
async function tokenize(code: string): Promise<string[]> {
    const grammar = await getGrammar();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { INITIAL } = require('vscode-textmate');
    let ruleStack = INITIAL;
    const result: string[] = [];
    for (const line of code.split(/\r?\n/)) {
        const lineTokens = grammar.tokenizeLine(line, ruleStack);
        ruleStack = lineTokens.ruleStack;
        const merged: Array<{ text: string; scopes: string[] }> = [];
        for (const token of lineTokens.tokens) {
            const text = line.substring(token.startIndex, token.endIndex);
            const last = merged[merged.length - 1];
            if (last && last.scopes.join(' ') === token.scopes.join(' ')) {
                last.text += text;
            } else {
                merged.push({ text: text, scopes: token.scopes });
            }
        }
        for (const token of merged) {
            const scope = token.scopes.filter(x => x !== 'source.brs' && !x.startsWith('meta.')).join(' ');
            if (token.text.trim() === '' || scope === '') {
                continue;
            }
            result.push(`${token.text.trim()}|${scope}`);
        }
    }
    return result;
}

/**
 * Assert that the code produces exactly these tokens, in order. Each expected entry is `[text, scope]`.
 */
async function expectTokens(code: string, expected: Array<[string, string]>) {
    const actual = await tokenize(code);
    expect(actual).to.eql(expected.map(x => `${x[0]}|${x[1]}`));
}

describe('brightscript.tmlanguage.json token tests', () => {
    describe('comments', () => {
        it('colors apostrophe comments', async () => {
            await expectTokens(`' hello world`, [['\' hello world', COMMENT]]);
        });

        it('colors trailing apostrophe comments', async () => {
            await expectTokens(`x = 1 ' trailing`, [
                ['x', VAR], ['=', OP], ['1', NUM], ['\' trailing', COMMENT]
            ]);
        });

        it('does not treat an apostrophe in a string as a comment', async () => {
            await expectTokens(`x = "it's"`, [
                ['x', VAR], ['=', OP], ['"it\'s"', STR]
            ]);
        });

        it('colors rem comments case-insensitively', async () => {
            await expectTokens(`rem a remark`, [['rem a remark', REM]]);
            await expectTokens(`REM Another`, [['REM Another', REM]]);
            await expectTokens(`    Rem indented`, [['Rem indented', REM]]);
        });

        it('does not treat identifiers that start with rem as comments', async () => {
            await expectTokens(`remaining = 1`, [['remaining', VAR], ['=', OP], ['1', NUM]]);
        });
    });

    describe('literals', () => {
        it('colors booleans, invalid, and numbers', async () => {
            await expectTokens(`a = true`, [['a', VAR], ['=', OP], ['true', TRUE]]);
            await expectTokens(`a = FALSE`, [['a', VAR], ['=', OP], ['FALSE', FALSE]]);
            await expectTokens(`a = invalid`, [['a', VAR], ['=', OP], ['invalid', NULL]]);
            await expectTokens(`a = 0xFF`, [['a', VAR], ['=', OP], ['0xFF', NUM]]);
            await expectTokens(`a = 1.5e-3`, [['a', VAR], ['=', OP], ['1.5e-3', NUM]]);
            await expectTokens(`a = 5L`, [['a', VAR], ['=', OP], ['5L', NUM]]);
        });

        it('colors strings, including escaped quotes', async () => {
            await expectTokens(`a = "hello"`, [['a', VAR], ['=', OP], ['"hello"', STR]]);
            await expectTokens(`a = "a""b"`, [['a', VAR], ['=', OP], ['"a""b"', STR]]);
            await expectTokens(`a = ""`, [['a', VAR], ['=', OP], ['""', STR]]);
        });

        it('does not color keywords inside strings', async () => {
            await expectTokens(`a = "if then end sub true 123"`, [
                ['a', VAR], ['=', OP], ['"if then end sub true 123"', STR]
            ]);
        });

        it('colors roku component names inside strings', async () => {
            await expectTokens(`a = CreateObject("roSGNode", "Label")`, [
                ['a', VAR], ['=', OP], ['CreateObject', FUNC], ['"', STR], ['roSGNode', `${STR} support.class.brs`], ['"', STR], ['"Label"', STR]
            ]);
        });

        it('colors template strings with embedded expressions', async () => {
            await expectTokens('a = `hello ${name} world`', [
                ['a', VAR], ['=', OP],
                ['`hello', 'string.template.brs'],
                ['${', 'punctuation.definition.template-expression.begin.brs'],
                ['name', VAR],
                ['}', 'punctuation.definition.template-expression.end'],
                ['world`', 'string.template.brs']
            ]);
        });
    });

    describe('type designators', () => {
        it('colors identifiers with type designator characters as variables', async () => {
            await expectTokens(`name$ = "a"`, [['name$', VAR], ['=', OP], ['"a"', STR]]);
            await expectTokens(`count% = 5`, [['count%', VAR], ['=', OP], ['5', NUM]]);
            await expectTokens(`pi! = 3.14`, [['pi!', VAR], ['=', OP], ['3.14', NUM]]);
            await expectTokens(`big# = 1`, [['big#', VAR], ['=', OP], ['1', NUM]]);
            await expectTokens(`long& = 1`, [['long&', VAR], ['=', OP], ['1', NUM]]);
        });
    });

    describe('operators', () => {
        it('colors comparison, math and assignment operators', async () => {
            await expectTokens(`a = b >= c`, [['a', VAR], ['=', OP], ['b', VAR], ['>=', OP], ['c', VAR]]);
            await expectTokens(`a = b ^ c`, [['a', VAR], ['=', OP], ['b', VAR], ['^', OP], ['c', VAR]]);
            await expectTokens(`a = b + c`, [['a', VAR], ['=', OP], ['b', VAR], ['+', OP], ['c', VAR]]);
            await expectTokens(`a = b - c`, [['a', VAR], ['=', OP], ['b', VAR], ['-', OP], ['c', VAR]]);
            await expectTokens(`a = b * c`, [['a', VAR], ['=', OP], ['b', VAR], ['*', OP], ['c', VAR]]);
            await expectTokens(`a = b / c`, [['a', VAR], ['=', OP], ['b', VAR], ['/', OP], ['c', VAR]]);
        });

        it('colors mod as an operator', async () => {
            await expectTokens(`a = b mod c`, [['a', VAR], ['=', OP], ['b', VAR], ['mod', OP], ['c', VAR]]);
        });

        it('colors and/or/not as logical operators', async () => {
            await expectTokens(`a = b and c or not d`, [
                ['a', VAR], ['=', OP], ['b', VAR], ['and', LOGICAL], ['c', VAR], ['or', LOGICAL], ['not', LOGICAL], ['d', VAR]
            ]);
        });

        it('does not color and/or/not when they are part of a longer identifier', async () => {
            await expectTokens(`android = order + notify`, [
                ['android', VAR], ['=', OP], ['order', VAR], ['+', OP], ['notify', VAR]
            ]);
        });
    });

    describe('m, super and object properties', () => {
        it('colors m, m.top, m.global', async () => {
            await expectTokens(`a = m.top.value`, [
                ['a', VAR], ['=', OP], ['m', THIS], ['top', THIS], ['value', PROP]
            ]);
            await expectTokens(`a = m.global.x`, [
                ['a', VAR], ['=', OP], ['m', THIS], ['global', THIS], ['x', PROP]
            ]);
            await expectTokens(`a = m.x`, [
                ['a', VAR], ['=', OP], ['m', THIS], ['x', PROP]
            ]);
        });

        it('colors super calls', async () => {
            await expectTokens(`super.new()`, [['super', THIS], ['new', FUNC]]);
        });

        it('colors property chains and function calls in a chain', async () => {
            await expectTokens(`x = a.b.c`, [['x', VAR], ['=', OP], ['a', VAR], ['b', PROP], ['c', PROP]]);
            await expectTokens(`a.b.doIt(1)`, [['a', VAR], ['b', PROP], ['doIt', FUNC], ['1', NUM]]);
        });

        it('colors keywords used as property names as properties', async () => {
            await expectTokens(`x.end = 1`, [['x', VAR], ['end', PROP], ['=', OP], ['1', NUM]]);
            await expectTokens(`x.then = 1`, [['x', VAR], ['then', PROP], ['=', OP], ['1', NUM]]);
            await expectTokens(`x.next = 1`, [['x', VAR], ['next', PROP], ['=', OP], ['1', NUM]]);
            await expectTokens(`x.stop = 1`, [['x', VAR], ['stop', PROP], ['=', OP], ['1', NUM]]);
            await expectTokens(`x.run = 1`, [['x', VAR], ['run', PROP], ['=', OP], ['1', NUM]]);
            await expectTokens(`x.each = 1`, [['x', VAR], ['each', PROP], ['=', OP], ['1', NUM]]);
            await expectTokens(`x.throw = 1`, [['x', VAR], ['throw', PROP], ['=', OP], ['1', NUM]]);
        });

        it('colors keywords used as associative array keys as variables, not keywords', async () => {
            await expectTokens(`x = {end: 1}`, [['x', VAR], ['=', OP], ['end', VAR], ['1', NUM]]);
            await expectTokens(`x = {then: 1, next: 2}`, [
                ['x', VAR], ['=', OP], ['then', VAR], ['1', NUM], ['next', VAR], ['2', NUM]
            ]);
        });

        it('colors optional chaining', async () => {
            await expectTokens(`a = b?.c`, [['a', VAR], ['=', OP], ['b', VAR], ['c', PROP]]);
        });

        it('colors new expressions', async () => {
            await expectTokens(`a = new Foo()`, [['a', VAR], ['=', OP], ['new', 'keyword.operator.new.brs'], ['Foo', VAR]]);
        });
    });

    describe('non-identifier keywords (then, stop, run, end, each, next, throw)', () => {
        it('colors `stop`, `end`, `next`, `run` and `throw` as keywords', async () => {
            await expectTokens(`    stop`, [['stop', KW]]);
            await expectTokens(`    end`, [['end', KW]]);
            await expectTokens(`    run`, [['run', KW]]);
            await expectTokens(`    throw "x"`, [['throw', KW], ['"x"', STR]]);
            await expectTokens(`    next`, [['next', KW]]);
        });

        it('colors keywords at the very start of the line (no leading whitespace)', async () => {
            await expectTokens(`stop`, [['stop', KW]]);
            await expectTokens(`end`, [['end', KW]]);
            await expectTokens(`next`, [['next', KW]]);
            await expectTokens(`run`, [['run', KW]]);
            await expectTokens(`throw "x"`, [['throw', KW], ['"x"', STR]]);
        });

        it('does not color the keyword when it is only a prefix of an identifier', async () => {
            await expectTokens(`endpoint = 1`, [['endpoint', VAR], ['=', OP], ['1', NUM]]);
            await expectTokens(`nextItem = 1`, [['nextItem', VAR], ['=', OP], ['1', NUM]]);
            await expectTokens(`end_of_file = 1`, [['end_of_file', VAR], ['=', OP], ['1', NUM]]);
            await expectTokens(`running = 1`, [['running', VAR], ['=', OP], ['1', NUM]]);
        });

        it('colors `then` in single-line if statements', async () => {
            await expectTokens(`if a then b = 1`, [
                ['if', KW], ['a', VAR], ['then', KW], ['b', VAR], ['=', OP], ['1', NUM]
            ]);
        });
    });

    describe('end sub / end function', () => {
        it('colors `end sub` and `end function` on their own line', async () => {
            await expectTokens(`end sub`, [['end sub', DECL]]);
            await expectTokens(`end function`, [['end function', DECL]]);
            await expectTokens(`    end sub`, [['end sub', DECL]]);
            await expectTokens(`    end function`, [['end function', DECL]]);
        });

        it('is case insensitive and tolerates extra whitespace', async () => {
            await expectTokens(`END SUB`, [['END SUB', DECL]]);
            await expectTokens(`End Function`, [['End Function', DECL]]);
            await expectTokens(`end    sub`, [['end    sub', DECL]]);
            await expectTokens(`endsub`, [['endsub', DECL]]);
            await expectTokens(`endfunction`, [['endfunction', DECL]]);
        });

        it('colors `end sub` after a colon', async () => {
            await expectTokens(`x = 1 : end sub`, [['x', VAR], ['=', OP], ['1', NUM], ['end sub', DECL]]);
            await expectTokens(`x = 1: end sub`, [['x', VAR], ['=', OP], ['1', NUM], ['end sub', DECL]]);
            await expectTokens(`x = 1 :end sub`, [['x', VAR], ['=', OP], ['1', NUM], ['end sub', DECL]]);
            await expectTokens(`x = 1:end sub`, [['x', VAR], ['=', OP], ['1', NUM], ['end sub', DECL]]);
            await expectTokens(`:end sub`, [['end sub', DECL]]);
        });

        it('colors `end function` after a colon', async () => {
            await expectTokens(`x = 1 : end function`, [['x', VAR], ['=', OP], ['1', NUM], ['end function', DECL]]);
            await expectTokens(`x = 1:end function`, [['x', VAR], ['=', OP], ['1', NUM], ['end function', DECL]]);
            await expectTokens(`x = 1 :end function`, [['x', VAR], ['=', OP], ['1', NUM], ['end function', DECL]]);
        });

        it('colors `end sub` after a colon on a single-line if', async () => {
            await expectTokens(`if true then doSomething() : end sub`, [
                ['if', KW], ['true', TRUE], ['then', KW], ['doSomething', FUNC], ['end sub', DECL]
            ]);
            await expectTokens(`if true then doSomething():end sub`, [
                ['if', KW], ['true', TRUE], ['then', KW], ['doSomething', FUNC], ['end sub', DECL]
            ]);
        });

        it('colors `end sub` after a string and a colon', async () => {
            await expectTokens(`print "a":end sub`, [['print', KW], ['"a"', STR], ['end sub', DECL]]);
        });

        it('still colors a bare `end` after a colon as a keyword', async () => {
            await expectTokens(`x = 1 : end`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW]]);
            await expectTokens(`x = 1:end`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW]]);
        });

        it('still colors other `end` keywords after a colon', async () => {
            await expectTokens(`x = 1 : end if`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW], ['if', KW]]);
            await expectTokens(`x = 1:end if`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW], ['if', KW]]);
            await expectTokens(`x = 1 : end while`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW], ['while', KW]]);
            await expectTokens(`x = 1 : end for`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW], ['for', KW]]);
            await expectTokens(`x = 1 : end try`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW], ['try', TRY]]);
        });

        it('does not color `end` followed by an identifier as end sub', async () => {
            await expectTokens(`x = 1 : end subtotal`, [['x', VAR], ['=', OP], ['1', NUM], ['end', KW], ['subtotal', VAR]]);
        });
    });

    describe('control flow', () => {
        it('colors if / else if / elseif / else / end if', async () => {
            await expectTokens([
                `if x = 1 then`,
                `    y = 2`,
                `else if x = 2 then`,
                `    y = 3`,
                `elseif x = 3`,
                `    y = 4`,
                `else`,
                `    y = 5`,
                `end if`
            ].join('\n'), [
                ['if', KW], ['x', VAR], ['=', OP], ['1', NUM], ['then', KW],
                ['y', VAR], ['=', OP], ['2', NUM],
                ['else if', KW], ['x', VAR], ['=', OP], ['2', NUM], ['then', KW],
                ['y', VAR], ['=', OP], ['3', NUM],
                ['elseif', KW], ['x', VAR], ['=', OP], ['3', NUM],
                ['y', VAR], ['=', OP], ['4', NUM],
                ['else', KW],
                ['y', VAR], ['=', OP], ['5', NUM],
                ['end if', KW]
            ]);
        });

        it('colors if with parenthesized condition', async () => {
            await expectTokens(`if (x = 1) then print "a"`, [
                ['if', KW], ['x', VAR], ['=', OP], ['1', NUM], ['then', KW], ['print', KW], ['"a"', STR]
            ]);
        });

        it('colors while loops', async () => {
            await expectTokens([
                `while true`,
                `    exit while`,
                `end while`
            ].join('\n'), [
                ['while', KW], ['true', TRUE], ['exit while', KW], ['end while', KW]
            ]);
        });

        it('colors for loops', async () => {
            await expectTokens([
                `for i = 0 to 10 step 2`,
                `    continue for`,
                `    exit for`,
                `end for`
            ].join('\n'), [
                ['for', KW], ['i', VAR], ['=', OP], ['0', NUM], ['to', KW], ['10', NUM], ['step', KW], ['2', NUM],
                ['continue for', LOOP], ['exit for', KW], ['end for', KW]
            ]);
        });

        it('colors `next` terminated for loops', async () => {
            await expectTokens([
                `for i = 0 to 1`,
                `next`
            ].join('\n'), [
                ['for', KW], ['i', VAR], ['=', OP], ['0', NUM], ['to', KW], ['1', NUM], ['next', KW]
            ]);
        });

        it('colors for each loops', async () => {
            await expectTokens([
                `for each item in items`,
                `    continue while`,
                `end for`
            ].join('\n'), [
                ['for each', KW], ['item', VAR], ['in', KW], ['items', VAR], ['continue while', LOOP], ['end for', KW]
            ]);
        });

        it('colors print and goto', async () => {
            await expectTokens(`print "hi" ; x`, [['print', KW], ['"hi"', STR], ['x', VAR]]);
            await expectTokens(`goto label1`, [['goto', KW], ['label1', VAR]]);
        });

        it('colors try / catch / throw', async () => {
            await expectTokens([
                `try`,
                `    throw "e"`,
                `catch e`,
                `    print e.message`,
                `end try`
            ].join('\n'), [
                ['try', TRY], ['throw', KW], ['"e"', STR], ['catch', TRY], ['e', VAR], ['print', KW], ['e', VAR], ['message', PROP], ['end try', TRY]
            ]);
        });

        it('colors return', async () => {
            await expectTokens(`return true`, [['return', FLOW_RETURN], ['true', TRUE]]);
        });
    });

    describe('function declarations', () => {
        it('colors named functions with typed params and return type', async () => {
            await expectTokens([
                `function foo(a as string, c as object) as boolean`,
                `    return true`,
                `end function`
            ].join('\n'), [
                ['function', DECL], ['foo', FUNC],
                ['a', 'variable.parameter.brs'], ['as', AS], ['string', TYPE],
                ['c', 'variable.parameter.brs'], ['as', AS], ['object', TYPE],
                ['as', KW], ['boolean', TYPE],
                ['return', FLOW_RETURN], ['true', TRUE],
                ['end function', DECL]
            ]);
        });

        it('colors named subs', async () => {
            await expectTokens([
                `sub bar()`,
                `end sub`
            ].join('\n'), [
                ['sub', DECL], ['bar', FUNC], ['end sub', DECL]
            ]);
        });

        it('colors anonymous functions and subs', async () => {
            await expectTokens([
                `f = function(a, b)`,
                `    return a`,
                `end function`
            ].join('\n'), [
                ['f', VAR], ['=', OP], ['function', DECL], ['a', VAR], ['b', VAR],
                ['return', FLOW_RETURN], ['a', VAR], ['end function', DECL]
            ]);
            await expectTokens([
                `g = sub()`,
                `end sub`
            ].join('\n'), [
                ['g', VAR], ['=', OP], ['sub', DECL], ['end sub', DECL]
            ]);
        });

        it('colors single-line inline functions that end with a colon-separated `end function`', async () => {
            await expectTokens(`x = function(a) : return a : end function`, [
                ['x', VAR], ['=', OP], ['function', DECL], ['a', VAR], ['return', FLOW_RETURN], ['a', VAR], ['end function', DECL]
            ]);
        });

        it('is case insensitive', async () => {
            await expectTokens([
                `FUNCTION Foo()`,
                `END FUNCTION`
            ].join('\n'), [
                ['FUNCTION', DECL], ['Foo', FUNC], ['END FUNCTION', DECL]
            ]);
        });
    });

    describe('classes and namespaces', () => {
        it('colors namespaces', async () => {
            await expectTokens([
                `namespace My.Name.Space`,
                `end namespace`
            ].join('\n'), [
                ['namespace', 'keyword.other.namespace.brs'],
                ['My', 'entity.name.type.namespace.brs'], ['.', 'punctuation.accessor.brs'],
                ['Name', 'entity.name.type.namespace.brs'], ['.', 'punctuation.accessor.brs'],
                ['Space', 'entity.name.type.namespace.brs'],
                ['end namespace', 'keyword.other.namespace.brs']
            ]);
        });

        it('colors classes with inheritance, fields and methods', async () => {
            await expectTokens([
                `class Animal extends Base`,
                `    public name as string`,
                `    private age = 1`,
                `    protected override sub speak()`,
                `    end sub`,
                `    public function run() as void`,
                `    end function`,
                `end class`
            ].join('\n'), [
                ['class', 'keyword.other.class.brs'], ['Animal', 'entity.name.type.class.brs'],
                ['extends', MODIFIER], ['Base', 'entity.name.type.class.brs'],
                ['public', MODIFIER], ['name', IFACE_PROP], ['as', KW], ['string', TYPE],
                ['private', MODIFIER], ['age', IFACE_PROP], ['=', OP], ['1', NUM],
                ['protected', MODIFIER], ['override', MODIFIER], ['sub', DECL], ['speak', FUNC],
                ['end sub', DECL],
                ['public', MODIFIER], ['function', DECL], ['run', FUNC], ['as', KW], ['void', VAR],
                ['end function', DECL],
                ['end class', 'storage.type.class.brs']
            ]);
        });
    });

    describe('statements', () => {
        it('colors import statements', async () => {
            await expectTokens(`import "pkg:/source/a.bs"`, [['import', 'keyword.control.import.brs'], ['"pkg:/source/a.bs"', STR]]);
        });

        it('colors alias statements', async () => {
            await expectTokens(`alias xyz = abc.def`, [
                ['alias', 'keyword.declaration.alias.brs'], ['xyz', 'entity.name.variable.brs'], ['=', 'keyword.operator.assignment.brs'],
                ['abc', VAR], ['def', PROP]
            ]);
        });

        it('colors const and dim', async () => {
            await expectTokens(`const A = 1`, [['const', TYPE], ['A', VAR], ['=', OP], ['1', NUM]]);
            await expectTokens(`dim arr[5]`, [['dim', TYPE], ['arr', VAR], ['5', NUM]]);
        });

        it('colors conditional compile statements', async () => {
            await expectTokens([
                `#const DEBUG = true`,
                `#if DEBUG`,
                `#else if other`,
                `#else`,
                `#end if`,
                `#error boom`
            ].join('\n'), [
                ['#const', 'keyword.preprocessor.const.brs'], ['DEBUG', VAR], ['=', OP], ['true', TRUE],
                ['#if', 'keyword.preprocessor.if.brs'], ['DEBUG', VAR],
                ['#else if', 'keyword.preprocessor.elseif.brs'], ['other', VAR],
                ['#else', 'keyword.preprocessor.else.brs'],
                ['#end if', 'keyword.preprocessor.endif.brs'],
                ['#error', 'keyword.preprocessor.error.brs'], ['boom', VAR]
            ]);
        });

        it('colors annotations', async () => {
            await expectTokens(`@annotation`, [['@', 'punctuation.decorator.brs'], ['annotation', 'entity.name.function.brs']]);
        });

        it('colors regex literals', async () => {
            await expectTokens(`a = /ab+c/i`, [
                ['a', VAR], ['=', OP],
                ['/', 'string.regexp.brs punctuation.definition.string.begin.brs'],
                ['ab', 'string.regexp.brs'],
                ['+', 'string.regexp.brs keyword.operator.quantifier.regexp'],
                ['c', 'string.regexp.brs'],
                ['/', 'string.regexp.brs punctuation.definition.string.end.brs'],
                ['i', 'string.regexp.brs keyword.other.brs']
            ]);
        });
    });

    describe('enums', () => {
        it('colors a full enum with and without values', async () => {
            await expectTokens([
                `enum Color`,
                `    red = "r"`,
                `    green`,
                `    blue = 3`,
                `end enum`
            ].join('\n'), [
                ['enum', 'storage.type.enum.brs'], ['Color', 'entity.name.type.enum.brs'],
                ['red', 'variable.object.enummember.brs'], ['=', 'keyword.operator.assignment.brs'], ['"r"', STR],
                ['green', 'variable.object.enummember.brs'],
                ['blue', 'variable.object.enummember.brs'], ['=', 'keyword.operator.assignment.brs'], ['3', NUM],
                ['end enum', 'storage.type.enum.brs']
            ]);
        });

        it('colors apostrophe comments between enum members', async () => {
            await expectTokens([
                `enum Color`,
                `    ' leading comment`,
                `    red = 1`,
                `    ' middle comment`,
                `    green = 2`,
                `    ' trailing comment`,
                `end enum`
            ].join('\n'), [
                ['enum', 'storage.type.enum.brs'], ['Color', 'entity.name.type.enum.brs'],
                ['\' leading comment', COMMENT],
                ['red', 'variable.object.enummember.brs'], ['=', 'keyword.operator.assignment.brs'], ['1', NUM],
                ['\' middle comment', COMMENT],
                ['green', 'variable.object.enummember.brs'], ['=', 'keyword.operator.assignment.brs'], ['2', NUM],
                ['\' trailing comment', COMMENT],
                ['end enum', 'storage.type.enum.brs']
            ]);
        });

        it('colors rem comments between enum members', async () => {
            await expectTokens([
                `enum Color`,
                `    rem a rem comment`,
                `    red = 1`,
                `end enum`
            ].join('\n'), [
                ['enum', 'storage.type.enum.brs'], ['Color', 'entity.name.type.enum.brs'],
                ['rem a rem comment', REM],
                ['red', 'variable.object.enummember.brs'], ['=', 'keyword.operator.assignment.brs'], ['1', NUM],
                ['end enum', 'storage.type.enum.brs']
            ]);
        });

        it('returns to normal coloring after the enum ends', async () => {
            await expectTokens([
                `enum Color`,
                `    red`,
                `end enum`,
                `x = 1`
            ].join('\n'), [
                ['enum', 'storage.type.enum.brs'], ['Color', 'entity.name.type.enum.brs'],
                ['red', 'variable.object.enummember.brs'],
                ['end enum', 'storage.type.enum.brs'],
                ['x', VAR], ['=', OP], ['1', NUM]
            ]);
        });
    });

    describe('interfaces', () => {
        it('colors fields, functions and subs', async () => {
            await expectTokens([
                `interface IFoo`,
                `    name as string`,
                `    sub doIt()`,
                `    function calc(a as integer) as float`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['name', IFACE_PROP], ['as', AS], ['string', TYPE],
                ['sub', 'storage.type.function.brs'], ['doIt', MEMBER_FUNC], ['(', PAREN_BEGIN], [')', PAREN_END],
                ['function', 'storage.type.function.brs'], ['calc', MEMBER_FUNC], ['(', PAREN_BEGIN], [')', PAREN_END],
                ['as', AS], ['float', TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors custom types in interface fields', async () => {
            await expectTokens([
                `interface IFoo`,
                `    child as Other`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['child', IFACE_PROP], ['as', AS], ['Other', CUSTOM_TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors optional fields', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional name as string`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', MODIFIER], ['name', IFACE_PROP], ['as', AS], ['string', TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors optional fields without a type', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional name`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', MODIFIER], ['name', IFACE_PROP],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors optional fields with custom types', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional groups as rooibos.NodeTestGroupResultData[]`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', MODIFIER], ['groups', IFACE_PROP], ['as', AS],
                ['rooibos', CUSTOM_TYPE], ['NodeTestGroupResultData', CUSTOM_TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors optional keyword case insensitively', async () => {
            await expectTokens([
                `interface IFoo`,
                `    OPTIONAL Name AS String`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['OPTIONAL', MODIFIER], ['Name', IFACE_PROP], ['AS', AS], ['String', TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors a field named `optional` as a regular field', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional as boolean`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', IFACE_PROP], ['as', AS], ['boolean', TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors a field named `optional` with no type as a regular field', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', IFACE_PROP],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors optional functions and subs', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional sub doIt()`,
                `    optional function calc() as float`,
                `    optional sub withReturn() as string`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', MODIFIER], ['sub', 'storage.type.function.brs'], ['doIt', MEMBER_FUNC], ['(', PAREN_BEGIN], [')', PAREN_END],
                ['optional', MODIFIER], ['function', 'storage.type.function.brs'], ['calc', MEMBER_FUNC], ['(', PAREN_BEGIN], [')', PAREN_END], ['as', AS], ['float', TYPE],
                ['optional', MODIFIER], ['sub', 'storage.type.function.brs'], ['withReturn', MEMBER_FUNC], ['(', PAREN_BEGIN], [')', PAREN_END], ['as', AS], ['string', TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors optional functions with params', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional function calc(a as integer) as float`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', MODIFIER], ['function', 'storage.type.function.brs'], ['calc', MEMBER_FUNC], ['(', PAREN_BEGIN], [')', PAREN_END], ['as', AS], ['float', TYPE],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('colors comments inside interfaces', async () => {
            await expectTokens([
                `interface IFoo`,
                `    ' a comment`,
                `    name as string ' trailing`,
                `    optional age as integer ' trailing 2`,
                `end interface`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['\' a comment', COMMENT],
                ['name', IFACE_PROP], ['as', AS], ['string', TYPE], ['\' trailing', COMMENT],
                ['optional', MODIFIER], ['age', IFACE_PROP], ['as', AS], ['integer', TYPE], ['\' trailing 2', COMMENT],
                ['end interface', 'storage.type.interface.brs']
            ]);
        });

        it('returns to normal coloring after the interface ends', async () => {
            await expectTokens([
                `interface IFoo`,
                `    optional name as string`,
                `end interface`,
                `optional = 1`
            ].join('\n'), [
                ['interface', 'storage.type.interface.brs'], ['IFoo', 'entity.name.type.interface.brs'],
                ['optional', MODIFIER], ['name', IFACE_PROP], ['as', AS], ['string', TYPE],
                ['end interface', 'storage.type.interface.brs'],
                ['optional', VAR], ['=', OP], ['1', NUM]
            ]);
        });
    });

    describe('`optional` outside of interfaces', () => {
        it('is a regular identifier', async () => {
            await expectTokens(`optional = 1`, [['optional', VAR], ['=', OP], ['1', NUM]]);
            await expectTokens(`x = optional`, [['x', VAR], ['=', OP], ['optional', VAR]]);
            await expectTokens(`x.optional = 1`, [['x', VAR], ['optional', PROP], ['=', OP], ['1', NUM]]);
        });
    });

    describe('state does not leak between constructs', () => {
        it('colors code after `: end sub` normally', async () => {
            await expectTokens([
                `sub a()`,
                `    x = 1 : end sub`,
                `y = 2`
            ].join('\n'), [
                ['sub', DECL], ['a', FUNC],
                ['x', VAR], ['=', OP], ['1', NUM], ['end sub', DECL],
                ['y', VAR], ['=', OP], ['2', NUM]
            ]);
        });
    });
});
