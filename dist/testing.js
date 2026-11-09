// A terminal in memory: what a real one would show, cell by cell, for the bytes
// it received. Anything it does not understand is recorded in `unknown`, so a
// check can insist we only ever write what we meant to.
import { EventEmitter } from 'node:events';
import { graphemes, graphemeWidth } from "./width.js";
const KEYS = {
    up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', enter: '\r', escape: '\x1b', tab: '\t',
    backspace: '\x7f', space: ' ', home: '\x1b[H', end: '\x1b[F', delete: '\x1b[3~', 'ctrl+c': '\x03', 'ctrl+z': '\x1a',
};
export class FakeTerminal {
    cols;
    rows;
    /** Every byte received, in order. */
    raw = '';
    unknown = [];
    modes = new Map();
    altScreen = false;
    rawMode = false;
    cursor = { x: 0, y: 0 };
    /** Bytes of the last write, for diff assertions. */
    lastWrite = '';
    exits = [];
    killed = [];
    errors = '';
    /** Rows that scrolled off the top, as text. */
    scrollback = [];
    grid = [];
    sgr = [];
    currentSgr = '';
    carry = '';
    stdinEm = new EventEmitter();
    stdoutEm = new EventEmitter();
    procEm = new EventEmitter();
    io;
    constructor(opts = {}) {
        this.cols = opts.cols ?? 80;
        this.rows = opts.rows ?? 24;
        this.reset();
        const self = this;
        const proc = {
            platform: opts.platform ?? 'linux',
            pid: 4242,
            on: (ev, fn) => this.procEm.on(ev, fn),
            off: (ev, fn) => this.procEm.off(ev, fn),
            exit: (code) => { this.exits.push(code); return undefined; },
            kill: (_pid, sig) => { this.killed.push(sig); return true; },
        };
        this.io = {
            env: opts.env ?? { COLORTERM: 'truecolor' },
            proc,
            errorOut: (s) => { this.errors += s; },
            stdin: {
                isTTY: true,
                setRawMode: (on) => { this.rawMode = on; },
                on: (ev, fn) => this.stdinEm.on(ev, fn),
                off: (ev, fn) => this.stdinEm.off(ev, fn),
                resume: () => undefined,
                pause: () => undefined,
            },
            stdout: {
                isTTY: true,
                get columns() { return self.cols; },
                get rows() { return self.rows; },
                write: (s) => { this.consume(s); return true; },
                on: (ev, fn) => this.stdoutEm.on(ev, fn),
                off: (ev, fn) => this.stdoutEm.off(ev, fn),
            },
        };
    }
    // ── Driving it ──
    /** Bytes as the keyboard would send them (a string, or a Buffer to cut UTF-8 in two). */
    send(data) { this.stdinEm.emit('data', data); }
    press(...names) { for (const n of names)
        this.send(KEYS[n] ?? n); }
    /** A left press and release on a cell, as a terminal in SGR mode reports it. */
    click(x, y) { this.send(`\x1b[<0;${x + 1};${y + 1}M\x1b[<0;${x + 1};${y + 1}m`); }
    /** Where a text is on screen, first match: for checks that click on what they read. */
    find(s) {
        for (let y = 0; y < this.rows; y++) {
            const x = this.grid[y].join('').indexOf(s);
            if (x >= 0)
                return { x, y };
        }
        return null;
    }
    resize(cols, rows) {
        this.cols = cols;
        this.rows = rows;
        this.reset(); // a real terminal reflows: assume nothing survives
        this.stdoutEm.emit('resize');
    }
    signal(name, ...args) { this.procEm.emit(name, ...args); }
    listeners(name) { return this.procEm.listenerCount(name); }
    dataListeners() { return this.stdinEm.listenerCount('data'); }
    /** Let timers and immediates run: the next paint is on the event loop. */
    async settle(ms = 5) {
        await new Promise((r) => setTimeout(r, ms));
        await new Promise((r) => setImmediate(r));
    }
    // ── Reading it ──
    line(y) { return this.grid[y].join('').replace(/\s+$/, ''); }
    screen() { return this.grid.map((r) => r.join('').replace(/\s+$/, '')).join('\n').replace(/\n+$/, ''); }
    cell(x, y) { return this.grid[y][x]; }
    style(x, y) { return this.sgr[y][x]; }
    contains(s) { return this.screen().includes(s); }
    /** Scrollback plus screen: everything still readable. */
    history() { return [...this.scrollback, this.screen()].join('\n'); }
    mode(m) { return this.modes.get(m) === true; }
    // ── The emulator ──
    reset() {
        this.grid = Array.from({ length: this.rows }, () => new Array(this.cols).fill(' '));
        this.sgr = Array.from({ length: this.rows }, () => new Array(this.cols).fill(''));
    }
    consume(s) {
        this.raw += s;
        this.lastWrite = s;
        let b = this.carry + s;
        this.carry = '';
        while (b.length) {
            if (b[0] === '\x1b') {
                const csi = /^\x1b\[([?0-9;]*)([ -/]*)([@-~])/.exec(b);
                if (!csi) {
                    this.unknown.push(b.slice(0, 8));
                    b = b.slice(1);
                    continue;
                }
                this.csi(csi[1], csi[3], csi[0]);
                b = b.slice(csi[0].length);
                continue;
            }
            const next = b.indexOf('\x1b');
            const chunk = next < 0 ? b : b.slice(0, next);
            for (const g of graphemes(chunk))
                this.print(g);
            b = next < 0 ? '' : b.slice(next);
        }
    }
    csi(p, final, whole) {
        const n = Number(p) || 1;
        if (final === 'A')
            this.cursor = { x: this.cursor.x, y: Math.max(0, this.cursor.y - n) };
        else if (final === 'B')
            this.cursor = { x: this.cursor.x, y: Math.min(this.rows - 1, this.cursor.y + n) };
        else if (final === 'C')
            this.cursor = { x: Math.min(this.cols - 1, this.cursor.x + n), y: this.cursor.y };
        else if (final === 'D')
            this.cursor = { x: Math.max(0, this.cursor.x - n), y: this.cursor.y };
        else if (final === 'G')
            this.cursor = { x: Math.min(this.cols - 1, n - 1), y: this.cursor.y };
        else if (final === 'K' && p === '') {
            for (let x = Math.min(this.cursor.x, this.cols); x < this.cols; x++) {
                this.grid[this.cursor.y][x] = ' ';
                this.sgr[this.cursor.y][x] = '';
            }
        }
        else if (final === 'J' && p === '') {
            for (let x = this.cursor.x; x < this.cols; x++) {
                this.grid[this.cursor.y][x] = ' ';
                this.sgr[this.cursor.y][x] = '';
            }
            for (let y = this.cursor.y + 1; y < this.rows; y++) {
                this.grid[y].fill(' ');
                this.sgr[y].fill('');
            }
        }
        else if (final === 'H') {
            const [y = 1, x = 1] = p.split(';').map((v) => Number(v) || 1);
            this.cursor = { x: x - 1, y: y - 1 };
        }
        else if (final === 'J' && p === '2') {
            this.reset();
        }
        else if (final === 'm') {
            this.currentSgr = p === '0' || p === '' ? '' : p.replace(/^0;/, '');
        }
        else if ((final === 'h' || final === 'l') && p.startsWith('?')) {
            const on = final === 'h';
            if (p === '?1049') {
                this.altScreen = on;
                if (on)
                    this.reset();
            }
            this.modes.set(p.slice(1), on);
        }
        else {
            this.unknown.push(whole);
        }
    }
    print(g) {
        if (g === '\r' || g === '\n' || g === '\r\n') {
            if (g !== '\n')
                this.cursor = { x: 0, y: this.cursor.y };
            if (g !== '\r') {
                if (this.cursor.y === this.rows - 1) {
                    this.scrollback.push(this.grid.shift().join('').replace(/\s+$/, ''));
                    this.sgr.shift();
                    this.grid.push(new Array(this.cols).fill(' '));
                    this.sgr.push(new Array(this.cols).fill(''));
                }
                else {
                    this.cursor = { x: this.cursor.x, y: this.cursor.y + 1 };
                }
            }
            return;
        }
        for (const ch of g) {
            const code = ch.codePointAt(0);
            if (code < 0x20 || (code >= 0x7f && code < 0xa0)) {
                this.unknown.push(`control:${code}`);
                return;
            }
        }
        const w = Math.min(graphemeWidth(g), 2);
        const { x, y } = this.cursor;
        if (y < this.rows && x < this.cols) {
            const row = this.grid[y];
            // Writing over half of a wide glyph blanks the other half, as real terminals do.
            if (row[x] === '' && x > 0)
                row[x - 1] = ' ';
            if (x + 1 < this.cols && row[x + 1] === '' && w === 1)
                row[x + 1] = ' ';
            row[x] = g;
            this.sgr[y][x] = this.currentSgr;
            if (w === 2 && x + 1 < this.cols) {
                row[x + 1] = '';
                this.sgr[y][x + 1] = this.currentSgr;
            }
        }
        this.cursor = { x: Math.min(x + w, this.cols), y };
    }
}
