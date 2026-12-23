import { Cache } from 'brighterscript/dist/Cache';
import { createRegistry, parseGrammarTestCase, runGrammarTestCase } from 'vscode-tmgrammar-test/dist/src/unit/index.js';
import { getErrorResultText } from './grammerTestHelpers.spec';
import { standardizePath as s, Lexer, TokenKind, AllowedLocalIdentifiers, DisallowedLocalIdentifiersText } from 'brighterscript';
import { expect } from 'chai';
import * as fsExtra from 'fs-extra';

const brightscriptTmlanguagePath = s`${__dirname}/../../syntaxes/brightscript.tmLanguage.json`;

describe('brightscript.tmlanguage.json', () => {
    it('colors numerics correctly', async () => {
        await testGrammar(`
            var = 1
           '      ^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 1.1
           '        ^ constant.numeric.brs
           '      ^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = .1
           '       ^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 0x2
           '      ^^^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 1.8e+308
           '      ^^^^^^^^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 0x2
           '      ^^^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 0%
           '       ^ source.brs
           '      ^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 0!
           '       ^ source.brs
           '      ^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 0#
           '       ^ source.brs
           '      ^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
            var = 0&
           '       ^ source.brs
           '      ^ constant.numeric.brs
           '^^^ entity.name.variable.local.brs
       `);
    });

    it('colors m, m.top, m.global, and super correctly', async () => {
        await testGrammar(`
            super.doSomething()
           '^^^^^ keyword.other.this.brs
       `);

        await testGrammar(`
            this = m
           '       ^ keyword.other.this.brs
           '^^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
             m.global = true
            '  ^^^^^^ keyword.other.this.brs
            '^ keyword.other.this.brs
        `);

        await testGrammar(`
            m.top.visible = true
           '  ^^^ keyword.other.this.brs
           '^ keyword.other.this.brs
       `);
    });

    it('does not color `top` as a variable name', async () => {
        await testGrammar(`
            top = true
           '^^^ entity.name.variable.local.brs
        `);
    });

    it('does not color `top` when part of another variable name', async () => {
        await testGrammar(`
             m.top1 = true
            '  ^^^^ variable.other.object.property.brs
            '^ keyword.other.this.brs
        `);

        await testGrammar(`
            m.1top = true
           '  ^^^^ variable.other.object.property.brs
           '^ keyword.other.this.brs
       `);
    });

    it('colors alias statement properly', async () => {
        await testGrammar(`
             alias alpha = beta
                          '^^^^ entity.name.variable.local.brs
                        '^ keyword.operator.assignment.brs
                  '^^^^^ entity.name.variable.brs
            '^^^^^ keyword.declaration.alias.brs
        `);

        await testGrammar(`
            alias alpha=beta
                       '^^^^ entity.name.variable.local.brs
                      '^ keyword.operator.assignment.brs
                 '^^^^^ entity.name.variable.brs
           '^^^^^ keyword.declaration.alias.brs
        `);

        await testGrammar(`
           alias alpha = beta.charlie.delta
                        '^^^^ entity.name.variable.local.brs
                      '^ keyword.operator.assignment.brs
                '^^^^^ entity.name.variable.brs
          '^^^^^ keyword.declaration.alias.brs
        `);
    });

    it('colors normal conditional compile statements properly', async () => {
        await testGrammar(`
             #if true
            '^^^ keyword.preprocessor.if.brs
             #elseif false
            '^^^^^^^ keyword.preprocessor.elseif.brs
             #else
            '^^^^^ keyword.preprocessor.else.brs
             #endif
            '^^^^^^ keyword.preprocessor.endif.brs
        `);
    });

    it('colors composite keyword conditional compile statements properly', async () => {
        await testGrammar(`
             #const IS_DEV_MODE=true
            '^^^^^^ keyword.preprocessor.const.brs
             #error Something bad happened
            '^^^^^^ keyword.preprocessor.error.brs
             #if true
            '^^^ keyword.preprocessor.if.brs
             #else if false
            '^^^^^^^^ keyword.preprocessor.elseif.brs
             #else
            '^^^^^ keyword.preprocessor.else.brs
             #end if
            '^^^^^^^ keyword.preprocessor.endif.brs
        `);
    });

    it('colors leading whitespace conditional compile statements properly', async () => {
        //carrots should be shorter by 1 because \t turns into 1 char
        await testGrammar(`
             #\t const IS_DEV_MODE=true
            '^^^^^^^^ keyword.preprocessor.const.brs
             #\t error Something bad happened
            '^^^^^^^^ keyword.preprocessor.error.brs
             #\t if true
            '^^^^^ keyword.preprocessor.if.brs
             #\t else if false
            '^^^^^^^ keyword.preprocessor.elseif.brs
             #\t else
            '^^^^^^^ keyword.preprocessor.else.brs
             #\t end if
            '^^^^^^^^^ keyword.preprocessor.endif.brs
        `);
    });

    it('colors `continue for`', async () => {
        await testGrammar(`
            for i = 0 to 10
                continue for
                        '^^^ keyword.control.loop.brs
               '^^^^^^^^ keyword.control.loop.brs
            end for
        `);
    });

    it('colors `continue while`', async () => {
        await testGrammar(`
            while true
                continue while
                        '^^^^^ keyword.control.loop.brs
               '^^^^^^^^ keyword.control.loop.brs
            end for
        `);
    });

    it('colors strings correctly', async () => {
        await testGrammar(`
            print "hello world", true
                                '^^^^ constant.language.boolean.true.brs
                 '^^^^^^^^^^^^^ string.quoted.double.brs
           '^^^^^ keyword.control.brs
        `);
    });

    it('colors strings with escape-looking slash correctly', async () => {
        //FYI, the escaped backslash char makes the positions weird in this test.
        await testGrammar(`
            print "hello world\\", true
                                 '^^^^ constant.language.boolean.true.brs
                 '^^^^^^^^^^^^^^ string.quoted.double.brs
           '^^^^^ keyword.control.brs
        `);
    });

    it('uses proper color for variable named `component`', async () => {
        await testGrammar(`
            sub main()
                 for each component in []
                                   '^^ keyword.control.brs
                         '^^^^^^^^^ entity.name.variable.local.brs
                    '^^^^ keyword.control.brs
                '^^^ keyword.control.brs
                end for
            end sub
        `);
    });

    it('allows 0+ space after import keyword', async () => {
        await testGrammar(`
             import"something.brs"
            '      ^^^^^^^^^^^^^^^ string.quoted.double.brs
            '^^^^^^ keyword.control.import.brs
             import "something.brs"
            '       ^^^^^^^^^^^^^^^ string.quoted.double.brs
            '^^^^^^ keyword.control.import.brs
             import    "something.brs"
            '          ^^^^^^^^^^^^^^^ string.quoted.double.brs
            '^^^^^^ keyword.control.import.brs
        `);
    });

    it('matches functions and properties in a chain', async () => {
        await testGrammar(`
             m.a().beta().c.delta = true
            '               ^^^^^ variable.other.object.property.brs
            '             ^ variable.other.object.property.brs
            '      ^^^^ entity.name.function.brs
            '  ^ entity.name.function.brs
            '^ keyword.other.this.brs
        `);
    });

    it('colors the const keyword', async () => {
        await testGrammar(`
             const API_KEY = true
            '                ^^^^ constant.language.boolean.true.brs
            '              ^ keyword.operator.brs
            '      ^^^^^^^ entity.name.variable.local.brs
            '^^^^^ storage.type.brs
            namespace Name.Space
                 const API_URL = "u/r/l"
                '                ^^^^^^^ string.quoted.double.brs
                '              ^ keyword.operator.brs
                '      ^^^^^^^ entity.name.variable.local.brs
                '^^^^^ storage.type.brs
            end namespace
        `);
    });

    it('bool assignment', async () => {
        await testGrammar(`
             thing = true
            '        ^^^^ constant.language.boolean.true.brs
            '      ^ keyword.operator.brs
            '^^^^^ entity.name.variable.local.brs
        `);
    });

    it('component statements', async () => {
        await testGrammar(`
             component MyButton
            '          ^^^^^^^^ entity.name.type.component.brs
            '^^^^^^^^^ storage.type.component.brs
             end component
            '^^^^^^^^^^^^^ storage.type.component.brs

             component MyButton extends Button
            '                           ^^^^^^ entity.name.type.component.brs
            '                   ^^^^^^^ storage.modifier.extends.brs
            '          ^^^^^^^^ entity.name.type.component.brs
            '^^^^^^^^^ storage.type.component.brs
             end component

             component "MyButton" extends "Button"
            '                             ^^^^^^^^ string.quoted.double.brs
            '                     ^^^^^^^ storage.modifier.extends.brs
            '          ^^^^^^^^^^ string.quoted.double.brs
            '^^^^^^^^^ storage.type.component.brs
             end component
        `);
    });

    it('highlights regex literals', async () => {
        await testGrammar(`
             /test(?>something)(?|asdf)/gmixsuXUAJ
            '                           ^^^^^^^^^^ string.regexp.brs keyword.other.brs
            '                          ^ string.regexp.brs punctuation.definition.string.end.brs
            '                         ^ meta.group.assertion.regexp
            '                     ^^^^ meta.group.assertion.regexp
            '                   ^^ meta.assertion.look-behind.regexp
            '                  ^ meta.group.assertion.regexp
            '                 ^ meta.group.regexp
            '        ^^^^^^^^^ string.regexp.brs meta.group.regexp
            '      ^^ punctuation.definition.group.no-capture.regexp
            '     ^ meta.group.regexp
            '^^^^^ string.regexp.brs
        `);
    });

    it('does not color division as a regex literal', async () => {
        //the full expression from https://github.com/rokucommunity/vscode-brightscript-language/issues/470
        await testGrammar(`
             width = ((1920 - (offset * 2)) / columns) - spacing + (spacing / (columns - 1))
            '                               ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ source.brs - string.regexp.brs
            '                                                               ^ keyword.operator.brs
            '                                 ^^^^^^^ entity.name.variable.local.brs
            '                               ^ keyword.operator.brs
             height = width / (16 / 9)
            '                     ^ keyword.operator.brs
            '               ^ keyword.operator.brs
            '         ^^^^^ entity.name.variable.local.brs
            '^^^^^^ entity.name.variable.local.brs
        `);

        for (const operand of ['a', 'a!', 'a#', 'a%', 'a&', 'a$', '1', '1.', 'a[0]', 'a()', 'a.b', 'a.print', 'm.return', 'a.if', 'order', 'my_if']) {
            const spaces = ' '.repeat(`x = ${operand}`.length);
            await testGrammar(`
             x = ${operand} / (b / (c))
            '${spaces} ^^^^^^^^^^^^ source.brs - string.regexp.brs
             x = ${operand}/(b/(c))
            '${spaces}^^^^^^^^ source.brs - string.regexp.brs
            `);
        }
    });

    it('colors regex literals everywhere an expression can start', async () => {
        const prefixes = [
            'x =', 'x +=', 'x = [', 'x = [a,', 'x = { a:', 'x = y ?', 'x = y ? z :', 'x = y ??', 'x = y :', 'doSomething(', 'doSomething(a,', '?',
            'print', 'PRINT', 'print a;', 'return', 'Return', 'if', 'If', 'if(', 'else if', 'elseif', 'while', 'while (', 'if a then', 'if a then b() else',
            'if a and', 'if a or', 'if not', 'if a = b AND NOT'
        ];
        for (const prefix of prefixes) {
            const spaces = ' '.repeat(prefix.length);
            await testGrammar(`
             ${prefix} /a(b)+/gi
            '${spaces}        ^^ string.regexp.brs keyword.other.brs
            '${spaces}       ^ string.regexp.brs punctuation.definition.string.end.brs
            '${spaces}   ^^^ string.regexp.brs meta.group.regexp
            '${spaces}  ^ string.regexp.brs
            '${spaces} ^ string.regexp.brs punctuation.definition.string.begin.brs
            `);
            //the same thing, but at the very start of the line
            await testGrammar(`\n${prefix} /a(b)+/gi\n'${spaces}^^^^^^^^^^ string.regexp.brs\n`);
        }

        await testGrammar(`
             x = \`\${/a+/g}\`
            '           ^ string.regexp.brs keyword.other.brs
            '       ^^^^ string.regexp.brs
        `);
    });

    /**
     * @param test comment 123
     */

    it('handles comments following interface fields', async () => {
        await testGrammar(`
            interface Person
                name as string 'this is a comment
               '               ^^^^^^^^^^^^^^^^^^ punctuation.definition.comment.brs
               '        ^^^^^^ storage.type.brs
               '     ^^ keyword.control.as.brs
               '^^ variable.object.property.brs

               name as string
              '        ^^^^^^ storage.type.brs
              '     ^^ keyword.control.as.brs
              '^^ variable.object.property.brs
        `);
    });

    it('handles interface function with return type', async () => {
        await testGrammar(`
            interface Person
                sub test() as string 'this is a comment
               '                      ^^^^^^^^^^^^^^^^^ punctuation.definition.comment.brs
               '              ^^^^^^ storage.type.brs
               '           ^^ keyword.control.as.brs
               '         ^ punctuation.definition.parameters.end.brs
               '        ^ punctuation.definition.parameters.begin.brs
               '    ^^^^ entity.name.function.member.brs
               '^^^ storage.type.function.brs
        `);
    });

    describe('bsdoc', () => {
        //the grammar tester doesn't like testing standalone comments, so prefix all of the testable lines of code in this block with a single `t` identifier

        it('colorizes generic tags correctly', async () => {
            await testGrammar(`
                t'@unknownparam just comments
                '               ^^^^^^^^^^^^^ comment.block.documentation.brs
                '  ^^^^^^^^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        /**
         * @param p1 comment one
         * @param {string} p1 comment one
         */
        it('colorizes @param without type', async () => {
            await testGrammar(`
                t'@param p1
                '        ^^ variable.other.bsdoc
                '  ^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @param', async () => {
            await testGrammar(`
                t'@param {boolean} p1
                '                  ^^ variable.other.bsdoc
                '                ^ punctuation.definition.bracket.curly.end.bsdoc
                '         ^^^^^^^ entity.name.type.instance.bsdoc
                '        ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @param without name', async () => {
            await testGrammar(`
                t'@param {boolean}
                '                ^ punctuation.definition.bracket.curly.end.bsdoc
                '         ^^^^^^^ entity.name.type.instance.bsdoc
                '        ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @param with comment', async () => {
            await testGrammar(`
                t'@param {boolean} p1 this is a comment
                '                     ^^^^^^^^^^^^^^^^^ comment.block.documentation.brs
                '                  ^^ variable.other.bsdoc
                '                ^ punctuation.definition.bracket.curly.end.bsdoc
                '         ^^^^^^^ entity.name.type.instance.bsdoc
                '        ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @type without type', async () => {
            await testGrammar(`
                t'@type p1
                '       ^^ variable.other.bsdoc
                '  ^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @param', async () => {
            await testGrammar(`
                t'@type {boolean} p1
                '                 ^^ variable.other.bsdoc
                '               ^ punctuation.definition.bracket.curly.end.bsdoc
                '        ^^^^^^^ entity.name.type.instance.bsdoc
                '       ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('interface as param name does not break later tokens', async () => {
            await testGrammar(`
                function test(interface as string)
                '                          ^^^^^^ storage.type.brs
                '                       ^^ keyword.control.as.brs
                '             ^^^^^^^^^ variable.parameter.brs
                '        ^^^^ entity.name.function.brs
                '^^^^^^^ keyword.declaration.function.brs
                end function
               '^^^^^^^^^^^^ keyword.declaration.function.brs
            `);
        });

        it('does not match array literal comma as param separator', async () => {
            await testGrammar(`
                function test(items = [1, 2])
                '                         ^ constant.numeric.brs
                '             ^^^^^ entity.name.variable.local.brs
                '        ^^^^ entity.name.function.brs
            `);
        });

        it('does not match expression comma as param separator', async () => {
            await testGrammar(`
                function test(value = (calc(), 5))
                '                              ^ constant.numeric.brs
                '             ^^^^^ entity.name.variable.local.brs
            `);
        });

        it('handles param with newline before as keyword', async () => {
            await testGrammar(`
                function test(param as string)
                '                      ^^^^^^ storage.type.brs
                '                   ^^ keyword.control.as.brs
            `);
        });

        it('distinguishes param type from type cast in default value', async () => {
            await testGrammar(`
                function test(a as integer, b = val as string)
                '                                      ^^^^^^ storage.type.brs
                '                                   ^^ keyword.control.brs
                '                           ^ entity.name.variable.local.brs
            `);
        });

        it('handles multiple spaces between param and as', async () => {
            await testGrammar(`
                function test(param     as string)
                '                          ^^^^^^ storage.type.brs
                '                       ^^ keyword.control.as.brs
                '             ^^^^^ variable.parameter.brs
            `);
        });

        it('handles function call with comma in default param value', async () => {
            await testGrammar(`
                function test(val = call(a, b))
                '                           ^ entity.name.variable.local.brs
                '             ^^^ entity.name.variable.local.brs
            `);
        });

        it('handles nested function declaration as default value', async () => {
            await testGrammar(`
                function outer(cb = function(x as integer)
                '                                 ^^^^^^^ storage.type.brs
                '                              ^^ keyword.control.as.brs
                '                            ^ variable.parameter.brs
            `);
        });

        it('does not match interface field as param', async () => {
            await testGrammar(`
                interface Test
                    field as string
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '   ^^^^^ variable.object.property.brs
            `);
        });

        it('handles param starting with number (invalid identifier)', async () => {
            await testGrammar(`
                function test(123param as string)
                '             ^^^ variable.parameter.brs
            `);
        });

        it('colorizes @param without name', async () => {
            await testGrammar(`
                t'@type {boolean}
                '               ^ punctuation.definition.bracket.curly.end.bsdoc
                '        ^^^^^^^ entity.name.type.instance.bsdoc
                '       ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @param with comment', async () => {
            await testGrammar(`
                t'@type {boolean} p1 this is a comment
                '                    ^^^^^^^^^^^^^^^^^ comment.block.documentation.brs
                '                 ^^ variable.other.bsdoc
                '               ^ punctuation.definition.bracket.curly.end.bsdoc
                '        ^^^^^^^ entity.name.type.instance.bsdoc
                '       ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @return', async () => {
            await testGrammar(`
                t'@return
                '  ^^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @returns', async () => {
            await testGrammar(`
                t'@returns
                '  ^^^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @return with type', async () => {
            await testGrammar(`
                t'@return {boolean}
                '                 ^ punctuation.definition.bracket.curly.end.bsdoc
                '          ^^^^^^^ entity.name.type.instance.bsdoc
                '         ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @return with comment', async () => {
            await testGrammar(`
                t'@return this is a comment
                '         ^^^^^^^^^^^^^^^^^ comment.block.documentation.brs
                '  ^^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });

        it('colorizes @return with type and comment', async () => {
            await testGrammar(`
                t'@return {boolean} this is a comment
                '                   ^^^^^^^^^^^^^^^^^ comment.block.documentation.brs
                '                 ^ punctuation.definition.bracket.curly.end.bsdoc
                '          ^^^^^^^ entity.name.type.instance.bsdoc
                '         ^ punctuation.definition.bracket.curly.begin.bsdoc
                '  ^^^^^^ storage.type.class.bsdoc
                ' ^ storage.type.class.bsdoc
                '^ comment.line.apostrophe.brs
            `);
        });
    });

    it.skip('handles `as Function` parameters properly', async () => {
        await testGrammar(`
             function getStyle(builderFunc as Function, processorFunc as Function) as object
            '                                                                    ^ punctuation.definition.parameters.end.brs
            '                                                            ^^^^^^^^ entity.name.type.brs
            '                                           ^^^^^^^^^^^^^ variable.parameter.brs
            '                                 ^^^^^^^^  entity.name.type.brs
            '                              ^^ keyword.control.as.brs
            '                  ^^^^^^^^^^^ variable.parameter.brs
            '                 ^ punctuation.definition.parameters.begin.brs
            '         ^^^^^^^ entity.name.function.brs
            '^^^^^^^^ storage.type.function.brs

             end function
            '^^^^^^^^^^^^ storage.type.function.brs
        `);
    });

    it.skip('handles `anonymous functions` parameters properly', async () => {
        await testGrammar(`
            sub main()
                 callback = function(builderFunc as Function)
                '                                   ^^^^^^^^ entity.name.type.brs
                '                                ^^ keyword.control.as.brs
                '                    ^^^^^^^^^^^ variable.parameter.brs
                '           ^^^^^^^^ storage.type.function.brs
                '^^^^^^^^ entity.name.variable.local.brs

                 end function
                '^^^^^^^^^^^^ storage.type.function.brs
            end sub
        `);
    });

    it.skip('handles various function declarations', async () => {
        await testGrammar(`
             sub write()
            '          ^ punctuation.definition.parameters.end.brs
            '         ^ punctuation.definition.parameters.begin.brs
            '    ^^^^^ entity.name.function.brs
            '^^^ storage.type.function.brs

             end sub
            '^^^^^^^ storage.type.function.brs
        `);
    });

    it(`handles named enum declaration`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles enum field without value assignment`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             value
            '^^^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles enum field with string type`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             value = "hello world"
            '        ^^^^^^^^^^^^^ string.quoted.double.brs
            '      ^ keyword.operator.assignment.brs
            '^^^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles enum field with numeric type`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             value = 84
            '        ^^ constant.numeric.brs
            '      ^ keyword.operator.assignment.brs
            '^^^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles enum field with bool type`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             value = true
            '        ^^^^ constant.language.boolean.true.brs
            '      ^ keyword.operator.assignment.brs
            '^^^^^ variable.object.enummember.brs

             value2 = false
            '         ^^^^^ constant.language.boolean.false.brs
            '       ^ keyword.operator.assignment.brs
            '^^^^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles enum field with comments after value assignment`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             value = true ' This is a comment
            '             ^^^^^^^^^^^^^^^^^^^ punctuation.definition.comment.brs
            '        ^^^^ constant.language.boolean.true.brs
            '      ^ keyword.operator.assignment.brs
            '^^^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles enum field with comments after no-value assignment`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             value ' This is a comment
            '      ^^^^^^^^^^^^^^^^^^^ punctuation.definition.comment.brs
            '^^^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles annotations in enums`, async () => {
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             @primary() one = 1
            '                 ^ constant.numeric.brs
            '               ^ keyword.operator.assignment.brs
            '           ^^^ variable.object.enummember.brs
            '        ^^ meta.enum.declaration.brs
            ' ^^^^^^^ meta.function-call.brs
            '^ punctuation.decorator.brs

             @secondary()
            '          ^^ meta.enum.declaration.brs
            ' ^^^^^^^^^ meta.function-call.brs
            '^ punctuation.decorator.brs

             @tertiary() ' This is a comment
            '            ^^^^^^^^^^^^^^^^^^^ punctuation.definition.comment.brs
            '         ^^ meta.enum.declaration.brs
            ' ^^^^^^^^ meta.function-call.brs
            '^ punctuation.decorator.brs

             two = 2
            '      ^ constant.numeric.brs
            '    ^ keyword.operator.assignment.brs
            '^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it(`handles standalone comment inside enum block`, async () => {
        // (an apostrophe comment line can't be used here because the test harness treats it as an assertion line, so use `rem`)
        await testGrammar(`
             enum DeviceContext
            '     ^^^^^^^^^^^^^ entity.name.type.enum.brs
            '^^^^ storage.type.enum.brs

             rem This is a standalone comment
            '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ comment.line.rem.brs

             value = 1
            '        ^ constant.numeric.brs
            '      ^ keyword.operator.assignment.brs
            '^^^^^ variable.object.enummember.brs

             end enum
            '^^^^^^^^ storage.type.enum.brs
        `);
    });

    it('handles `end sub` and `end function` preceded by a colon', async () => {
        await testGrammar(`
             if true then doSomething() : end sub
            '                            ^^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             if true then doSomething() : end function
            '                            ^^^^^^^^^^^^ keyword.declaration.function.brs
        `);

        //no whitespace between the colon and `end`
        await testGrammar(`
             x = 1:end sub
            '      ^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             x = 1:end function
            '      ^^^^^^^^^^^^ keyword.declaration.function.brs
        `);
    });

    it('handles named function declarations', async () => {
        await testGrammar(`
             sub write()
            '    ^^^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             sub write ()
            '    ^^^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             sub write() as string
            '               ^^^^^^ storage.type.brs
            '            ^^ keyword.control.brs
            '    ^^^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             sub write(param as function) as string
            '                                ^^^^^^ storage.type.brs
            '                             ^^ keyword.control.brs
            '                   ^^^^^^^^ storage.type.brs
            '                ^^ keyword.control.as.brs
            '          ^^^^^ variable.parameter.brs
            '    ^^^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);
    });

    it('handles function & variable declarations using reserved function names', async () => {
        await testGrammar(`
             thing = rnd
            '        ^^^ entity.name.variable.local.brs
            '      ^ keyword.operator.brs
            '^^^^^ entity.name.variable.local.brs
        `);

        await testGrammar(`
             thing = rnd()
            '        ^^^ entity.name.function.brs
            '      ^ keyword.operator.brs
            '^^^^^ entity.name.variable.local.brs
        `);

        await testGrammar(`
             thing = rnd
            '        ^^^ entity.name.variable.local.brs
            '      ^ keyword.operator.brs
            '^^^^^ entity.name.variable.local.brs

             rnd = rnd
            '      ^^^ entity.name.variable.local.brs
            '    ^ keyword.operator.brs
            '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
             thing = rnd()
            '        ^^^ entity.name.function.brs
            '      ^ keyword.operator.brs
            '^^^^^ entity.name.variable.local.brs

             rnd = rnd
            '      ^^^ entity.name.variable.local.brs
            '    ^ keyword.operator.brs
            '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
             rnd = rnd()
            '      ^^^ entity.name.function.brs
            '    ^ keyword.operator.brs
            '^^^ entity.name.variable.local.brs

             rnd = rnd
            '      ^^^ entity.name.variable.local.brs
            '    ^ keyword.operator.brs
            '^^^ entity.name.variable.local.brs
       `);

        await testGrammar(`
             sub rnd()
            '    ^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             function rnd() as dynamic
            '                  ^^^^^^^ storage.type.brs
            '               ^^ keyword.control.brs
            '         ^^^ entity.name.function.brs
            '^^^^^^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

                 return invalid
                '       ^^^^^^^ constant.language.null.brs
                '^^^^^^ keyword.control.flow.return.brs

             end function
            '^^^^^^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             sub nameless(rnd as dynamic)
            '                    ^^^^^^^ storage.type.brs
            '                 ^^ keyword.control.as.brs
            '             ^^^ variable.parameter.brs
            '    ^^^^^^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             sub nameless(rnd = rnd as dynamic)
            '                          ^^^^^^^ storage.type.brs
            '                       ^^ keyword.control.brs
            '                   ^^^ entity.name.variable.local.brs
            '                 ^ keyword.operator.brs
            '             ^^^ entity.name.variable.local.brs
            '    ^^^^^^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             sub nameless(rnd = rnd() as dynamic)
            '                            ^^^^^^^ storage.type.brs
            '                         ^^ keyword.control.brs
            '                   ^^^ entity.name.function.brs
            '                 ^ keyword.operator.brs
            '             ^^^ entity.name.variable.local.brs
            '    ^^^^^^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             sub rnd(rnd = rnd as dynamic)
            '                     ^^^^^^^ storage.type.brs
            '                  ^^ keyword.control.brs
            '              ^^^ entity.name.variable.local.brs
            '            ^ keyword.operator.brs
            '        ^^^ entity.name.variable.local.brs
            '    ^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             sub rnd(randomVal as Dynamic, rnd as dynamic)
            '                                     ^^^^^^^ storage.type.brs
            '                                  ^^ keyword.control.as.brs
            '                              ^^^ variable.parameter.brs
            '                     ^^^^^^^ storage.type.brs
            '                  ^^ keyword.control.brs
            '        ^^^^^^^^^ entity.name.variable.local.brs
            '    ^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             sub rnd(randomVal as Dynamic, rnd() as function)
            '                                       ^^^^^^^^ storage.type.brs
            '                                    ^^ keyword.control.brs
            '                              ^^^ entity.name.function.brs
            '                     ^^^^^^^ storage.type.brs
            '                  ^^ keyword.control.brs
            '        ^^^^^^^^^ entity.name.variable.local.brs
            '    ^^^ entity.name.function.brs
            '^^^ keyword.declaration.function.brs

                 thing = rnd
                '        ^^^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs

                 rnd = rnd
                '      ^^^ entity.name.variable.local.brs
                '    ^ keyword.operator.brs
                '^^^ entity.name.variable.local.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
       `);

        await testGrammar(`
             val = {
            '    ^ keyword.operator.brs
            '^^^ entity.name.variable.local.brs

                 rnd: sub()
                '     ^^^ keyword.declaration.function.brs
                '^^^ entity.name.variable.local.brs

                 end sub
                '^^^^^^^ keyword.declaration.function.brs
            }
        `);

        await testGrammar(`
             val = {
            '    ^ keyword.operator.brs
            '^^^ entity.name.variable.local.brs

                 rnd: function() as dynamic
                '                   ^^^^^^^ storage.type.brs
                '                ^^ keyword.control.brs
                '     ^^^^^^^^ keyword.declaration.function.brs
                '^^^ entity.name.variable.local.brs

                 return invalid
                '       ^^^^^^^ constant.language.null.brs
                '^^^^^^ keyword.control.flow.return.brs

                 end function
                '^^^^^^^^^^^^ keyword.declaration.function.brs
            }
        `);

        await testGrammar(`
             val = {
            '    ^ keyword.operator.brs
            '^^^ entity.name.variable.local.brs

                 rnd: {
                '^^^ entity.name.variable.local.brs

                     rnd: sub()
                    '     ^^^ keyword.declaration.function.brs
                    '^^^ entity.name.variable.local.brs

                     end sub
                    '^^^^^^^ keyword.declaration.function.brs
                 }

                 end sub
                '^^^^^^^ keyword.declaration.function.brs
            }
        `);
    });

    it('handles named public/protected/private function declarations', async () => {
        await testGrammar(`
             public sub write()
            '           ^^^^^ entity.name.function.brs
            '       ^^^ keyword.declaration.function.brs
            '^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             protected sub write()
            '              ^^^^^ entity.name.function.brs
            '          ^^^ keyword.declaration.function.brs
            '^^^^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             private sub write()
            '            ^^^^^ entity.name.function.brs
            '        ^^^ keyword.declaration.function.brs
            '^^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             public sub write() as string
            '                      ^^^^^^ storage.type.brs
            '                   ^^ keyword.control.brs
            '           ^^^^^ entity.name.function.brs
            '       ^^^ keyword.declaration.function.brs
            '^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             public sub write(param as function) as string
            '                                       ^^^^^^ storage.type.brs
            '                                    ^^ keyword.control.brs
            '                          ^^^^^^^^ storage.type.brs
            '                       ^^ keyword.control.as.brs
            '                 ^^^^^ variable.parameter.brs
            '           ^^^^^ entity.name.function.brs
            '       ^^^ keyword.declaration.function.brs
            '^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);
    });

    it('handles named public/protected/private with override function declarations', async () => {
        await testGrammar(`
             public override sub write()
            '                    ^^^^^ entity.name.function.brs
            '                ^^^ keyword.declaration.function.brs
            '       ^^^^^^^^ storage.modifier.brs
            '^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             protected override sub write()
            '                       ^^^^^ entity.name.function.brs
            '                   ^^^ keyword.declaration.function.brs
            '          ^^^^^^^^ storage.modifier.brs
            '^^^^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             private override sub write()
            '                     ^^^^^ entity.name.function.brs
            '                 ^^^ keyword.declaration.function.brs
            '        ^^^^^^^^ storage.modifier.brs
            '^^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             public override sub write() as string
            '                               ^^^^^^ storage.type.brs
            '                            ^^ keyword.control.brs
            '                    ^^^^^ entity.name.function.brs
            '                ^^^ keyword.declaration.function.brs
            '       ^^^^^^^^ storage.modifier.brs
            '^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             public override sub write(param as function) as string
            '                                                ^^^^^^ storage.type.brs
            '                                             ^^ keyword.control.brs
            '                                   ^^^^^^^^ storage.type.brs
            '                                ^^ keyword.control.as.brs
            '                          ^^^^^ variable.parameter.brs
            '                    ^^^^^ entity.name.function.brs
            '                ^^^ keyword.declaration.function.brs
            '       ^^^^^^^^ storage.modifier.brs
            '^^^^^^ storage.modifier.brs

             end sub
            '^^^^^^^ keyword.declaration.function.brs
        `);
    });

    it('handles anon function declarations', async () => {
        await testGrammar(`
             var = function ()
            '      ^^^^^^^^ keyword.declaration.function.brs
            '^^^ entity.name.variable.local.brs

             end function
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             var = function()
            '      ^^^^^^^^ keyword.declaration.function.brs
            '^^^ entity.name.variable.local.brs

             end function
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             var = function() as string
            '                    ^^^^^^ storage.type.brs
            '                 ^^ keyword.control.brs
            '      ^^^^^^^^ keyword.declaration.function.brs
            '^^^ entity.name.variable.local.brs

             end function
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             var = function(param as function) as string
            '                                     ^^^^^^ storage.type.brs
            '                                  ^^ keyword.control.brs
            '                        ^^^^^^^^ storage.type.brs
            '                     ^^ keyword.control.as.brs
            '               ^^^^^ variable.parameter.brs
            '      ^^^^^^^^ keyword.declaration.function.brs
            '^^^ entity.name.variable.local.brs

             end function
            '^^^^^^^ keyword.declaration.function.brs
        `);

        await testGrammar(`
             var = {
                name: function() as string
              '                     ^^^^^^ storage.type.brs
              '                  ^^ keyword.control.brs
              '       ^^^^^^^^ keyword.declaration.function.brs

               end function
              '^^^^^^^ keyword.declaration.function.brs
             }
        `);

        await testGrammar(`
             var = {
                name: function(param as function) as string
              '                                      ^^^^^^ storage.type.brs
              '                                   ^^ keyword.control.brs
              '                         ^^^^^^^^ storage.type.brs
              '                      ^^ keyword.control.as.brs
              '                ^^^^^ variable.parameter.brs
              '       ^^^^^^^^ keyword.declaration.function.brs

               end function
              '^^^^^^^ keyword.declaration.function.brs
             }
        `);
    });

    it('colorizes class_roku_builtin correctly', async () => {
        async function testRokuClass(className: string) {
            return testGrammar(`
                var = createObject("${className}")
               '                    ${'^'.repeat(className.length)} support.class.brs
               '      ^^^^^^^^^^^^ entity.name.function.brs
               '^^^ entity.name.variable.local.brs
            `);
        }

        await testRokuClass('roAppInfo');
        await testRokuClass('roAppManager');
        await testRokuClass('roAppMemoryMonitor');
        await testRokuClass('roAppMemoryMonitorEvent');
        await testRokuClass('roAppendFile');
        await testRokuClass('roArray');
        await testRokuClass('roAssetCollection');
        await testRokuClass('roAssetFetcher');
        await testRokuClass('roAssetFetcherEvent');
        await testRokuClass('roAssetFetcherProgressEvent');
        await testRokuClass('roAssetPool');
        await testRokuClass('roAssetPoolFiles');
        await testRokuClass('roAssetRealizer');
        await testRokuClass('roAssetRealizerEvent');
        await testRokuClass('roAssociativeArray');
        await testRokuClass('roAudioConfiguration');
        await testRokuClass('roAudioEvent');
        await testRokuClass('roAudioEventMx');
        await testRokuClass('roAudioGuide');
        await testRokuClass('roAudioMetadata');
        await testRokuClass('roAudioOutput');
        await testRokuClass('roAudioPlayer');
        await testRokuClass('roAudioPlayerEvent');
        await testRokuClass('roAudioPlayerMx');
        await testRokuClass('roAudioResource');
        await testRokuClass('roBitmap');
        await testRokuClass('roBlockCipher');
        await testRokuClass('roBoolean');
        await testRokuClass('roBrSub');
        await testRokuClass('roBrightPackage');
        await testRokuClass('roBtClient');
        await testRokuClass('roBtClientEvent');
        await testRokuClass('roBtClientManager');
        await testRokuClass('roBtClientManagerEvent');
        await testRokuClass('roBtManager');
        await testRokuClass('roByteArray');
        await testRokuClass('roCECStatus');
        await testRokuClass('roCECStatusEvent');
        await testRokuClass('roCanvasWidget');
        await testRokuClass('roCaptionRenderer');
        await testRokuClass('roCaptionRendererEvent');
        await testRokuClass('roCecInterface');
        await testRokuClass('roCecRxFrameEvent');
        await testRokuClass('roCecTxCompleteEvent');
        await testRokuClass('roChannelManager');
        await testRokuClass('roChannelStore');
        await testRokuClass('roChannelStoreEvent');
        await testRokuClass('roCharDisplay');
        await testRokuClass('roClockWidget');
        await testRokuClass('roCodeRegistrationScreen');
        await testRokuClass('roCodeRegistrationScreenEvent');
        await testRokuClass('roCompositor');
        await testRokuClass('roConfigurationElements');
        await testRokuClass('roControlDown');
        await testRokuClass('roControlPort');
        await testRokuClass('roControlUp');
        await testRokuClass('roCreateFile');
        await testRokuClass('roDataGramSocket');
        await testRokuClass('roDatagramEvent');
        await testRokuClass('roDatagramReceiver');
        await testRokuClass('roDatagramSender');
        await testRokuClass('roDatagramSocket');
        await testRokuClass('roDateTime');
        await testRokuClass('roDeviceCrypto');
        await testRokuClass('roDeviceCustomization');
        await testRokuClass('roDeviceInfo');
        await testRokuClass('roDeviceInfoEvent');
        await testRokuClass('roDiskErrorEvent');
        await testRokuClass('roDiskMonitor');
        await testRokuClass('roDouble');
        await testRokuClass('roDsa');
        await testRokuClass('roEVPCipher');
        await testRokuClass('roEVPDigest');
        await testRokuClass('roElectron');
        await testRokuClass('roElectronEvent');
        await testRokuClass('roFileSystem');
        await testRokuClass('roFileSystemEvent');
        await testRokuClass('roFloat');
        await testRokuClass('roFont');
        await testRokuClass('roFontMetrics');
        await testRokuClass('roFontRegistry');
        await testRokuClass('roFunction');
        await testRokuClass('roGPIOButton');
        await testRokuClass('roGPIOControlPort');
        await testRokuClass('roGlobal');
        await testRokuClass('roGpioButton');
        await testRokuClass('roGpioControlPort');
        await testRokuClass('roGridScreen');
        await testRokuClass('roGridScreenEvent');
        await testRokuClass('roHMAC');
        await testRokuClass('roHashGenerator');
        await testRokuClass('roHdmiHotPlugEvent');
        await testRokuClass('roHdmiInputChanged');
        await testRokuClass('roHdmiOutputChanged');
        await testRokuClass('roHdmiStatus');
        await testRokuClass('roHdmiStatusEvent');
        await testRokuClass('roHtmlWidget');
        await testRokuClass('roHtmlWidgetEvent');
        await testRokuClass('roHttpAgent');
        await testRokuClass('roHttpEvent');
        await testRokuClass('roHttpServer');
        await testRokuClass('roIRDownEvent');
        await testRokuClass('roIRRepeatEvent');
        await testRokuClass('roIRUpEvent');
        await testRokuClass('roIRReceiver');
        await testRokuClass('roIRRemote');
        await testRokuClass('roIRRemotePress');
        await testRokuClass('roIRTransmitCompleteEvent');
        await testRokuClass('roIRTransmitter');
        await testRokuClass('roImageBuffer');
        await testRokuClass('roImageCanvas');
        await testRokuClass('roImageCanvasEvent');
        await testRokuClass('roImageMetaData');
        await testRokuClass('roImageMetadata');
        await testRokuClass('roImagePlayer');
        await testRokuClass('roImageWidget');
        await testRokuClass('roInput');
        await testRokuClass('roInputEvent');
        await testRokuClass('roInt');
        await testRokuClass('roIntrinsicDouble');
        await testRokuClass('roInvalid');
        await testRokuClass('roJRE');
        await testRokuClass('roKeyStore');
        await testRokuClass('roKeyboard');
        await testRokuClass('roKeyboardPress');
        await testRokuClass('roKeyboardScreen');
        await testRokuClass('roKeyboardScreenEvent');
        await testRokuClass('roList');
        await testRokuClass('roListScreen');
        await testRokuClass('roListScreenEvent');
        await testRokuClass('roLocalization');
        await testRokuClass('roLongInteger');
        await testRokuClass('roMediaServer');
        await testRokuClass('roMediaStreamer');
        await testRokuClass('roMediaStreamerEvent');
        await testRokuClass('roMessageDialog');
        await testRokuClass('roMessageDialogEvent');
        await testRokuClass('roMessagePort');
        await testRokuClass('roMicrophone');
        await testRokuClass('roMicrophoneEvent');
        await testRokuClass('roMimeStream');
        await testRokuClass('roMimeStreamEvent');
        await testRokuClass('roNetworkAdvertisement');
        await testRokuClass('roNetworkAttached');
        await testRokuClass('roNetworkConfiguration');
        await testRokuClass('roNetworkDetached');
        await testRokuClass('roNetworkDiscovery');
        await testRokuClass('roNetworkHotplug');
        await testRokuClass('roNetworkStatistics');
        await testRokuClass('roNetworkTimeEvent');
        await testRokuClass('roNodeJs');
        await testRokuClass('roNodeJsEvent');
        await testRokuClass('roOneLineDialog');
        await testRokuClass('roOneLineDialogEvent');
        await testRokuClass('roOpenVpn');
        await testRokuClass('roParagraphScreen');
        await testRokuClass('roParagraphScreenEvent');
        await testRokuClass('roPassKey');
        await testRokuClass('roPath');
        await testRokuClass('roPinEntryDialog');
        await testRokuClass('roPinEntryDialogEvent');
        await testRokuClass('roPosterScreen');
        await testRokuClass('roPosterScreenEvent');
        await testRokuClass('roPowerEvent');
        await testRokuClass('roPowerManager');
        await testRokuClass('roProgramGuide');
        await testRokuClass('roPtp');
        await testRokuClass('roPtpEvent');
        await testRokuClass('roQuadravoxButton');
        await testRokuClass('roQuadravoxSNS5');
        await testRokuClass('roRSA');
        await testRokuClass('roRSSArticle');
        await testRokuClass('roRSSParser');
        await testRokuClass('roReadFile');
        await testRokuClass('roReadWriteFile');
        await testRokuClass('roRectangle');
        await testRokuClass('roRegex');
        await testRokuClass('roRegion');
        await testRokuClass('roRegistry');
        await testRokuClass('roRegistrySection');
        await testRokuClass('roRemoteInfo');
        await testRokuClass('roResourceManager');
        await testRokuClass('roRssArticle');
        await testRokuClass('roRssParser');
        await testRokuClass('roRtspStream');
        await testRokuClass('roRtspStreamEvent');
        await testRokuClass('roSGNode');
        await testRokuClass('roSGNodeEvent');
        await testRokuClass('roSGScreen');
        await testRokuClass('roSGScreenEvent');
        await testRokuClass('roScreen');
        await testRokuClass('roSearchHistory');
        await testRokuClass('roSearchScreen');
        await testRokuClass('roSearchScreenEvent');
        await testRokuClass('roSequenceMatchEvent');
        await testRokuClass('roSequenceMatcher');
        await testRokuClass('roSerialPort');
        await testRokuClass('roSlideShow');
        await testRokuClass('roSlideShowEvent');
        await testRokuClass('roSnmpAgent');
        await testRokuClass('roSnmpEvent');
        await testRokuClass('roSocketAddress');
        await testRokuClass('roSocketEvent');
        await testRokuClass('roSpringboardScreen');
        await testRokuClass('roSpringboardScreenEvent');
        await testRokuClass('roSprite');
        await testRokuClass('roSqliteDatabase');
        await testRokuClass('roSqliteEvent');
        await testRokuClass('roSqliteStatement');
        await testRokuClass('roStorageAttached');
        await testRokuClass('roStorageDetached');
        await testRokuClass('roStorageHotplug');
        await testRokuClass('roStorageInfo');
        await testRokuClass('roStreamByteEvent');
        await testRokuClass('roStreamConnectResultEvent');
        await testRokuClass('roStreamEndEvent');
        await testRokuClass('roStreamLineEvent');
        await testRokuClass('roStreamQueue');
        await testRokuClass('roStreamQueueEvent');
        await testRokuClass('roStreamSocket');
        await testRokuClass('roString');
        await testRokuClass('roSyncManager');
        await testRokuClass('roSyncManagerEvent');
        await testRokuClass('roSyncPool');
        await testRokuClass('roSyncPoolEvent');
        await testRokuClass('roSyncPoolFiles');
        await testRokuClass('roSyncPoolProgressEvent');
        await testRokuClass('roSyncSpec');
        await testRokuClass('roSystemLog');
        await testRokuClass('roSystemLogEvent');
        await testRokuClass('roSystemTime');
        await testRokuClass('roTCPConnectEvent');
        await testRokuClass('roTCPServer');
        await testRokuClass('roTCPStream');
        await testRokuClass('roTextField');
        await testRokuClass('roTextScreen');
        await testRokuClass('roTextScreenEvent');
        await testRokuClass('roTextToSpeech');
        await testRokuClass('roTextToSpeechEvent');
        await testRokuClass('roTextWidget');
        await testRokuClass('roTextWidgetEvent');
        await testRokuClass('roTextureManager');
        await testRokuClass('roTextureRequest');
        await testRokuClass('roTextureRequestEvent');
        await testRokuClass('roTimeSpan');
        await testRokuClass('roTimer');
        await testRokuClass('roTimerEvent');
        await testRokuClass('roTimespan');
        await testRokuClass('roTouchCalibrationEvent');
        await testRokuClass('roTouchEvent');
        await testRokuClass('roTouchScreen');
        await testRokuClass('roTuner');
        await testRokuClass('roTunerEvent');
        await testRokuClass('roUPnPActionResult');
        await testRokuClass('roUPnPController');
        await testRokuClass('roUPnPDevice');
        await testRokuClass('roUPnPSearchEvent');
        await testRokuClass('roUPnPService');
        await testRokuClass('roUPnPServiceEvent');
        await testRokuClass('roUniversalControlEvent');
        await testRokuClass('roUrlEvent');
        await testRokuClass('roUrlTransfer');
        await testRokuClass('roUsbFilesystem');
        await testRokuClass('roUsbHidEmulator');
        await testRokuClass('roUsbHidLedEmulatorEvent');
        await testRokuClass('roUsbPowerControl');
        await testRokuClass('roVideoEvent');
        await testRokuClass('roVideoInput');
        await testRokuClass('roVideoMode');
        await testRokuClass('roVideoPlayer');
        await testRokuClass('roVideoPlayerEvent');
        await testRokuClass('roVideoScreen');
        await testRokuClass('roVideoScreenEvent');
        await testRokuClass('roVirtualMemory');
        await testRokuClass('roWriteFile');
        await testRokuClass('roXMLElement');
        await testRokuClass('roXMLList');

    });

    it('does NOT colorize class_roku_builtin if exact match is not found', async () => {
        async function testRokuClass(className: string) {
            return testGrammar(`
                var = createObject("${className}")
               '                    ${'^'.repeat(className.length)} string.quoted.double.brs
               '      ^^^^^^^^^^^^ entity.name.function.brs
               '^^^ entity.name.variable.local.brs
            `);
        }

        await testRokuClass('  roAppInfo');
        await testRokuClass('&&roAppManager');
        await testRokuClass('//roAppMemoryMonitor');
        await testRokuClass('alpha.roAppMemoryMonitorEvent.data');
        await testRokuClass('asdfroArray');
        await testRokuClass('!!!roAssociativeArray');
        await testRokuClass('890roAudioGuide');
        await testRokuClass('$$ roAudioMetadata');
        await testRokuClass('../roAudioMetadata   ');
        await testRokuClass('(([]))roAudioMetadata.');
        await testRokuClass('true roAudioMetadata\\b');
        await testRokuClass('  roAudioMetadata   ');

    });

    describe('classes', () => {
        it('colors the class declaration and end class', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors a class that extends another class', async () => {
            await testGrammar(`
                 class Person extends Human
                '                     ^^^^^ entity.other.inherited-class.brs
                '             ^^^^^^^ storage.modifier.brs
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors a class that extends a namespaced class', async () => {
            await testGrammar(`
                 class Person extends alpha.beta.Human
                '                                ^^^^^ entity.other.inherited-class.brs
                '                               ^ punctuation.accessor.brs - entity.other.inherited-class.brs
                '                           ^^^^ entity.other.inherited-class.brs
                '                          ^ punctuation.accessor.brs - entity.other.inherited-class.brs
                '                     ^^^^^ entity.other.inherited-class.brs
                '             ^^^^^^^ storage.modifier.brs
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors fields with access modifiers', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     public name as string
                '                   ^^^^^^ storage.type.brs
                '                ^^ keyword.control.as.brs
                '           ^^^^ variable.object.property.brs
                '    ^^^^^^ storage.modifier.brs
                     protected age as integer
                '                     ^^^^^^^ storage.type.brs
                '                  ^^ keyword.control.as.brs
                '              ^^^ variable.object.property.brs
                '    ^^^^^^^^^ storage.modifier.brs
                     private isAlive = true
                '                      ^^^^ constant.language.boolean.true.brs
                '                    ^ keyword.operator.brs
                '            ^^^^^^^ variable.object.property.brs
                '    ^^^^^^^ storage.modifier.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors fields without access modifiers', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     firstName
                '    ^^^^^^^^^ variable.object.property.brs
                     lastName as string
                '                ^^^^^^ storage.type.brs
                '             ^^ keyword.control.as.brs
                '    ^^^^^^^^ variable.object.property.brs
                     age as integer = 1
                '                     ^ constant.numeric.brs
                '                   ^ keyword.operator.brs
                '           ^^^^^^^ storage.type.brs
                '        ^^ keyword.control.as.brs
                '    ^^^ variable.object.property.brs
                     nickname = "bob"
                '               ^^^^^ string.quoted.double.brs
                '             ^ keyword.operator.brs
                '    ^^^^^^^^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors field types', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     a as boolean
                '         ^^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     b as integer
                '         ^^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     c as longinteger
                '         ^^^^^^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     d as float
                '         ^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     e as double
                '         ^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     f as string
                '         ^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     g as object
                '         ^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     h as dynamic
                '         ^^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     i as function
                '         ^^^^^^^^ storage.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     j as roAssociativeArray
                '         ^^^^^^^^^^^^^^^^^^ support.type.brs entity.name.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     k as alpha.beta.Human
                '                    ^^^^^ support.type.brs entity.name.type.brs
                '               ^^^^ support.type.brs entity.name.type.brs
                '         ^^^^^ support.type.brs entity.name.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                     l as Human[]
                '         ^^^^^ support.type.brs entity.name.type.brs
                '      ^^ keyword.control.as.brs
                '    ^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors the optional keyword on fields', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     optional name
                '             ^^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                     optional name as string
                '                     ^^^^^^ storage.type.brs
                '                  ^^ keyword.control.as.brs
                '             ^^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                     public optional name as string
                '                            ^^^^^^ storage.type.brs
                '                         ^^ keyword.control.as.brs
                '                    ^^^^ variable.object.property.brs
                '           ^^^^^^^^ keyword.other.optional.brs
                '    ^^^^^^ storage.modifier.brs
                     private optional name = "bob"
                '                            ^^^^^ string.quoted.double.brs
                '                          ^ keyword.operator.brs
                '                     ^^^^ variable.object.property.brs
                '            ^^^^^^^^ keyword.other.optional.brs
                '    ^^^^^^^ storage.modifier.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors a field named optional', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     optional
                '    ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                     optional as string
                '                ^^^^^^ storage.type.brs
                '             ^^ keyword.control.as.brs
                '    ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                     optional = true
                '               ^^^^ constant.language.boolean.true.brs
                '             ^ keyword.operator.brs
                '    ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                     public optional as string
                '                       ^^^^^^ storage.type.brs
                '                    ^^ keyword.control.as.brs
                '           ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                '    ^^^^^^ storage.modifier.brs
                     optional optional as string
                '                         ^^^^^^ storage.type.brs
                '                      ^^ keyword.control.as.brs
                '             ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                '    ^^^^^^^^ keyword.other.optional.brs - variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors comments after fields', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     name as string ' the name
                '                   ^^^^^^^^^^ comment.line.apostrophe.brs punctuation.definition.comment.brs
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                     age = 1 ' the age
                '            ^^^^^^^^^ comment.line.apostrophe.brs punctuation.definition.comment.brs
                '          ^ constant.numeric.brs
                '        ^ keyword.operator.brs
                '    ^^^ variable.object.property.brs
                     optional nickname ' the nickname
                '                      ^^^^^^^^^^^^^^ comment.line.apostrophe.brs punctuation.definition.comment.brs
                '             ^^^^^^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors field initializers', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     items = [1, "two", true, invalid]
                '                             ^^^^^^^ constant.language.null.brs
                '                       ^^^^ constant.language.boolean.true.brs
                '                ^^^^^ string.quoted.double.brs
                '             ^ constant.numeric.brs
                '          ^ keyword.operator.brs
                '    ^^^^^ variable.object.property.brs
                     lookup = { key: "value", "other": 2 }
                '                                      ^ constant.numeric.brs
                '                             ^^^^^^^ string.quoted.double.brs
                '                    ^^^^^^^ string.quoted.double.brs
                '               ^^^ entity.name.variable.local.brs
                '           ^ keyword.operator.brs
                '    ^^^^^^ variable.object.property.brs
                     score = 1.5 + m.base
                '                    ^^^^ variable.other.object.property.brs
                '                  ^ keyword.other.this.brs
                '                ^ keyword.operator.brs
                '            ^^^ constant.numeric.brs
                '          ^ keyword.operator.brs
                '    ^^^^^ variable.object.property.brs
                     node = createObject("roSGNode", "Node")
                '                                    ^^^^^^ string.quoted.double.brs
                '                                 ^ string.quoted.double.brs
                '                         ^^^^^^^^ string.quoted.double.brs support.class.brs
                '                        ^ string.quoted.double.brs
                '           ^^^^^^^^^^^^ entity.name.function.brs
                '         ^ keyword.operator.brs
                '    ^^^^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors methods', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     sub new()
                '        ^^^ entity.name.function.brs
                '    ^^^ keyword.declaration.function.brs
                     end sub
                '    ^^^^^^^ keyword.declaration.function.brs
                     function getName() as string
                '                          ^^^^^^ storage.type.brs
                '                       ^^ keyword.control.brs
                '             ^^^^^^^ entity.name.function.brs
                '    ^^^^^^^^ keyword.declaration.function.brs
                         return m.name
                '                 ^^^^ variable.other.object.property.brs
                '               ^ keyword.other.this.brs
                '        ^^^^^^ keyword.control.flow.return.brs
                     end function
                '    ^^^^^^^^^^^^ keyword.declaration.function.brs
                     public sub speak(words as string)
                '                              ^^^^^^ storage.type.brs
                '                           ^^ keyword.control.as.brs
                '                     ^^^^^ variable.parameter.brs
                '               ^^^^^ entity.name.function.brs
                '           ^^^ keyword.declaration.function.brs
                '    ^^^^^^ storage.modifier.brs
                     end sub
                '    ^^^^^^^ keyword.declaration.function.brs
                     protected function think()
                '                       ^^^^^ entity.name.function.brs
                '              ^^^^^^^^ keyword.declaration.function.brs
                '    ^^^^^^^^^ storage.modifier.brs
                     end function
                '    ^^^^^^^^^^^^ keyword.declaration.function.brs
                     private sub sleep()
                '                ^^^^^ entity.name.function.brs
                '            ^^^ keyword.declaration.function.brs
                '    ^^^^^^^ storage.modifier.brs
                     end sub
                '    ^^^^^^^ keyword.declaration.function.brs
                     override sub walk()
                '                 ^^^^ entity.name.function.brs
                '             ^^^ keyword.declaration.function.brs
                '    ^^^^^^^^ storage.modifier.brs
                     end sub
                '    ^^^^^^^ keyword.declaration.function.brs
                     public override function run() as boolean
                '                                      ^^^^^^^ storage.type.brs
                '                                   ^^ keyword.control.brs
                '                             ^^^ entity.name.function.brs
                '                    ^^^^^^^^ keyword.declaration.function.brs
                '           ^^^^^^^^ storage.modifier.brs
                '    ^^^^^^ storage.modifier.brs
                     end function
                '    ^^^^^^^^^^^^ keyword.declaration.function.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('does not color statements inside methods as fields', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     sub new(name as string)
                '                    ^^^^^^ storage.type.brs
                '                 ^^ keyword.control.as.brs
                '            ^^^^ variable.parameter.brs
                '        ^^^ entity.name.function.brs
                '    ^^^ keyword.declaration.function.brs
                         m.name = name
                '                 ^^^^ entity.name.variable.local.brs
                '               ^ keyword.operator.brs
                '          ^^^^ variable.other.object.property.brs
                '        ^ keyword.other.this.brs
                         optional = true
                '                   ^^^^ constant.language.boolean.true.brs
                '                 ^ keyword.operator.brs
                '        ^^^^^^^^ entity.name.variable.local.brs - keyword.other.optional.brs variable.object.property.brs
                         public = 2
                '                 ^ constant.numeric.brs
                '               ^ keyword.operator.brs
                '        ^^^^^^ entity.name.variable.local.brs - storage.modifier.brs variable.object.property.brs
                         count = 1
                '                ^ constant.numeric.brs
                '              ^ keyword.operator.brs
                '        ^^^^^ entity.name.variable.local.brs - variable.object.property.brs
                         print count
                '              ^^^^^ entity.name.variable.local.brs
                '        ^^^^^ keyword.control.brs
                     end sub
                '    ^^^^^^^ keyword.declaration.function.brs
                     age as integer
                '           ^^^^^^^ storage.type.brs
                '        ^^ keyword.control.as.brs
                '    ^^^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors fields whose initializer is a multi-line function', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     optional getLabel as function = function(value = 1 as integer) as string
                '                                                                      ^^^^^^ storage.type.brs
                '                                                                   ^^ keyword.control.brs
                '                                                          ^^^^^^^ storage.type.brs
                '                                                       ^^ keyword.control.brs
                '                                                     ^ constant.numeric.brs
                '                                                   ^ keyword.operator.brs
                '                                             ^^^^^ entity.name.variable.local.brs
                '                                    ^^^^^^^^ keyword.declaration.function.brs
                '                                  ^ keyword.operator.brs
                '                         ^^^^^^^^ storage.type.brs
                '                      ^^ keyword.control.as.brs
                '             ^^^^^^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                         label = "abc"
                '                ^^^^^ string.quoted.double.brs
                '              ^ keyword.operator.brs
                '        ^^^^^ entity.name.variable.local.brs
                         count = 12
                '                ^^ constant.numeric.brs
                '              ^ keyword.operator.brs
                '        ^^^^^ entity.name.variable.local.brs
                         return label
                '               ^^^^^ entity.name.variable.local.brs
                '        ^^^^^^ keyword.control.flow.return.brs
                     end function
                '    ^^^^^^^^^^^^ keyword.declaration.function.brs
                     afterField as integer
                '                  ^^^^^^^ storage.type.brs
                '               ^^ keyword.control.as.brs
                '    ^^^^^^^^^^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('handles nested inline functions inside field initializers', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     callback = function()
                '               ^^^^^^^^ keyword.declaration.function.brs
                '             ^ keyword.operator.brs
                '    ^^^^^^^^ variable.object.property.brs
                         inner = sub()
                '                ^^^ keyword.declaration.function.brs
                '              ^ keyword.operator.brs
                '        ^^^^^ entity.name.variable.local.brs
                             value = 1
                '                    ^ constant.numeric.brs
                '                  ^ keyword.operator.brs
                '            ^^^^^ entity.name.variable.local.brs
                         end sub
                '        ^^^^^^^ keyword.declaration.function.brs
                         aa = { onDone: sub(): end sub }
                '                              ^^^^^^^ keyword.declaration.function.brs
                '                       ^^^ keyword.declaration.function.brs
                '               ^^^^^^ entity.name.variable.local.brs
                '           ^ keyword.operator.brs
                '        ^^ entity.name.variable.local.brs
                     end function
                '    ^^^^^^^^^^^^ keyword.declaration.function.brs
                     afterField as integer
                '                  ^^^^^^^ storage.type.brs
                '               ^^ keyword.control.as.brs
                '    ^^^^^^^^^^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('handles inline functions inside methods', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     sub new()
                '        ^^^ entity.name.function.brs
                '    ^^^ keyword.declaration.function.brs
                         m.callback = function()
                '                     ^^^^^^^^ keyword.declaration.function.brs
                '                   ^ keyword.operator.brs
                '          ^^^^^^^^ variable.other.object.property.brs
                '        ^ keyword.other.this.brs
                             value = 1
                '                    ^ constant.numeric.brs
                '                  ^ keyword.operator.brs
                '            ^^^^^ entity.name.variable.local.brs
                         end function
                '        ^^^^^^^^^^^^ keyword.declaration.function.brs
                         m.other = sub(): print "hi": end sub
                '                                     ^^^^^^^ keyword.declaration.function.brs
                '                               ^^^^ string.quoted.double.brs
                '                         ^^^^^ keyword.control.brs
                '                  ^^^ keyword.declaration.function.brs
                '                ^ keyword.operator.brs
                '          ^^^^^ variable.other.object.property.brs
                '        ^ keyword.other.this.brs
                         value = 2
                '                ^ constant.numeric.brs
                '              ^ keyword.operator.brs
                '        ^^^^^ entity.name.variable.local.brs
                     end sub
                '    ^^^^^^^ keyword.declaration.function.brs
                     afterField as integer
                '                  ^^^^^^^ storage.type.brs
                '               ^^ keyword.control.as.brs
                '    ^^^^^^^^^^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors annotations on classes, fields and methods', async () => {
            await testGrammar(`
                 @annotation
                ' ^^^^^^^^^^ entity.name.function.brs
                '^ punctuation.decorator.brs
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     @inject("name")
                '            ^^^^^^ string.quoted.double.brs
                '     ^^^^^^ entity.name.function.brs
                '    ^ punctuation.decorator.brs
                     name as string
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                     @test
                '     ^^^^ entity.name.function.brs
                '    ^ punctuation.decorator.brs
                     sub speak()
                '        ^^^^^ entity.name.function.brs
                '    ^^^ keyword.declaration.function.brs
                     end sub
                '    ^^^^^^^ keyword.declaration.function.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors code after the class normally', async () => {
            await testGrammar(`
                 class Person
                '      ^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     name as string
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
                 sub main()
                '    ^^^^ entity.name.function.brs
                '^^^ keyword.declaration.function.brs
                     name = "bob"
                '           ^^^^^ string.quoted.double.brs
                '         ^ keyword.operator.brs
                '    ^^^^ entity.name.variable.local.brs
                 end sub
                '^^^^^^^ keyword.declaration.function.brs
            `);
        });

        it('does not color variables, params or properties named optional as a keyword', async () => {
            await testGrammar(`
                 sub optional(optional = true)
                '             ^^^^^^^^ - keyword.other.optional.brs
                '    ^^^^^^^^ entity.name.function.brs - keyword.other.optional.brs
                     optional = false
                '    ^^^^^^^^ entity.name.variable.local.brs - keyword.other.optional.brs
                     print x.optional
                '            ^^^^^^^^ variable.other.object.property.brs - keyword.other.optional.brs
                     return optional
                '           ^^^^^^^^ entity.name.variable.local.brs - keyword.other.optional.brs
                 end sub
            `);
        });

        it('does not color lines inside multi-line field initializers as fields', async () => {
            await testGrammar(`
                 class Cache
                '      ^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     private data = {
                '                 ^ keyword.operator.brs
                '            ^^^^ variable.object.property.brs
                '    ^^^^^^^ storage.modifier.brs
                         channels: {}
                '        ^^^^^^^^ entity.name.variable.local.brs - variable.object.property.brs
                         items: createObject("roArray", 1, true)
                '                                          ^^^^ constant.language.boolean.true.brs
                '                                       ^ constant.numeric.brs
                '                                    ^ string.quoted.double.brs
                '                             ^^^^^^^ string.quoted.double.brs support.class.brs
                '                            ^ string.quoted.double.brs
                '               ^^^^^^^^^^^^ entity.name.function.brs
                '        ^^^^^ entity.name.variable.local.brs
                         name: m.top.name
                '                    ^^^^ variable.other.object.property.brs
                '                ^^^ keyword.other.this.brs
                '              ^ keyword.other.this.brs
                '        ^^^^ entity.name.variable.local.brs
                     }
                     private list = [
                '                 ^ keyword.operator.brs
                '            ^^^^ variable.object.property.brs
                '    ^^^^^^^ storage.modifier.brs
                         getValue()
                '        ^^^^^^^^ entity.name.function.brs - variable.object.property.brs
                     ]
                 end class
                '^^^^^^^^^ storage.type.class.brs
            `);
        });

        it('colors union types on class and interface fields', async () => {
            await testGrammar(`
                 class Response
                '      ^^^^^^^^ entity.name.type.class.brs
                '^^^^^ storage.type.class.brs
                     public payload as AccessTokenDetails or MfaTokenDetails = invalid
                '                                                              ^^^^^^^ constant.language.null.brs
                '                                                            ^ keyword.operator.brs
                '                                            ^^^^^^^^^^^^^^^ support.type.brs entity.name.type.brs
                '                                         ^^ keyword.operator.logical.word
                '                      ^^^^^^^^^^^^^^^^^^ support.type.brs entity.name.type.brs
                '                   ^^ keyword.control.as.brs
                '           ^^^^^^^ variable.object.property.brs
                '    ^^^^^^ storage.modifier.brs
                 end class
                '^^^^^^^^^ storage.type.class.brs
                 interface SignInResponse
                '          ^^^^^^^^^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     payload as AccessTokenDetails or MfaTokenDetails
                '                                     ^^^^^^^^^^^^^^^ support.type.brs entity.name.type.brs
                '                                  ^^ keyword.operator.logical.word
                '               ^^^^^^^^^^^^^^^^^^ support.type.brs entity.name.type.brs
                '            ^^ keyword.control.as.brs
                '    ^^^^^^^ variable.object.property.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('scopes the whole class body as meta.class.brs', async () => {
            await testGrammar(`
                 class Person
                '^^^^^ meta.class.brs
                     name as string
                '    ^^^^ meta.class.brs
                     sub new()
                '        ^^^ meta.class.brs
                     end sub
                 end class
                '^^^^^^^^^ meta.class.brs
                 x = 1
                '^ - meta.class.brs
            `);
        });
    });

    describe('interfaces (extended)', () => {
        it('colors the interface declaration and end interface', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors an interface that extends another interface', async () => {
            await testGrammar(`
                 interface Child extends Person
                '                        ^^^^^^ entity.other.inherited-class.brs
                '                ^^^^^^^ storage.modifier.brs
                '          ^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors an interface that extends a namespaced interface', async () => {
            await testGrammar(`
                 interface Child extends alpha.beta.Person
                '                                   ^^^^^^ entity.other.inherited-class.brs
                '                                  ^ punctuation.accessor.brs - entity.other.inherited-class.brs
                '                              ^^^^ entity.other.inherited-class.brs
                '                             ^ punctuation.accessor.brs - entity.other.inherited-class.brs
                '                        ^^^^^ entity.other.inherited-class.brs
                '                ^^^^^^^ storage.modifier.brs
                '          ^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors interface fields', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     name as string
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                     age as integer
                '           ^^^^^^^ storage.type.brs
                '        ^^ keyword.control.as.brs
                '    ^^^ variable.object.property.brs
                     children as Person[]
                '                ^^^^^^ support.type.brs entity.name.type.brs
                '             ^^ keyword.control.as.brs
                '    ^^^^^^^^ variable.object.property.brs
                     parent as alpha.beta.Person
                '                         ^^^^^^ support.type.brs entity.name.type.brs
                '                    ^^^^ support.type.brs entity.name.type.brs
                '              ^^^^^ support.type.brs entity.name.type.brs
                '           ^^ keyword.control.as.brs
                '    ^^^^^^ variable.object.property.brs
                     data as object
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                     anything as dynamic
                '                ^^^^^^^ storage.type.brs
                '             ^^ keyword.control.as.brs
                '    ^^^^^^^^ variable.object.property.brs
                     untyped
                '    ^^^^^^^ variable.object.property.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors the optional keyword on interface fields', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     optional name as string
                '                     ^^^^^^ storage.type.brs
                '                  ^^ keyword.control.as.brs
                '             ^^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                     optional age as integer
                '                    ^^^^^^^ storage.type.brs
                '                 ^^ keyword.control.as.brs
                '             ^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                     optional untyped
                '             ^^^^^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors an interface field named optional', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     optional
                '    ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                     optional as string
                '                ^^^^^^ storage.type.brs
                '             ^^ keyword.control.as.brs
                '    ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                     optional optional as Person
                '                         ^^^^^^ support.type.brs entity.name.type.brs
                '                      ^^ keyword.control.as.brs
                '             ^^^^^^^^ variable.object.property.brs - keyword.other.optional.brs
                '    ^^^^^^^^ keyword.other.optional.brs - variable.object.property.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors interface fields named like keywords', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     end as string
                '           ^^^^^^ storage.type.brs
                '        ^^ keyword.control.as.brs
                '    ^^^ variable.object.property.brs
                     as as string
                '          ^^^^^^ storage.type.brs
                '       ^^ keyword.control.as.brs
                '    ^^ variable.object.property.brs
                     function as string
                '                ^^^^^^ storage.type.brs
                '             ^^ keyword.control.as.brs
                '    ^^^^^^^^ variable.object.property.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors comments after interface members', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     name as string ' the name
                '                   ^^^^^^^^^^ comment.line.apostrophe.brs punctuation.definition.comment.brs
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                     optional age as integer ' the age
                '                            ^^^^^^^^^ comment.line.apostrophe.brs punctuation.definition.comment.brs
                '                    ^^^^^^^ storage.type.brs
                '                 ^^ keyword.control.as.brs
                '             ^^^ variable.object.property.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                     sub speak() ' speak
                '                ^^^^^^^ comment.line.apostrophe.brs punctuation.definition.comment.brs
                '              ^ punctuation.definition.parameters.end.brs
                '             ^ punctuation.definition.parameters.begin.brs
                '        ^^^^^ entity.name.function.member.brs
                '    ^^^ storage.type.function.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors interface methods', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     sub speak()
                '              ^ punctuation.definition.parameters.end.brs
                '             ^ punctuation.definition.parameters.begin.brs
                '        ^^^^^ entity.name.function.member.brs
                '    ^^^ storage.type.function.brs
                     function getName() as string
                '                          ^^^^^^ storage.type.brs
                '                       ^^ keyword.control.as.brs
                '                     ^ punctuation.definition.parameters.end.brs
                '                    ^ punctuation.definition.parameters.begin.brs
                '             ^^^^^^^ entity.name.function.member.brs
                '    ^^^^^^^^ storage.type.function.brs
                     function getParent() as alpha.beta.Person
                '                                       ^^^^^^ support.type.brs entity.name.type.brs
                '                                  ^^^^ support.type.brs entity.name.type.brs
                '                            ^^^^^ support.type.brs entity.name.type.brs
                '                         ^^ keyword.control.as.brs
                '                       ^ punctuation.definition.parameters.end.brs
                '                      ^ punctuation.definition.parameters.begin.brs
                '             ^^^^^^^^^ entity.name.function.member.brs
                '    ^^^^^^^^ storage.type.function.brs
                     function getChildren() as Person[]
                '                              ^^^^^^ support.type.brs entity.name.type.brs
                '                           ^^ keyword.control.as.brs
                '                         ^ punctuation.definition.parameters.end.brs
                '                        ^ punctuation.definition.parameters.begin.brs
                '             ^^^^^^^^^^^ entity.name.function.member.brs
                '    ^^^^^^^^ storage.type.function.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors interface method parameters', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     sub speak(words as string, volume = 1 as integer)
                '                                                    ^ punctuation.definition.parameters.end.brs
                '                                             ^^^^^^^ storage.type.brs
                '                                          ^^ keyword.control.as.brs
                '                                        ^ constant.numeric.brs
                '                                      ^ keyword.operator.brs
                '                               ^^^^^^ variable.parameter.brs
                '                       ^^^^^^ storage.type.brs
                '                    ^^ keyword.control.as.brs
                '              ^^^^^ variable.parameter.brs
                '             ^ punctuation.definition.parameters.begin.brs
                '        ^^^^^ entity.name.function.member.brs
                '    ^^^ storage.type.function.brs
                     function find(name, callback as function) as object
                '                                                 ^^^^^^ storage.type.brs
                '                                              ^^ keyword.control.as.brs
                '                                            ^ punctuation.definition.parameters.end.brs
                '                                    ^^^^^^^^ storage.type.brs
                '                                 ^^ keyword.control.as.brs
                '                        ^^^^^^^^ variable.parameter.brs
                '                  ^^^^ variable.parameter.brs
                '                 ^ punctuation.definition.parameters.begin.brs
                '             ^^^^ entity.name.function.member.brs
                '    ^^^^^^^^ storage.type.function.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors optional interface methods', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     optional sub speak()
                '                       ^ punctuation.definition.parameters.end.brs
                '                      ^ punctuation.definition.parameters.begin.brs
                '                 ^^^^^ entity.name.function.member.brs
                '             ^^^ storage.type.function.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                     optional function getAge(years as integer) as integer
                '                                                  ^^^^^^^ storage.type.brs
                '                                               ^^ keyword.control.as.brs
                '                                             ^ punctuation.definition.parameters.end.brs
                '                                      ^^^^^^^ storage.type.brs
                '                                   ^^ keyword.control.as.brs
                '                             ^^^^^ variable.parameter.brs
                '                            ^ punctuation.definition.parameters.begin.brs
                '                      ^^^^^^ entity.name.function.member.brs
                '             ^^^^^^^^ storage.type.function.brs
                '    ^^^^^^^^ keyword.other.optional.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors annotations inside interfaces', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     @deprecated
                '     ^^^^^^^^^^ entity.name.function.brs
                '    ^ punctuation.decorator.brs
                     name as string
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
            `);
        });

        it('colors code after the interface normally', async () => {
            await testGrammar(`
                 interface Person
                '          ^^^^^^ entity.name.type.interface.brs
                '^^^^^^^^^ storage.type.interface.brs
                     name as string
                '            ^^^^^^ storage.type.brs
                '         ^^ keyword.control.as.brs
                '    ^^^^ variable.object.property.brs
                 end interface
                '^^^^^^^^^^^^^ storage.type.interface.brs
                 sub main()
                '    ^^^^ entity.name.function.brs
                '^^^ keyword.declaration.function.brs
                     name = "bob"
                '           ^^^^^ string.quoted.double.brs
                '         ^ keyword.operator.brs
                '    ^^^^ entity.name.variable.local.brs
                 end sub
                '^^^^^^^ keyword.declaration.function.brs
            `);
        });
    });

    describe('language', () => {
        it('colors trailing apostrophe comments', async () => {
            await testGrammar(`
                 name = 1 ' trailing comment
                '         ^^^^^^^^^^^^^^^^^^ comment.line.apostrophe.brs punctuation.definition.comment.brs
                '       ^ constant.numeric.brs
                '     ^ keyword.operator.brs
                '^^^^ entity.name.variable.local.brs
            `);
        });

        it('colors rem comments', async () => {
            await testGrammar(`
                 rem a comment
                '^^^^^^^^^^^^^ comment.line.rem.brs
                 REM upper case comment
                '^^^^^^^^^^^^^^^^^^^^^^ comment.line.rem.brs
            `);
        });

        it('colors logical operators', async () => {
            await testGrammar(`
                 result = a and b or not c
                '                        ^ entity.name.variable.local.brs
                '                    ^^^ keyword.operator.logical.word
                '                 ^^ keyword.operator.logical.word
                '               ^ entity.name.variable.local.brs
                '           ^^^ keyword.operator.logical.word
                '         ^ entity.name.variable.local.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
                 result = a AND b OR NOT c
                '                        ^ entity.name.variable.local.brs
                '                    ^^^ keyword.operator.logical.word
                '                 ^^ keyword.operator.logical.word
                '               ^ entity.name.variable.local.brs
                '           ^^^ keyword.operator.logical.word
                '         ^ entity.name.variable.local.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
            `);
        });

        it('colors math and comparison operators', async () => {
            await testGrammar(`
                 x = 1 + 2 - 3 * 4 / 5 ^ 6
                '                        ^ constant.numeric.brs
                '                      ^ keyword.operator.brs
                '                    ^ constant.numeric.brs
                '                  ^ keyword.operator.brs
                '                ^ constant.numeric.brs
                '              ^ keyword.operator.brs
                '            ^ constant.numeric.brs
                '          ^ keyword.operator.brs
                '        ^ constant.numeric.brs
                '      ^ keyword.operator.brs
                '    ^ constant.numeric.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 x = 7 mod 2
                '          ^ constant.numeric.brs
                '      ^^^ keyword.operator.brs
                '    ^ constant.numeric.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 y = a = b
                '        ^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '    ^ entity.name.variable.local.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 y = a <> b
                '         ^ entity.name.variable.local.brs
                '      ^^ keyword.operator.brs
                '    ^ entity.name.variable.local.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 y = a >= b
                '         ^ entity.name.variable.local.brs
                '      ^^ keyword.operator.brs
                '    ^ entity.name.variable.local.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 y = a > b
                '        ^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '    ^ entity.name.variable.local.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 y = a < b
                '        ^ entity.name.variable.local.brs
                '      ^ keyword.operator.brs
                '    ^ entity.name.variable.local.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 s = "a" & "b"
                '          ^^^ string.quoted.double.brs
                '        ^ keyword.operator.brs
                '    ^^^ string.quoted.double.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
            `);
        });

        it('colors boolean and invalid literals', async () => {
            await testGrammar(`
                 a = true
                '    ^^^^ constant.language.boolean.true.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 b = false
                '    ^^^^^ constant.language.boolean.false.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 c = invalid
                '    ^^^^^^^ constant.language.null.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
                 d = TRUE
                '    ^^^^ constant.language.boolean.true.brs
                '  ^ keyword.operator.brs
                '^ entity.name.variable.local.brs
            `);
        });

        it('colors identifiers with type designators', async () => {
            await testGrammar(`
                 count% = 1
                '         ^ constant.numeric.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
                 ratio! = 1.5
                '         ^^^ constant.numeric.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
                 total# = 2.5
                '         ^^^ constant.numeric.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
                 name$ = "bob"
                '        ^^^^^ string.quoted.double.brs
                '      ^ keyword.operator.brs
                '^^^^^ entity.name.variable.local.brs
            `);
        });

        it('colors LINE_NUM', async () => {
            await testGrammar(`
                 print LINE_NUM
                '      ^^^^^^^^ variable.language
                '^^^^^ keyword.control.brs
            `);
        });

        it('colors if statements', async () => {
            await testGrammar(`
                 if x = 1 then
                '         ^^^^ keyword.control.brs
                '       ^ constant.numeric.brs
                '     ^ keyword.operator.brs
                '   ^ entity.name.variable.local.brs
                '^^ keyword.control.brs
                 else if x = 2 then
                '              ^^^^ keyword.control.brs
                '            ^ constant.numeric.brs
                '          ^ keyword.operator.brs
                '        ^ entity.name.variable.local.brs
                '^^^^^^^ keyword.control.brs
                 elseif x = 3
                '           ^ constant.numeric.brs
                '         ^ keyword.operator.brs
                '       ^ entity.name.variable.local.brs
                '^^^^^^ keyword.control.brs
                 else
                '^^^^ keyword.control.brs
                 end if
                '    ^^ keyword.control.brs
                '^^^ keyword.control.brs
            `);
        });

        it('colors single-line if statements', async () => {
            await testGrammar(`
                 if x then print "x"
                '                ^^^ string.quoted.double.brs
                '          ^^^^^ keyword.control.brs
                '     ^^^^ keyword.control.brs
                '   ^ entity.name.variable.local.brs
                '^^ keyword.control.brs
                 if (x = 1) then print "x"
                '                      ^^^ string.quoted.double.brs
                '                ^^^^^ keyword.control.brs
                '           ^^^^ keyword.control.brs
                '        ^ constant.numeric.brs
                '      ^ keyword.operator.brs
                '    ^ entity.name.variable.local.brs
                '^^ keyword.control.brs
            `);
        });

        it('colors for loops', async () => {
            await testGrammar(`
                 for i = 0 to 10 step 2
                '                     ^ constant.numeric.brs
                '                ^^^^ keyword.control.brs
                '             ^^ constant.numeric.brs
                '          ^^ keyword.control.brs
                '        ^ constant.numeric.brs
                '      ^ keyword.operator.brs
                '    ^ entity.name.variable.local.brs
                '^^^ keyword.control.brs
                     exit for
                '    ^^^^^^^^ keyword.control.brs
                 end for
                '    ^^^ keyword.control.brs
                '^^^ keyword.control.brs
            `);
        });

        it('colors for each loops', async () => {
            await testGrammar(`
                 for each item in items
                '                 ^^^^^ entity.name.variable.local.brs
                '              ^^ keyword.control.brs
                '         ^^^^ entity.name.variable.local.brs
                '^^^^^^^^ keyword.control.brs
                     continue for
                '    ^^^^^^^^^^^^ keyword.control.loop.brs
                 end for
                '    ^^^ keyword.control.brs
                '^^^ keyword.control.brs
            `);
        });

        it('colors while loops', async () => {
            await testGrammar(`
                 while x < 10
                '          ^^ constant.numeric.brs
                '        ^ keyword.operator.brs
                '      ^ entity.name.variable.local.brs
                '^^^^^ keyword.control.brs
                     continue while
                '    ^^^^^^^^^^^^^^ keyword.control.loop.brs
                     exit while
                '    ^^^^^^^^^^ keyword.control.brs
                 end while
                '    ^^^^^ keyword.control.brs
                '^^^ keyword.control.brs
            `);
        });

        it('colors try/catch and throw', async () => {
            await testGrammar(`
                 try
                '^^^ keyword.control.trycatch.brs
                     throw "oops"
                '          ^^^^^^ string.quoted.double.brs
                '    ^^^^^ keyword.control.brs
                 catch e
                '      ^ entity.name.variable.local.brs
                '^^^^^ keyword.control.trycatch.brs
                     print e.message
                '            ^^^^^^^ variable.other.object.property.brs
                '          ^ entity.name.variable.local.brs
                '    ^^^^^ keyword.control.brs
                 end try
                '    ^^^ keyword.control.trycatch.brs
                '^^^ keyword.control.brs
            `);
        });

        it('colors goto and stop', async () => {
            await testGrammar(`
                 goto someLabel
                '     ^^^^^^^^^ entity.name.variable.local.brs
                '^^^^ keyword.control.brs
                 stop
                '^^^^ keyword.control.brs
            `);
        });

        it('colors dim and const', async () => {
            await testGrammar(`
                 dim items[5]
                '          ^ constant.numeric.brs
                '    ^^^^^ entity.name.variable.local.brs
                '^^^ storage.type.brs
                 const PI = 3.14
                '           ^^^^ constant.numeric.brs
                '         ^ keyword.operator.brs
                '      ^^ entity.name.variable.local.brs
                '^^^^^ storage.type.brs
            `);
        });

        it('colors the new keyword', async () => {
            await testGrammar(`
                 person = new Person()
                '         ^^^ keyword.operator.new.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
            `);
        });

        it('colors function calls', async () => {
            await testGrammar(`
                 doSomething()
                '^^^^^^^^^^^ entity.name.function.brs
                 result = doSomething(1, "two")
                '                        ^^^^^ string.quoted.double.brs
                '                     ^ constant.numeric.brs
                '         ^^^^^^^^^^^ entity.name.function.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
                 m.top.observeField("text", "onTextChange")
                '                           ^^^^^^^^^^^^^^ string.quoted.double.brs
                '                   ^^^^^^ string.quoted.double.brs
                '      ^^^^^^^^^^^^ entity.name.function.brs
                '  ^^^ keyword.other.this.brs
                '^ keyword.other.this.brs
            `);
        });

        it('colors namespaces', async () => {
            await testGrammar(`
                 namespace alpha.beta
                '                ^^^^ entity.name.type.namespace.brs
                '               ^ punctuation.accessor.brs
                '          ^^^^^ entity.name.type.namespace.brs
                '^^^^^^^^^ keyword.other.namespace.brs
                 end namespace
                '^^^^^^^^^^^^^ keyword.other.namespace.brs
            `);
        });

        it('colors import statements', async () => {
            await testGrammar(`
                 import "pkg:/source/lib.bs"
                '       ^^^^^^^^^^^^^^^^^^^^ string.quoted.double.brs
                '^^^^^^ keyword.control.import.brs
            `);
        });

        it('colors template strings', async () => {
            await testGrammar(`
                 text = \`hello \${name}!\`
                '                     ^^ string.template.brs
                '                    ^ punctuation.definition.template-expression.end
                '                ^^^^ entity.name.variable.local.brs
                '              ^^ punctuation.definition.template-expression.begin.brs
                '       ^^^^^^ string.template.brs
                '     ^ keyword.operator.brs
                '^^^^ entity.name.variable.local.brs
            `);
        });

        it('colors named functions and subs', async () => {
            await testGrammar(`
                 function getName(first as string, last as string) as string
                '                                                     ^^^^^^ storage.type.brs
                '                                                  ^^ keyword.control.brs
                '                                          ^^^^^^ storage.type.brs
                '                                       ^^ keyword.control.as.brs
                '                                  ^^^^ variable.parameter.brs
                '                          ^^^^^^ storage.type.brs
                '                       ^^ keyword.control.as.brs
                '                 ^^^^^ variable.parameter.brs
                '         ^^^^^^^ entity.name.function.brs
                '^^^^^^^^ keyword.declaration.function.brs
                     return first + last
                '                   ^^^^ entity.name.variable.local.brs
                '                 ^ keyword.operator.brs
                '           ^^^^^ entity.name.variable.local.brs
                '    ^^^^^^ keyword.control.flow.return.brs
                 end function
                '^^^^^^^^^^^^ keyword.declaration.function.brs
                 sub main()
                '    ^^^^ entity.name.function.brs
                '^^^ keyword.declaration.function.brs
                 end sub
                '^^^^^^^ keyword.declaration.function.brs
            `);
        });

        it('colors parameter types', async () => {
            await testGrammar(`
                 sub run(a as boolean, b as integer, c as longinteger, d as float, e as double, f as string, g as object, h as dynamic, i as function)
                '                                                                                                                            ^^^^^^^^ storage.type.brs
                '                                                                                                                         ^^ keyword.control.as.brs
                '                                                                                                                       ^ variable.parameter.brs
                '                                                                                                              ^^^^^^^ storage.type.brs
                '                                                                                                           ^^ keyword.control.as.brs
                '                                                                                                         ^ variable.parameter.brs
                '                                                                                                 ^^^^^^ storage.type.brs
                '                                                                                              ^^ keyword.control.as.brs
                '                                                                                            ^ variable.parameter.brs
                '                                                                                    ^^^^^^ storage.type.brs
                '                                                                                 ^^ keyword.control.as.brs
                '                                                                               ^ variable.parameter.brs
                '                                                                       ^^^^^^ storage.type.brs
                '                                                                    ^^ keyword.control.as.brs
                '                                                                  ^ variable.parameter.brs
                '                                                           ^^^^^ storage.type.brs
                '                                                        ^^ keyword.control.as.brs
                '                                                      ^ variable.parameter.brs
                '                                         ^^^^^^^^^^^ storage.type.brs
                '                                      ^^ keyword.control.as.brs
                '                                    ^ variable.parameter.brs
                '                           ^^^^^^^ storage.type.brs
                '                        ^^ keyword.control.as.brs
                '                      ^ variable.parameter.brs
                '             ^^^^^^^ storage.type.brs
                '          ^^ keyword.control.as.brs
                '        ^ variable.parameter.brs
                '    ^^^ entity.name.function.brs
                '^^^ keyword.declaration.function.brs
                 end sub
                '^^^^^^^ keyword.declaration.function.brs
            `);
        });

        it('colors inline functions', async () => {
            await testGrammar(`
                 callback = function(value)
                '                    ^^^^^ entity.name.variable.local.brs
                '           ^^^^^^^^ keyword.declaration.function.brs
                '         ^ keyword.operator.brs
                '^^^^^^^^ entity.name.variable.local.brs
                     return value
                '           ^^^^^ entity.name.variable.local.brs
                '    ^^^^^^ keyword.control.flow.return.brs
                 end function
                '^^^^^^^^^^^^ keyword.declaration.function.brs
                 onDone = sub()
                '         ^^^ keyword.declaration.function.brs
                '       ^ keyword.operator.brs
                '^^^^^^ entity.name.variable.local.brs
                 end sub
                '^^^^^^^ keyword.declaration.function.brs
                 items.forEach(function(item) : print item : end function)
                '                                            ^^^^^^^^^^^^ keyword.declaration.function.brs
                '                                     ^^^^ entity.name.variable.local.brs
                '                               ^^^^^ keyword.control.brs
                '                       ^^^^ entity.name.variable.local.brs
                '              ^^^^^^^^ keyword.declaration.function.brs
                '      ^^^^^^^ entity.name.function.brs
                '^^^^^ entity.name.variable.local.brs
            `);
        });
    });

    it('colors keywords followed by parens as keywords rather than function calls', async () => {
        await testGrammar(`
             print("hello")
            '      ^^^^^^^ string.quoted.double.brs
            '^^^^^ keyword.control.brs - entity.name.function.brs
             return(1)
            '       ^ constant.numeric.brs
            '^^^^^^ keyword.control.flow.return.brs - entity.name.function.brs
             return (a + b)
            '            ^ entity.name.variable.local.brs
            '          ^ keyword.operator.brs
            '        ^ entity.name.variable.local.brs
            '^^^^^^ keyword.control.flow.return.brs - entity.name.function.brs
             while(x < 1)
            '          ^ constant.numeric.brs
            '        ^ keyword.operator.brs
            '      ^ entity.name.variable.local.brs
            '^^^^^ keyword.control.brs - entity.name.function.brs
             end while
            '    ^^^^^ keyword.control.brs
            '^^^ keyword.control.brs
             x = 5 mod(2)
            '          ^ constant.numeric.brs
            '      ^^^ keyword.operator.brs - entity.name.function.brs
            '    ^ constant.numeric.brs
            '  ^ keyword.operator.brs
            '^ entity.name.variable.local.brs
        `);
    });

    it('colors `in` as a keyword only in for each loops, since it is a valid identifier elsewhere', async () => {
        await testGrammar(`
             for each item in (list)
            '                  ^^^^ entity.name.variable.local.brs
            '              ^^ keyword.control.brs - entity.name.function.brs
            '         ^^^^ entity.name.variable.local.brs
            '^^^^^^^^ keyword.control.brs
             end for
             in = function(a)
            '^^ entity.name.variable.local.brs - keyword.control.brs
             end function
             z = in(1)
            '    ^^ entity.name.function.brs - keyword.control.brs
        `);
    });

    it('colors object methods named like keywords as function calls', async () => {
        await testGrammar(`
             node.print()
            '     ^^^^^ entity.name.function.brs
            '^^^^ entity.name.variable.local.brs
             m.return()
            '  ^^^^^^ entity.name.function.brs
            '^ keyword.other.this.brs
        `);
    });

    describe('function_call keyword exclusions', () => {
        /**
         * The keywords that `function_call` refuses to color as a function call when followed by `(`
         */
        function getExcludedKeywords() {
            const grammar = JSON.parse(fsExtra.readFileSync(brightscriptTmlanguagePath).toString());
            return /\(\?:([a-z|]+)\)/.exec(grammar.repository.function_call.match)[1].split('|');
        }

        it('only excludes words that BrighterScript never allows as a variable or function name', () => {
            //if bsc accepts a word as a name (like `in`), then `word(1)` is a real call and must keep the function call color.
            //A word is safe to exclude if bsc reports it as a reserved identifier, or never lexes it as something a name can be
            //(i.e. `mod` lexes as an operator, and `elseif` as `else` + `if`)
            const allowedLocalIdentifiers = new Set<TokenKind>(AllowedLocalIdentifiers);
            for (const word of getExcludedKeywords()) {
                const kind = Lexer.scan(word).tokens[0].kind;
                const isReserved = DisallowedLocalIdentifiersText.has(word) || (kind !== TokenKind.Identifier && !allowedLocalIdentifiers.has(kind));
                expect(isReserved, `'${word}' can be a variable or function name in BrighterScript, so '${word}(1)' is a real function call`).to.be.true;
            }
        });

        it('does not exclude `in`, which is a valid variable and function name', () => {
            expect(getExcludedKeywords()).not.to.include('in');
        });

        it('does not color any excluded keyword followed by a paren as a function call', async () => {
            for (const word of getExcludedKeywords()) {
                await testGrammar(`
                     x = ${word}(1)
                    '    ${'^'.repeat(word.length)} source.brs - entity.name.function.brs
                `);
            }
        });

        it('colors excluded keywords as function calls when they are object members', async () => {
            for (const word of getExcludedKeywords()) {
                await testGrammar(`
                     node.${word}(1)
                    '     ${'^'.repeat(word.length)} entity.name.function.brs
                `);
            }
        });

        it('colors calls to functions named like non-reserved keywords as function calls', async () => {
            for (const word of ['in', 'try', 'catch', 'const', 'continue', 'optional', 'override', 'type', 'tab', 'pos', 'box', 'eval']) {
                await testGrammar(`
                     x = ${word}(1)
                    '    ${'^'.repeat(word.length)} entity.name.function.brs
                `);
            }
        });
    });

    describe('control flow keywords', () => {
        it('colors `while` without parens', async () => {
            await testGrammar(`
                while true
               '      ^^^^ constant.language.boolean.true.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while` followed by a function call', async () => {
            await testGrammar(`
                while doWork(x)
               '             ^ entity.name.variable.local.brs
               '      ^^^^^^ entity.name.function.brs - keyword.control.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while` with a function call later in the condition', async () => {
            await testGrammar(`
                while i < count(items)
               '                ^^^^^ entity.name.variable.local.brs
               '          ^^^^^ entity.name.function.brs - keyword.control.brs
               '        ^ keyword.operator.brs
               '      ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while not` with parens', async () => {
            await testGrammar(`
                while not (done)
               '           ^^^^ entity.name.variable.local.brs
               '      ^^^ keyword.operator.logical.word
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `end while` and `endwhile`', async () => {
            await testGrammar(`
                end while
               '    ^^^^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
                endwhile
               '^^^^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `exit while` and `exitwhile`', async () => {
            await testGrammar(`
                exit while
               '^^^^^^^^^^ keyword.control.brs - entity.name.function.brs
                exitwhile
               '^^^^^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a single-line `while` loop separated by colons', async () => {
            await testGrammar(`
                while true: print "x": end while
               '                           ^^^^^ keyword.control.brs - entity.name.function.brs
               '                       ^^^ keyword.control.brs - entity.name.function.brs
               '                  ^^^ string.quoted.double.brs
               '            ^^^^^ keyword.control.brs - entity.name.function.brs
               '      ^^^^ constant.language.boolean.true.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors the body of a multi-line `while` loop', async () => {
            await testGrammar(`
                while i < 10
               '          ^^ constant.numeric.brs
               '      ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
                    doWork(i)
               '           ^ entity.name.variable.local.brs
               '    ^^^^^^ entity.name.function.brs - keyword.control.brs
                end while
               '    ^^^^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `if` without parens', async () => {
            await testGrammar(`
                if true then
               '        ^^^^ keyword.control.brs - entity.name.function.brs
               '   ^^^^ constant.language.boolean.true.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `if` with parens and a space', async () => {
            await testGrammar(`
                if (true) then
               '          ^^^^ keyword.control.brs - entity.name.function.brs
               '    ^^^^ constant.language.boolean.true.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `if` with parens and no space', async () => {
            await testGrammar(`
                if(true) then
               '         ^^^^ keyword.control.brs - entity.name.function.brs
               '   ^^^^ constant.language.boolean.true.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors uppercase `IF(` and `THEN`', async () => {
            await testGrammar(`
                IF(x > 1) THEN
               '          ^^^^ keyword.control.brs - entity.name.function.brs
               '       ^ constant.numeric.brs
               '     ^ keyword.operator.brs
               '   ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `if` with parens and no `then`', async () => {
            await testGrammar(`
                if (x = 1)
               '        ^ constant.numeric.brs
               '      ^ keyword.operator.brs
               '    ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a single-line `if (` with a `print` body', async () => {
            await testGrammar(`
                if (a and b) then print "x"
               '                        ^^^ string.quoted.double.brs
               '                  ^^^^^ keyword.control.brs - entity.name.function.brs
               '             ^^^^ keyword.control.brs - entity.name.function.brs
               '          ^ entity.name.variable.local.brs
               '      ^^^ keyword.operator.logical.word
               '    ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a single-line `if (` with a `return` body', async () => {
            await testGrammar(`
                if (a) then return
               '            ^^^^^^ keyword.control.flow.return.brs
               '       ^^^^ keyword.control.brs - entity.name.function.brs
               '    ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `if` followed by a function call', async () => {
            await testGrammar(`
                if doWork(x) then
               '             ^^^^ keyword.control.brs - entity.name.function.brs
               '          ^ entity.name.variable.local.brs
               '   ^^^^^^ entity.name.function.brs - keyword.control.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `if` with parens later in the condition', async () => {
            await testGrammar(`
                if x = 1 and (y = 2) then
               '                     ^^^^ keyword.control.brs - entity.name.function.brs
               '                  ^ constant.numeric.brs
               '              ^ entity.name.variable.local.brs
               '         ^^^ keyword.operator.logical.word
               '   ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors the conditional from issue #197', async () => {
            await testGrammar(`
                if (type(time) = "String") or (type(time) = "roString")
               '                                    ^^^^ entity.name.variable.local.brs
               '                               ^^^^ entity.name.function.brs - keyword.control.brs
               '                           ^^ keyword.operator.logical.word
               '                 ^^^^^^^^ string.quoted.double.brs
               '         ^^^^ entity.name.variable.local.brs
               '    ^^^^ entity.name.function.brs - keyword.control.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors function calls from issue #197', async () => {
            await testGrammar(`
                m.date.fromISO8601String(time)
               '                         ^^^^ entity.name.variable.local.brs
               '       ^^^^^^^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
               '  ^^^^ variable.other.object.property.brs
               '^ keyword.other.this.brs
                node.getParent().removeChild(node)
               '                             ^^^^ entity.name.variable.local.brs
               '                 ^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
               '     ^^^^^^^^^ entity.name.function.brs - keyword.control.brs
               '^^^^ entity.name.variable.local.brs
                m.AssertEqual(expected, date_getTimeStampFromTime(time))
               '                                                  ^^^^ entity.name.variable.local.brs
               '                        ^^^^^^^^^^^^^^^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
               '              ^^^^^^^^ entity.name.variable.local.brs
               '  ^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
               '^ keyword.other.this.brs
            `);
        });

        it('colors `else if` with parens', async () => {
            await testGrammar(`
                else if (x) then
               '            ^^^^ keyword.control.brs - entity.name.function.brs
               '         ^ entity.name.variable.local.brs
               '^^^^^^^ keyword.control.brs - entity.name.function.brs
                else if(x)
               '        ^ entity.name.variable.local.brs
               '^^^^^^^ keyword.control.brs - entity.name.function.brs
                else   if (x) then
               '              ^^^^ keyword.control.brs - entity.name.function.brs
               '           ^ entity.name.variable.local.brs
               '^^^^^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `else if` without parens', async () => {
            await testGrammar(`
                else if x then
               '          ^^^^ keyword.control.brs - entity.name.function.brs
               '        ^ entity.name.variable.local.brs
               '^^^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `else`, `end if` and `endif`', async () => {
            await testGrammar(`
                else
               '^^^^ keyword.control.brs - entity.name.function.brs
                end if
               '    ^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
                endif
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a single-line `if`/`else`', async () => {
            await testGrammar(`
                if x then print "x" else print "y"
               '                               ^^^ string.quoted.double.brs
               '                         ^^^^^ keyword.control.brs - entity.name.function.brs
               '                    ^^^^ keyword.control.brs - entity.name.function.brs
               '          ^^^^^ keyword.control.brs - entity.name.function.brs
               '     ^^^^ keyword.control.brs - entity.name.function.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors the body of a multi-line `if (`', async () => {
            await testGrammar(`
                if (x) then
               '       ^^^^ keyword.control.brs - entity.name.function.brs
               '    ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
                    doIt()
               '    ^^^^ entity.name.function.brs - keyword.control.brs
                end if
               '    ^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('does not color keywords inside a string after `if (`', async () => {
            await testGrammar(`
                if (x) then print "while (y)"
               '                  ^^^^^^^^^^^ string.quoted.double.brs - keyword.control.brs entity.name.function.brs
               '            ^^^^^ keyword.control.brs - entity.name.function.brs
               '       ^^^^ keyword.control.brs - entity.name.function.brs
               '^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `for` loops', async () => {
            await testGrammar(`
                for i = 0 to 10 step 2
               '                     ^ constant.numeric.brs
               '                ^^^^ keyword.control.brs - entity.name.function.brs
               '             ^^ constant.numeric.brs
               '          ^^ keyword.control.brs - entity.name.function.brs
               '        ^ constant.numeric.brs
               '    ^ entity.name.variable.local.brs
               '^^^ keyword.control.brs - entity.name.function.brs
                exit for
               '^^^^^^^^ keyword.control.brs - entity.name.function.brs
                end for
               '    ^^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `for each` loops', async () => {
            await testGrammar(`
                for each item in items
               '                 ^^^^^ entity.name.variable.local.brs
               '              ^^ keyword.control.brs - entity.name.function.brs
               '         ^^^^ entity.name.variable.local.brs
               '^^^^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `goto`', async () => {
            await testGrammar(`
                goto label
               '     ^^^^^ entity.name.variable.local.brs
               '^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `return` without parens', async () => {
            await testGrammar(`
                return
               '^^^^^^ keyword.control.flow.return.brs
            `);
        });

        it('colors `print` without parens', async () => {
            await testGrammar(`
                print "a" b
               '          ^ entity.name.variable.local.brs
               '      ^^^ string.quoted.double.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });
    });

    describe('keywords used as identifiers', () => {
        it('colors `while` and `if` as properties', async () => {
            await testGrammar(`
                m.while = true
               '          ^^^^ constant.language.boolean.true.brs
               '  ^^^^^ variable.other.object.property.brs - keyword.control.brs
               '^ keyword.other.this.brs
                m.if = true
               '       ^^^^ constant.language.boolean.true.brs
               '  ^^ variable.other.object.property.brs - keyword.control.brs
               '^ keyword.other.this.brs
            `);
        });

        it('colors `while` and `if` as method calls', async () => {
            await testGrammar(`
                m.while(1)
               '        ^ constant.numeric.brs
               '  ^^^^^ entity.name.function.brs - keyword.control.brs
               '^ keyword.other.this.brs
                m.if(1)
               '     ^ constant.numeric.brs
               '  ^^ entity.name.function.brs - keyword.control.brs
               '^ keyword.other.this.brs
                x = a.while(1)
               '            ^ constant.numeric.brs
               '      ^^^^^ entity.name.function.brs - keyword.control.brs
               '    ^ entity.name.variable.local.brs
               '^ entity.name.variable.local.brs
                x = a.if (1)
               '          ^ constant.numeric.brs
               '      ^^ entity.name.function.brs - keyword.control.brs
               '    ^ entity.name.variable.local.brs
               '^ entity.name.variable.local.brs
            `);
        });

        it('colors functions whose names start with a keyword', async () => {
            await testGrammar(`
                x = whileLoop(1)
               '    ^^^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = ifReady(1)
               '    ^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = elseifReady(1)
               '    ^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
            `);
        });

        it('colors functions whose names end with a keyword', async () => {
            await testGrammar(`
                x = myif(1)
               '    ^^^^ entity.name.function.brs - keyword.control.brs
                x = mywhile(1)
               '    ^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = endwhile(1)
               '    ^^^^^^^^ entity.name.function.brs - keyword.control.brs
            `);
        });

        it('colors variables whose names contain a keyword', async () => {
            await testGrammar(`
                x = whiled
               '    ^^^^^^ entity.name.variable.local.brs
               '^ entity.name.variable.local.brs
                whileTrue = 1
               '            ^ constant.numeric.brs
               '^^^^^^^^^ entity.name.variable.local.brs
            `);
        });

        it('colors regular function calls', async () => {
            await testGrammar(`
                doSomething(1)
               '            ^ constant.numeric.brs
               '^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
                doSomething (1)
               '             ^ constant.numeric.brs
               '^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
                foo.bar(1)
               '        ^ constant.numeric.brs
               '    ^^^ entity.name.function.brs - keyword.control.brs
               '^^^ entity.name.variable.local.brs
            `);
        });
    });

    describe('keywords followed by parens', () => {
        it('colors `while (` with a space', async () => {
            await testGrammar(`
                while (true)
               '       ^^^^ constant.language.boolean.true.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while(` with no space', async () => {
            await testGrammar(`
                while(true)
               '      ^^^^ constant.language.boolean.true.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while` with multiple spaces before the paren', async () => {
            await testGrammar(`
                while   (x)
               '         ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while` with a tab before the paren', async () => {
            await testGrammar(`
                while\t(x)
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while(` case-insensitively', async () => {
            await testGrammar(`
                WHILE(x > 1)
               '          ^ constant.numeric.brs
               '        ^ keyword.operator.brs
               '      ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
                While (a and b)
               '             ^ entity.name.variable.local.brs
               '         ^^^ keyword.operator.logical.word
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
                wHiLe (x)
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors the condition inside `while (`', async () => {
            await testGrammar(`
                while (a = 1) or (b = 2)
               '                      ^ constant.numeric.brs
               '                    ^ keyword.operator.brs
               '                  ^ entity.name.variable.local.brs
               '              ^^ keyword.operator.logical.word
               '           ^ constant.numeric.brs
               '         ^ keyword.operator.brs
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors nested parens inside `while (`', async () => {
            await testGrammar(`
                while ((a))
               '        ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a function call inside `while (`', async () => {
            await testGrammar(`
                while (foo(x))
               '           ^ entity.name.variable.local.brs
               '       ^^^ entity.name.function.brs - keyword.control.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `m` properties inside `while (`', async () => {
            await testGrammar(`
                while (m.isRunning)
               '         ^^^^^^^^^ variable.other.object.property.brs
               '       ^ keyword.other.this.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a string inside `while (`', async () => {
            await testGrammar(`
                while ("abc")
               '       ^^^^^ string.quoted.double.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a function call after `while (...)`', async () => {
            await testGrammar(`
                while (x) and isReady()
               '              ^^^^^^^ entity.name.function.brs - keyword.control.brs
               '          ^^^ keyword.operator.logical.word
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a comment after `while (...)`', async () => {
            await testGrammar(`
                while (i < 10) ' comment
               '               ^^^^^^^^^ comment.line.apostrophe.brs
               '           ^^ constant.numeric.brs
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
                while (x) ' if (y)
               '          ^^^^^^^^ comment.line.apostrophe.brs - keyword.control.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a multi-line `while (` loop', async () => {
            await testGrammar(`
                while (x)
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
                    print x
               '          ^ entity.name.variable.local.brs
               '    ^^^^^ keyword.control.brs - entity.name.function.brs
                    doWork(x)
               '           ^ entity.name.variable.local.brs
               '    ^^^^^^ entity.name.function.brs - keyword.control.brs
                end while
               '    ^^^^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a single-line `while (` loop separated by colons', async () => {
            await testGrammar(`
                while (true): exit while: end while
               '                              ^^^^^ keyword.control.brs - entity.name.function.brs
               '                          ^^^ keyword.control.brs - entity.name.function.brs
               '              ^^^^^^^^^^ keyword.control.brs - entity.name.function.brs
               '       ^^^^ constant.language.boolean.true.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
                while (i < 10): i++: end while
               '                         ^^^^^ keyword.control.brs - entity.name.function.brs
               '                     ^^^ keyword.control.brs - entity.name.function.brs
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors nested `while (` loops', async () => {
            await testGrammar(`
                while (a)
               '       ^ entity.name.variable.local.brs
               '^^^^^ keyword.control.brs - entity.name.function.brs
                    while (b)
               '           ^ entity.name.variable.local.brs
               '    ^^^^^ keyword.control.brs - entity.name.function.brs
                        doWork()
               '        ^^^^^^ entity.name.function.brs - keyword.control.brs
                    end while
               '        ^^^^^ keyword.control.brs - entity.name.function.brs
               '    ^^^ keyword.control.brs - entity.name.function.brs
                end while
               '    ^^^^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors `while (` inside a function', async () => {
            await testGrammar(`
                sub main()
               '    ^^^^ entity.name.function.brs
               '^^^ keyword.declaration.function.brs
                    while (m.count < 10)
               '                     ^^ constant.numeric.brs
               '             ^^^^^ variable.other.object.property.brs
               '           ^ keyword.other.this.brs
               '    ^^^^^ keyword.control.brs - entity.name.function.brs
                        m.count++
               '        ^ keyword.other.this.brs
                    end while
               '        ^^^^^ keyword.control.brs - entity.name.function.brs
               '    ^^^ keyword.control.brs - entity.name.function.brs
                end sub
               '^^^^^^^ keyword.declaration.function.brs
            `);
        });

        it('colors `while (` after `if (...) then` on the same line', async () => {
            await testGrammar(`
                if (x) then while (y)
               '                   ^ entity.name.variable.local.brs
               '            ^^^^^ keyword.control.brs - entity.name.function.brs
               '       ^^^^ keyword.control.brs - entity.name.function.brs
               '    ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
                doWork(z)
               '       ^ entity.name.variable.local.brs
               '^^^^^^ entity.name.function.brs - keyword.control.brs
            `);
        });

        it('colors `elseif(` and `elseif (`', async () => {
            await testGrammar(`
                elseif(x)
               '       ^ entity.name.variable.local.brs
               '^^^^^^ keyword.control.brs - entity.name.function.brs
                elseif (x) then
               '           ^^^^ keyword.control.brs - entity.name.function.brs
               '        ^ entity.name.variable.local.brs
               '^^^^^^ keyword.control.brs - entity.name.function.brs
                ELSEIF (x) THEN
               '           ^^^^ keyword.control.brs - entity.name.function.brs
               '        ^ entity.name.variable.local.brs
               '^^^^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('colors a full `if (`/`elseif (`/`else` block', async () => {
            await testGrammar(`
                if (a) then
               '       ^^^^ keyword.control.brs - entity.name.function.brs
               '    ^ entity.name.variable.local.brs
               '^^ keyword.control.brs - entity.name.function.brs
                    doA()
               '    ^^^ entity.name.function.brs - keyword.control.brs
                elseif (b) then
               '           ^^^^ keyword.control.brs - entity.name.function.brs
               '        ^ entity.name.variable.local.brs
               '^^^^^^ keyword.control.brs - entity.name.function.brs
                    doB()
               '    ^^^ entity.name.function.brs - keyword.control.brs
                else if (c) then
               '            ^^^^ keyword.control.brs - entity.name.function.brs
               '         ^ entity.name.variable.local.brs
               '^^^^^^^ keyword.control.brs - entity.name.function.brs
                    doC()
               '    ^^^ entity.name.function.brs - keyword.control.brs
                else
               '^^^^ keyword.control.brs - entity.name.function.brs
                    doD()
               '    ^^^ entity.name.function.brs - keyword.control.brs
                end if
               '    ^^ keyword.control.brs - entity.name.function.brs
               '^^^ keyword.control.brs - entity.name.function.brs
            `);
        });

        it('does not color `while (` inside a string', async () => {
            await testGrammar(`
                x = "while (true)"
               '    ^^^^^^^^^^^^^^ string.quoted.double.brs - keyword.control.brs entity.name.function.brs
               '^ entity.name.variable.local.brs
            `);
        });

        it('does not color `while (` inside a comment', async () => {
            await testGrammar(`
                x = 1 ' while (true)
               '      ^^^^^^^^^^^^^^ comment.line.apostrophe.brs - keyword.control.brs entity.name.function.brs
               '^ entity.name.variable.local.brs
                rem while (true)
               '^^^^^^^^^^^^^^^^ comment.line.rem.brs - keyword.control.brs entity.name.function.brs
            `);
        });

        it('still colors `while(` and `elseif(` as method calls after a dot', async () => {
            await testGrammar(`
                m.while(1)
               '  ^^^^^ entity.name.function.brs - keyword.control.brs
               '^ keyword.other.this.brs
                node.elseif(1)
               '     ^^^^^^ entity.name.function.brs - keyword.control.brs
               '^^^^ entity.name.variable.local.brs
                m.while (1)
               '  ^^^^^ entity.name.function.brs - keyword.control.brs
               '^ keyword.other.this.brs
            `);
        });

        it('still colors functions containing `while` or `elseif` as function calls', async () => {
            await testGrammar(`
                x = whileLoop(1)
               '    ^^^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = mywhile(1)
               '    ^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = endwhile(1)
               '    ^^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = elseifReady(1)
               '    ^^^^^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = myelseif(1)
               '    ^^^^^^^^ entity.name.function.brs - keyword.control.brs
                x = while_(1)
               '    ^^^^^^ entity.name.function.brs - keyword.control.brs
            `);
        });
    });
});

const registries = new Cache();
async function testGrammar(testCaseText: string) {
    testCaseText = `' SYNTAX TEST "source.brs"  +AllowMiddleLineAssertions` + testCaseText;
    const registry = registries.getOrAdd(brightscriptTmlanguagePath, () => {
        const registry = createRegistry([brightscriptTmlanguagePath]);
        return registry;
    });
    const testCase = parseGrammarTestCase(testCaseText);

    const result = await runGrammarTestCase(registry, testCase);
    if (result.length > 0) {
        const text = getErrorResultText('test.brs', testCase, result);
        throw new Error(`\nFound ${result.length} issues with grammar:\n${text}`);
    }
}
