// A few rows in the flow of the terminal, repainted in place, for a prompt: what
// scrolled above stays in the scrollback, and the region moves only by relative
// cursor steps. No alternate screen and no absolute positions. Only the rows that
// changed are written.
import { ScreenBuffer, StylePool } from "./buffer.js";
import { measure, paintNode } from "./view.js";
export class InlineRegion {
    term;
    prev = [];
    widths = [];
    row = 0;
    col = 0;
    wipe = false;
    pool;
    constructor(term) {
        this.term = term;
        this.pool = new StylePool(term.colorMode);
    }
    /** Paint `height` rows (at most what fits on screen). `paint` may set ctx.cursor. */
    draw(height, paint) {
        const { cols, rows } = this.term.size;
        const h = Math.max(1, Math.min(height, Math.max(1, rows - 1)));
        const buf = new ScreenBuffer(cols, h);
        const ctx = { buf, pool: this.pool, now: Date.now(), cursor: null, animated: false };
        paint(ctx);
        const lines = [];
        const widths = [];
        for (let y = 0; y < h; y++) {
            const [line, w] = this.rowBytes(buf, y);
            lines.push(line);
            widths.push(w);
        }
        let out = '\x1b[?2026h\x1b[?25l';
        if (this.row > 0)
            out += `\x1b[${this.row}A`;
        out += '\r';
        if (this.wipe)
            out += '\x1b[J';
        for (let y = 0; y < h; y++) {
            if (lines[y] !== this.prev[y])
                out += `${lines[y]}\x1b[K\r`;
            if (y < h - 1)
                out += '\n';
        }
        if (this.prev.length > h)
            out += '\n\x1b[J\x1b[A';
        const at = ctx.cursor ?? { x: 0, y: h - 1 };
        if (at.y < h - 1)
            out += `\x1b[${h - 1 - at.y}A`;
        if (at.x > 0)
            out += `\x1b[${at.x}C`;
        if (ctx.cursor)
            out += '\x1b[?25h';
        this.term.write(`${out}\x1b[?2026l`);
        this.prev = lines;
        this.widths = widths;
        this.row = at.y;
        this.col = at.x;
        this.wipe = false;
    }
    /** Paint a node at the height it asks for. */
    drawNode(node) {
        const { cols } = this.term.size;
        const h = measure(node, cols).h;
        this.draw(h, (ctx) => paintNode(node, { x: 0, y: 0, w: cols, h: Math.max(h, 1) }, ctx));
    }
    /** What is painted stays above, in the scrollback; the next draw starts below it. */
    commit() {
        const below = Math.max(0, this.prev.length - 1 - this.row);
        this.term.write(`${below ? `\x1b[${below}B` : ''}\r\n`);
        this.reset();
    }
    /** Remove what is painted. */
    clear() {
        this.term.write(`${this.row > 0 ? `\x1b[${this.row}A` : ''}\r\x1b[J`);
        this.reset();
    }
    /** The cursor is on a fresh line, whatever happened while someone else held the terminal. */
    reset() {
        this.prev = [];
        this.widths = [];
        this.row = 0;
        this.col = 0;
        this.wipe = false;
    }
    /**
     * The terminal changed width and rewrapped our rows: work out where the cursor
     * ended up, so the next draw starts at the top of what is ours and wipes it.
     */
    resized(cols) {
        let row = 0;
        for (let y = 0; y < this.row; y++)
            row += Math.max(1, Math.ceil((this.widths[y] ?? 0) / cols));
        this.row = row + Math.floor(this.col / Math.max(1, cols));
        this.prev = [];
        this.wipe = true;
    }
    /** A row as bytes, up to its last cell that shows anything, and its width in cells. */
    rowBytes(buf, y) {
        let end = buf.cols;
        while (end > 0) {
            const i = y * buf.cols + end - 1;
            if (buf.wd[i] === 0 || buf.ch[i] !== ' ' || buf.st[i] !== 0)
                break;
            end--;
        }
        let out = '';
        let style = 0;
        for (let x = 0; x < end; x++) {
            const i = y * buf.cols + x;
            if (buf.wd[i] === 0)
                continue;
            if (buf.st[i] !== style) {
                style = buf.st[i];
                out += this.pool.sgr(style);
            }
            const g = buf.ch[i];
            out += g;
            // As in renderDiff: a terminal may measure this differently; the rest of the row must not shift.
            if (g.length > 1 && !/^[\ud800-\udbff][\udc00-\udfff]$/.test(g))
                out += `\x1b[${x + buf.wd[i] + 1}G`;
        }
        if (style !== 0)
            out += '\x1b[0m';
        return [out, end];
    }
}
