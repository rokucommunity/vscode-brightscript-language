import { expect } from 'chai';
import type { Line } from './syntax-colorize';
import { Colorizer, findChanges, parseLineRange, renderPng, renderSvg } from './syntax-colorize';

describe('syntax-colorize', () => {
    const colorizer = new Colorizer();

    async function colorize(filePath: string, code: string) {
        const lines = await colorizer.colorize(filePath, code);
        return lines.map(line => line.filter(x => x.text.trim()).map(x => [x.text, x.foreground]));
    }

    function segment(text: string, options?: Partial<Line[0]>): Line[0] {
        return { text: text, foreground: '#D4D4D4', background: '#1E1E1E', italic: false, bold: false, underline: false, strikethrough: false, scopes: [], ...options };
    }

    function render(line: Line, options?: Partial<Parameters<typeof renderSvg>[1]>) {
        return renderSvg([line], { title: 'main.bs', foreground: '#D4D4D4', background: '#1E1E1E', ...options }).svg;
    }

    it('uses the Dark+ colors', async () => {
        expect(await colorize('main.bs', `name = "bob" 'comment\r\nprint 1\r\n`)).to.eql([
            [['name', '#9CDCFE'], ['=', '#D4D4D4'], ['"', '#CE9178'], ['bob', '#CE9178'], ['"', '#CE9178'], [`'comment`, '#6A9955']],
            [['print', '#C586C0'], ['1', '#B5CEA8']]
        ]);
    });

    it('colors brightscript inside of xml CDATA', async () => {
        const lines = await colorize('main.xml', `<script><![CDATA[\nprint 1\n]]></script>`);
        expect(lines[0]).to.deep.include(['script', '#569CD6']);
        expect(lines[1]).to.eql([['print', '#C586C0'], ['1', '#B5CEA8']]);
    });

    it('rejects files it has no grammar for', async () => {
        let error: Error;
        await colorizer.colorize('main.txt', '').catch(e => {
            error = e;
        });
        expect(error?.message).to.include(`no grammar for '.txt' files`);
    });

    it('finds visible changes and ignores the rest', () => {
        const before = [
            [segment('a b', { foreground: '#111111' }), segment(' ', { foreground: '#111111' }), segment('c', { scopes: ['one'] })]
        ];
        const after = [
            [segment('a b', { foreground: '#222222' }), segment(' ', { foreground: '#222222' }), segment('c', { scopes: ['two'] })]
        ];
        expect(
            findChanges(before, after).map(x => [x.line, x.column, x.text, x.before.foreground, x.after.foreground])
        ).to.eql([
            [1, 1, 'a b', '#111111', '#222222']
        ]);
    });

    it('escapes text and applies font styles', () => {
        const svg = render([segment('<&>', { bold: true, italic: true })]);
        expect(svg).to.match(/font-weight="bold" font-style="oblique" xml:space="preserve">&lt;&amp;&gt;<\/text>/);
    });

    it('expands tabs to the next tab stop', () => {
        const getX = (svg: string) => /x="([\d.]+)"[^>]*>z</.exec(svg)[1];
        expect(getX(render([segment('a\tz')]))).to.equal(getX(render([segment('a   '), segment('z')])));
    });

    it('underlines only the text that changed', () => {
        const getUnderlines = (svg: string) => [...svg.matchAll(/class="change" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].map(x => [Number(x[1]), Number(x[2])]);
        const line = [segment('\tab 🐶 cd')];
        //the tab is 4 columns wide, and the emoji is 2 columns (and 2 js characters)
        const [[firstX, firstWidth], [secondX, secondWidth]] = getUnderlines(render(line, {
            changes: [{ line: 1, column: 2, text: 'ab' }, { line: 1, column: 8, text: 'cd' }, { line: 2, column: 1, text: 'other line' }]
        }));
        const charWidth = firstWidth / 2;
        expect(secondWidth).to.equal(firstWidth);
        expect((secondX - firstX) / charWidth).to.be.closeTo(6, 0.01);
        expect(getUnderlines(render(line))).to.eql([]);
    });

    it('only renders the requested lines', () => {
        const lines = ['one', 'two', 'three'].map(x => [segment(x)]);
        const { svg } = renderSvg(lines, { title: '', foreground: '#D4D4D4', background: '#1E1E1E', range: { start: 2, end: 2 } });
        expect(svg).to.include('>two<').and.to.include('>2<');
        expect(svg).not.to.include('>one<');
        expect(svg).not.to.include('>three<');
    });

    it('renders a png', () => {
        const png = renderPng([[segment('hello')]], { title: 'main.bs', foreground: '#D4D4D4', background: '#1E1E1E' });
        expect(png.subarray(1, 4).toString()).to.equal('PNG');
    });

    it('parses line ranges', () => {
        expect(parseLineRange('3')).to.eql({ start: 3, end: 3 });
        expect(parseLineRange('3-10')).to.eql({ start: 3, end: 10 });
        for (const text of ['0', '5-2', 'abc', '1-']) {
            expect(() => parseLineRange(text), text).to.throw('Invalid line range');
        }
    });
});
