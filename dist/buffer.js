// The screen as a grid of cells, and the bytes that turn one grid into another.
//
// A wide grapheme takes its cell plus a continuation (width 0) to its right. Any
// write over half of one blanks the other half, which is what a terminal would
// do anyway, so the grid never disagrees with the glass.
import { isColor, sanitizeText } from "./contract.js";
import { graphemes, graphemeWidth } from "./width.js";
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
function rgbOf(hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function to256(r, g, b) {
    if (r === g && g === b) {
        if (r < 8)
            return 16;
        if (r > 248)
            return 231;
        return 232 + Math.round((r - 8) / 247 * 24);
    }
    const c = (v) => Math.round(v / 255 * 5);
    return 16 + 36 * c(r) + 6 * c(g) + c(b);
}
function rgbOf256(n) {
    if (n < 16) {
        const base = [[0, 0, 0], [128, 0, 0], [0, 128, 0], [128, 128, 0], [0, 0, 128], [128, 0, 128], [0, 128, 128], [192, 192, 192],
            [128, 128, 128], [255, 0, 0], [0, 255, 0], [255, 255, 0], [0, 0, 255], [255, 0, 255], [0, 255, 255], [255, 255, 255]];
        return base[n];
    }
    if (n >= 232) {
        const v = 8 + (n - 232) * 10;
        return [v, v, v];
    }
    const i = n - 16;
    const c = (v) => (v === 0 ? 0 : 55 + v * 40);
    return [c(Math.floor(i / 36)), c(Math.floor(i / 6) % 6), c(i % 6)];
}
function to16(r, g, b) {
    const bright = Math.max(r, g, b) > 170 ? 8 : 0;
    const bits = (r > 90 ? 1 : 0) | (g > 90 ? 2 : 0) | (b > 90 ? 4 : 0);
    if (bits === 7 && !bright)
        return 7;
    if (bits === 0)
        return Math.max(r, g, b) > 50 ? 8 : 0;
    return bits + bright;
}
function colorSgr(c, bg, mode) {
    const named16 = (n) => String((bg ? (n < 8 ? 40 : 92) : (n < 8 ? 30 : 82)) + n);
    if (typeof c === 'string' && !c.startsWith('#')) {
        if (c === 'gray' || c === 'grey' || c === 'brightblack')
            return named16(8);
        const bright = c.startsWith('bright');
        const i = NAMES.indexOf(bright ? c.slice(6) : c);
        return named16(bright ? i + 8 : i);
    }
    const [r, g, b] = typeof c === 'number' ? rgbOf256(c) : rgbOf(c);
    if (mode === 'truecolor' && typeof c === 'string')
        return `${bg ? 48 : 38};2;${r};${g};${b}`;
    if (mode === 'truecolor' || mode === '256')
        return `${bg ? 48 : 38};5;${typeof c === 'number' ? c : to256(r, g, b)}`;
    return named16(to16(r, g, b));
}
/** Styles as small integers, so cells compare fast and frames write each once. */
export class StylePool {
    mode;
    ids = new Map();
    styles = [{}];
    sgrs = [];
    constructor(mode = 'truecolor') {
        this.mode = mode;
        this.ids.set('', 0);
    }
    intern(s) {
        if (!s)
            return 0;
        let key = '';
        if (s.fg !== undefined && isColor(s.fg))
            key += `f${s.fg}`;
        if (s.bg !== undefined && isColor(s.bg))
            key += `b${s.bg}`;
        if (s.bold)
            key += 'B';
        if (s.dim)
            key += 'D';
        if (s.italic)
            key += 'I';
        if (s.underline)
            key += 'U';
        if (s.inverse)
            key += 'R';
        let id = this.ids.get(key);
        if (id === undefined) {
            id = this.styles.length;
            this.ids.set(key, id);
            this.styles.push(s);
        }
        return id;
    }
    /** The SGR that takes a terminal from anything to this style. */
    sgr(id) {
        let v = this.sgrs[id];
        if (v !== undefined)
            return v;
        const s = this.styles[id];
        const parts = ['0'];
        if (s.bold)
            parts.push('1');
        if (s.dim)
            parts.push('2');
        if (s.italic)
            parts.push('3');
        if (s.underline)
            parts.push('4');
        if (s.inverse)
            parts.push('7');
        if (this.mode !== 'none') {
            if (s.fg !== undefined && isColor(s.fg))
                parts.push(colorSgr(s.fg, false, this.mode));
            if (s.bg !== undefined && isColor(s.bg))
                parts.push(colorSgr(s.bg, true, this.mode));
        }
        v = `\x1b[${parts.join(';')}m`;
        this.sgrs[id] = v;
        return v;
    }
}
export class ScreenBuffer {
    cols;
    rows;
    ch;
    wd;
    st;
    clip;
    constructor(cols, rows) {
        this.cols = cols;
        this.rows = rows;
        const n = cols * rows;
        this.ch = new Array(n).fill(' ');
        this.wd = new Uint8Array(n).fill(1);
        this.st = new Uint32Array(n);
        this.clip = { x: 0, y: 0, w: cols, h: rows };
    }
    /** Run `fn` with writes limited to `r` ∩ the current clip. Nothing escapes it. */
    withClip(r, fn) {
        const saved = this.clip;
        const x = Math.max(saved.x, r.x);
        const y = Math.max(saved.y, r.y);
        this.clip = {
            x, y,
            w: Math.max(0, Math.min(saved.x + saved.w, r.x + r.w) - x),
            h: Math.max(0, Math.min(saved.y + saved.h, r.y + r.h) - y),
        };
        try {
            fn();
        }
        finally {
            this.clip = saved;
        }
    }
    get clipRect() { return { ...this.clip }; }
    inClip(x, y) {
        const c = this.clip;
        return x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h;
    }
    setCell(x, y, ch, w, style) {
        const i = y * this.cols + x;
        if (this.wd[i] === 0 && x > 0) {
            this.ch[i - 1] = ' ';
            this.wd[i - 1] = 1;
        }
        if (this.wd[i] === 2 && x + 1 < this.cols) {
            this.ch[i + 1] = ' ';
            this.wd[i + 1] = 1;
        }
        this.ch[i] = ch;
        this.wd[i] = w;
        this.st[i] = style;
        if (w === 2) {
            if (this.wd[i + 1] === 2 && x + 2 < this.cols) {
                this.ch[i + 2] = ' ';
                this.wd[i + 2] = 1;
            }
            this.ch[i + 1] = '';
            this.wd[i + 1] = 0;
            this.st[i + 1] = style;
        }
    }
    /** One grapheme at x,y. A wide one that would be cut by the clip becomes a blank. Returns the next x. */
    putGrapheme(x, y, g, style) {
        const w = graphemeWidth(g);
        if (w === 0)
            return x;
        const cells = Math.min(w, 2);
        if (cells === 2 && this.inClip(x, y) && !this.inClip(x + 1, y)) {
            this.setCell(x, y, ' ', 1, style);
            return x + cells;
        }
        if (cells === 2 && !this.inClip(x, y) && this.inClip(x + 1, y)) {
            this.setCell(x + 1, y, ' ', 1, style);
            return x + cells;
        }
        if (this.inClip(x, y))
            this.setCell(x, y, g, cells, style);
        return x + cells;
    }
    /** Text on one line; sanitized here too, so no path to the glass skips it. */
    put(x, y, text, style = 0) {
        let at = x;
        for (const g of graphemes(sanitizeText(text))) {
            at = this.putGrapheme(at, y, g === '\t' || g === '\n' ? ' ' : g, style);
        }
        return at;
    }
    fill(r, ch, style = 0) {
        for (let y = r.y; y < r.y + r.h; y++)
            for (let x = r.x; x < r.x + r.w; x++)
                this.putGrapheme(x, y, ch, style);
    }
    /** The text of a row, for the checks. */
    rowText(y) {
        let s = '';
        for (let x = 0; x < this.cols; x++)
            s += this.ch[y * this.cols + x];
        return s;
    }
}
const cup = (x, y) => `\x1b[${y + 1};${x + 1}H`;
/**
 * The bytes from `prev` to `next`: only cells that changed, cursor moved only
 * when the writes are not contiguous. `prev` null = paint everything from a
 * cleared screen. After any grapheme of several code points the position is
 * given again, so a terminal that measures it differently cannot shift the rest
 * of the row. Autowrap is off while we hold the terminal, so the last column
 * writes in place.
 */
export function renderDiff(prev, next, pool) {
    const usable = prev && prev.cols === next.cols && prev.rows === next.rows ? prev : null;
    let out = usable ? '' : '\x1b[0m\x1b[2J';
    let cx = -1;
    let cy = -1;
    let cs = 0; // every frame ends back at the default style
    for (let y = 0; y < next.rows; y++) {
        for (let x = 0; x < next.cols; x++) {
            const i = y * next.cols + x;
            const w = next.wd[i];
            if (w === 0)
                continue;
            if (usable ? usable.ch[i] === next.ch[i] && usable.wd[i] === w && usable.st[i] === next.st[i] : next.ch[i] === ' ' && next.st[i] === 0)
                continue;
            if (cx !== x || cy !== y) {
                out += cup(x, y);
                cx = x;
                cy = y;
            }
            const s = next.st[i];
            if (s !== cs) {
                out += pool.sgr(s);
                cs = s;
            }
            const g = next.ch[i];
            out += g;
            cx = g.length > 1 && !/^[\ud800-\udbff][\udc00-\udfff]$/.test(g) ? -1 : cx + w;
        }
    }
    if (cs > 0)
        out += '\x1b[0m';
    return out;
}
