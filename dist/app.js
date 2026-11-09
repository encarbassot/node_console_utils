// A stack of screens on a Terminal: events go to the top one, and any change
// repaints the difference, at most once per turn of the event loop.
import { ScreenBuffer, StylePool, renderDiff } from "./buffer.js";
import { Terminal, processIO } from "./terminal.js";
import { SPINNER_MS, paintNode } from "./view.js";
export class App {
    term;
    stack = [];
    pool;
    prev = null;
    prevCursor = null;
    scheduled = false;
    animTimer = null;
    done = null;
    failed = null;
    lending = false;
    now;
    hits = [];
    pressed;
    /** The `clickable` under the pointer. Needs `mouse: 'hover'`. */
    hover;
    constructor(opts = {}) {
        this.now = opts.now ?? Date.now;
        this.term = new Terminal(opts.io ?? processIO(), {
            onEvent: (ev) => this.onEvent(ev),
            onInvalidate: () => { this.prev = null; this.prevCursor = null; this.invalidate(); },
            onFatal: () => this.clearTimers(),
        }, opts.mouse ? { mouse: opts.mouse } : {});
        this.pool = new StylePool(this.term.colorMode);
    }
    get size() { return this.term.size; }
    get top() { return this.stack[this.stack.length - 1]; }
    run(first) {
        this.term.start();
        this.push(first);
        return new Promise((resolve, reject) => { this.done = resolve; this.failed = reject; });
    }
    push(s) {
        this.top?.onHide?.();
        this.stack.push(s);
        s.onShow?.();
        this.invalidate();
    }
    pop() {
        this.stack.pop()?.onHide?.();
        this.top?.onShow?.();
        this.invalidate();
    }
    /** Leave, with the terminal back as it was. */
    exit(value) {
        this.clearTimers();
        for (const s of this.stack.splice(0).reverse())
            s.onHide?.();
        this.term.stop();
        this.done?.(value);
    }
    /** Lend the terminal (for a screen still in Ink), and repaint when it comes back. */
    async lend(fn) {
        this.clearTimers();
        this.lending = true;
        try {
            return await this.term.lend(fn);
        }
        finally {
            this.lending = false;
            this.invalidate();
        }
    }
    /** Something changed: repaint soon. */
    invalidate() {
        if (this.scheduled)
            return;
        this.scheduled = true;
        setImmediate(() => {
            this.scheduled = false;
            this.paint();
        });
    }
    clearTimers() {
        if (this.animTimer) {
            clearTimeout(this.animTimer);
            this.animTimer = null;
        }
    }
    hitAt(x, y) {
        // Painted last = on top.
        for (let i = this.hits.length - 1; i >= 0; i--) {
            const { id, rect: r } = this.hits[i];
            if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
                return id;
        }
        return undefined;
    }
    onEvent(ev) {
        const top = this.top;
        if (!top)
            return;
        try {
            if (ev.type === 'mouse') {
                const hit = this.hitAt(ev.x, ev.y);
                this.hover = hit;
                top.onEvent?.(hit ? { ...ev, hit } : ev);
                if (ev.action === 'down' && ev.button === 0)
                    this.pressed = hit;
                if (ev.action === 'up' && ev.button === 0) {
                    if (hit && hit === this.pressed && this.top === top)
                        top.onEvent?.({ type: 'click', hit, x: ev.x, y: ev.y });
                    this.pressed = undefined;
                }
            }
            else if (ev.type === 'key' && ev.key.ctrl && ev.key.name === 'c') {
                if (top.onInterrupt)
                    top.onInterrupt();
                else
                    this.exit(undefined);
            }
            else {
                top.onEvent?.(ev);
            }
        }
        catch (err) {
            this.fail(err);
        }
        this.invalidate();
    }
    fail(err) {
        this.clearTimers();
        this.term.stop();
        this.failed?.(err);
    }
    /** The current frame as a buffer. Exposed for the checks. */
    paint() {
        if (!this.term.isActive || this.lending)
            return;
        const top = this.top;
        if (!top)
            return;
        const { cols, rows } = this.term.size;
        const buf = new ScreenBuffer(cols, rows);
        const ctx = { buf, pool: this.pool, now: this.now(), cursor: null, animated: false, hits: [] };
        try {
            paintNode(top.view({ cols, rows }), { x: 0, y: 0, w: cols, h: rows }, ctx);
        }
        catch (err) {
            this.fail(err);
            return;
        }
        this.hits = ctx.hits;
        const body = renderDiff(this.prev, buf, this.pool);
        const moved = (ctx.cursor?.x !== this.prevCursor?.x) || (ctx.cursor?.y !== this.prevCursor?.y);
        if (body || moved) {
            // Synchronized output: a terminal that knows it shows the frame at once; the others ignore it.
            const hide = this.prevCursor ? '\x1b[?25l' : '';
            const show = ctx.cursor ? `\x1b[${ctx.cursor.y + 1};${ctx.cursor.x + 1}H\x1b[?25h` : '';
            this.term.write(`\x1b[?2026h${hide}${body}${show}\x1b[?2026l`);
        }
        this.prev = buf;
        this.prevCursor = ctx.cursor;
        this.clearTimers();
        if (ctx.animated)
            this.animTimer = setTimeout(() => this.invalidate(), SPINNER_MS);
    }
}
