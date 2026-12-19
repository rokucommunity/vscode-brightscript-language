import { expect } from 'chai';
import { MjpegFrameParser } from './MjpegFrameParser';

function jpeg(...body: number[]) {
    return Buffer.from([0xFF, 0xD8, ...body, 0xFF, 0xD9]);
}

describe('MjpegFrameParser', () => {
    let frames: Buffer[];
    let parser: MjpegFrameParser;

    beforeEach(() => {
        frames = [];
        parser = new MjpegFrameParser((frame) => frames.push(frame));
    });

    it('emits a single complete frame', () => {
        parser.push(jpeg(1, 2, 3));
        expect(frames.map(x => [...x])).to.eql([[0xFF, 0xD8, 1, 2, 3, 0xFF, 0xD9]]);
    });

    it('emits several frames from one chunk', () => {
        parser.push(Buffer.concat([jpeg(1), jpeg(2), jpeg(3)]));
        expect(frames.map(x => x[2])).to.eql([1, 2, 3]);
    });

    it('reassembles a frame split across chunks, including inside the end marker', () => {
        const data = jpeg(1, 2, 3, 4);
        parser.push(data.subarray(0, 3));
        parser.push(data.subarray(3, data.length - 1));
        expect(frames).to.be.empty;
        parser.push(data.subarray(data.length - 1));
        expect(frames.map(x => [...x])).to.eql([[...data]]);
    });

    it('handles a start marker split across chunks', () => {
        const data = jpeg(9);
        parser.push(Buffer.from([0x00, 0xFF]));
        parser.push(data.subarray(1));
        expect(frames.map(x => [...x])).to.eql([[...data]]);
    });

    it('ignores stuffed FF bytes and other markers inside a frame', () => {
        const data = jpeg(0xFF, 0x00, 0xFF, 0xC0, 0xFF, 0xDA, 7);
        parser.push(data);
        expect(frames.map(x => [...x])).to.eql([[...data]]);
    });

    it('skips garbage before the first frame', () => {
        parser.push(Buffer.concat([Buffer.from([1, 2, 3]), jpeg(4)]));
        expect(frames.map(x => x[2])).to.eql([4]);
    });

    it('drops an oversized frame that never ends', () => {
        parser = new MjpegFrameParser((frame) => frames.push(frame), 10);
        parser.push(Buffer.from([0xFF, 0xD8, ...new Array(20).fill(1)]));
        parser.push(jpeg(5));
        expect(frames.map(x => x[2])).to.eql([5]);
    });

    it('emits copies that do not share memory with later chunks', () => {
        const chunk = Buffer.concat([jpeg(1), jpeg(2)]);
        parser.push(chunk);
        chunk.fill(0);
        expect(frames[0][2]).to.equal(1);
        expect(frames[1][2]).to.equal(2);
    });
});
