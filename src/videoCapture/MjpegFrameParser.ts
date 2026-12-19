/**
 * Splits a stream of concatenated JPEG images (ffmpeg's `-c:v mjpeg -f image2pipe` output) into
 * individual frames.
 *
 * A frame starts at an SOI marker (FF D8) and ends at the first EOI marker (FF D9) after it. That
 * rule is safe for ffmpeg's encoder output: inside entropy-coded data every literal FF byte is
 * stuffed as FF 00, so FF D9 cannot appear mid-frame, and ffmpeg does not embed EXIF thumbnails
 * (the one place a nested EOI could otherwise show up).
 */
export class MjpegFrameParser {
    constructor(
        private onFrame: (frame: Buffer) => void,
        /**
         * Discard everything buffered if a frame grows past this many bytes without an end
         * marker, so a corrupt stream can't grow memory without bound
         */
        private maxFrameBytes = 32 * 1024 * 1024
    ) { }

    private buffer = Buffer.alloc(0);

    /**
     * Index where the next end-marker search resumes, so each chunk only rescans the last byte of
     * the previous one (an FF D9 split across two chunks) instead of the whole partial frame
     */
    private searchFrom = 0;

    public push(chunk: Buffer) {
        this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

        while (this.buffer.length > 0) {
            const start = this.findMarker(0xD8, 0);
            if (start < 0) {
                //no frame start anywhere: keep only a trailing FF in case its D8 is in the next chunk
                this.buffer = this.buffer[this.buffer.length - 1] === 0xFF ? this.buffer.subarray(this.buffer.length - 1) : Buffer.alloc(0);
                this.searchFrom = 0;
                return;
            }
            if (start > 0) {
                this.buffer = this.buffer.subarray(start);
                this.searchFrom = 0;
            }

            const end = this.findMarker(0xD9, Math.max(2, this.searchFrom));
            if (end < 0) {
                if (this.buffer.length > this.maxFrameBytes) {
                    this.buffer = Buffer.alloc(0);
                    this.searchFrom = 0;
                } else {
                    this.searchFrom = Math.max(2, this.buffer.length - 1);
                }
                return;
            }

            //copy so the emitted frame doesn't pin the (possibly much larger) concat buffer
            this.onFrame(Buffer.from(this.buffer.subarray(0, end + 2)));
            this.buffer = this.buffer.subarray(end + 2);
            this.searchFrom = 0;
        }
    }

    public reset() {
        this.buffer = Buffer.alloc(0);
        this.searchFrom = 0;
    }

    /**
     * Index of the first FF byte followed by `secondByte`, at or after `from`, or -1
     */
    private findMarker(secondByte: number, from: number) {
        let index = from;
        while (index < this.buffer.length - 1) {
            index = this.buffer.indexOf(0xFF, index);
            if (index < 0 || index >= this.buffer.length - 1) {
                return -1;
            }
            if (this.buffer[index + 1] === secondByte) {
                return index;
            }
            index++;
        }
        return -1;
    }
}
