// Holding the terminal, and giving it back in every way a process can end.
//
// While active: alternate screen, raw mode, cursor hidden, autowrap off,
// bracketed paste on. restore() undoes exactly that and is idempotent. It runs on
// normal exit, on a signal, on an uncaught error and on an unhandled rejection;
// only SIGKILL escapes it, and for that the bin's parent process cleans up
// (in Muralink: packages/orchester/bin/_tsx.mjs).
//
// Everything outside is injected (TermIO), so the checks run the whole thing
// against a fake terminal, including Windows' lack of signals.
import { writeSync } from 'node:fs';
import { KeyDecoder } from "./keys.js";
export const ENTER = '\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[?2004h\x1b[2J\x1b[H';
const MOUSE_OFF = '\x1b[?1003l\x1b[?1000l\x1b[?1006l';
export const RELEASE = `\x1b[0m\x1b[?2004l\x1b[?7h\x1b[?25h${MOUSE_OFF}`;
export const LEAVE = `${RELEASE}\x1b[?1049l`;
/** Same as LEAVE as bytes for anyone who cleans up after us without importing this. */
export const RESTORE_SEQUENCE = LEAVE;
const ESC_TIMEOUT_MS = 50;
export function processIO() {
    return {
        stdin: process.stdin,
        stdout: process.stdout,
        env: process.env,
        proc: process,
        writeNow: (s) => {
            try {
                writeSync(1, s);
            }
            catch {
                process.stdout.write(s);
            }
        },
        errorOut: (s) => { process.stderr.write(s); },
    };
}
export function detectColorMode(env) {
    if (env['NO_COLOR'] || env['TERM'] === 'dumb')
        return 'none';
    const force = env['FORCE_COLOR'];
    if (force === '0')
        return 'none';
    if (force === '3' || /truecolor|24bit/i.test(env['COLORTERM'] ?? '') || env['WT_SESSION'] || env['TERM_PROGRAM'] === 'vscode' || env['TERM_PROGRAM'] === 'iTerm.app')
        return 'truecolor';
    if (force === '2' || /256/.test(env['TERM'] ?? ''))
        return '256';
    return '16';
}
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'];
export class Terminal {
    io;
    hooks;
    colorMode;
    active = false;
    guarded = false;
    decoder;
    escTimer = null;
    listeners = [];
    savedConsole = null;
    lent = false;
    waiting = null;
    /** What console.* said while we held the screen. Shown after a fatal error; otherwise it would have ruined a frame. */
    captured = [];
    inline;
    mouse;
    constructor(io, hooks, opts = {}) {
        this.io = io;
        this.hooks = hooks;
        this.inline = opts.inline === true;
        this.mouse = opts.mouse;
        this.decoder = new KeyDecoder({ mouse: Boolean(opts.mouse) });
        this.colorMode = detectColorMode(io.env);
    }
    get isActive() { return this.active; }
    get size() {
        return { cols: Math.max(1, this.io.stdout.columns || 80), rows: Math.max(1, this.io.stdout.rows || 24) };
    }
    write(s) {
        if (s)
            this.io.stdout.write(s);
    }
    /** Take the terminal. */
    start() {
        if (!this.guarded)
            this.installGuards();
        this.acquire(true);
    }
    /** Give it back for good. Safe to call any number of times, from anywhere. */
    stop() {
        this.restore();
        this.removeGuards();
    }
    /** Undo everything on the terminal, now. */
    restore() {
        if (!this.active)
            return;
        this.release(true);
    }
    /**
     * Lend the terminal to someone else (Ink) inside our alternate screen, so its
     * frames do not land in the scrollback: raw mode, keys and console are theirs.
     */
    async lend(fn) {
        this.lent = true;
        this.release(false);
        if (!this.inline)
            this.io.stdout.write('\x1b[2J\x1b[H');
        try {
            return await fn();
        }
        finally {
            this.lent = false;
            this.acquire(false);
            this.hooks.onInvalidate();
        }
    }
    acquire(screen) {
        this.active = true;
        if (this.inline)
            this.writeRaw('\x1b[?7l\x1b[?2004h');
        else
            this.writeRaw(screen ? ENTER : '\x1b[0m\x1b[?25l\x1b[?7l\x1b[?2004h\x1b[2J\x1b[H');
        if (this.mouse)
            this.writeRaw(this.mouse === 'hover' ? '\x1b[?1003h\x1b[?1006h' : '\x1b[?1000h\x1b[?1006h');
        this.trapConsole();
        this.io.stdin.setRawMode?.(true);
        this.decoder = new KeyDecoder({ mouse: Boolean(this.mouse) });
        this.io.stdin.on('data', this.onData);
        this.io.stdin.ref?.();
        this.io.stdin.resume();
        this.io.stdout.on('resize', this.onResize);
    }
    release(screen) {
        this.active = false;
        if (this.escTimer) {
            clearTimeout(this.escTimer);
            this.escTimer = null;
        }
        this.io.stdout.off('resize', this.onResize);
        this.io.stdin.off('data', this.onData);
        this.io.stdin.pause();
        try {
            this.io.stdin.setRawMode?.(false);
        }
        catch { /* the terminal is already gone */ }
        this.writeRaw(screen && !this.inline ? LEAVE : RELEASE);
        this.freeConsole();
    }
    writeRaw(s) {
        if (this.io.writeNow)
            this.io.writeNow(s);
        else
            this.io.stdout.write(s);
    }
    onData = (chunk) => {
        if (this.escTimer) {
            clearTimeout(this.escTimer);
            this.escTimer = null;
        }
        for (const ev of this.decoder.push(chunk))
            this.dispatch(ev);
        if (this.decoder.pending) {
            this.escTimer = setTimeout(() => {
                this.escTimer = null;
                for (const ev of this.decoder.flush())
                    this.dispatch(ev);
            }, ESC_TIMEOUT_MS);
        }
    };
    dispatch(ev) {
        // Ctrl+Z belongs to the terminal, like in a cooked shell; no screen can eat it.
        if (ev.type === 'key' && ev.key.ctrl && ev.key.name === 'z' && this.io.proc.platform !== 'win32') {
            this.toShell();
            return;
        }
        this.hooks.onEvent(ev);
    }
    onResize = () => {
        const s = this.size;
        this.hooks.onEvent({ type: 'resize', cols: s.cols, rows: s.rows });
        this.hooks.onInvalidate();
    };
    /** Ctrl+Z: terminal back, stop ourselves; SIGCONT brings us back to here. */
    toShell() {
        if (!this.active && !this.lent)
            return;
        if (this.active)
            this.release(true);
        // With stdin paused nothing else may hold the event loop: without this we
        // would come back from `fg` only to exit.
        this.waiting ??= setInterval(() => { }, 1 << 30);
        // 0 = the whole process group: the bin's parent process too, or the shell
        // that launched us would keep waiting for it and never get the terminal back.
        this.io.proc.kill(0, 'SIGSTOP');
    }
    trapConsole() {
        if (this.savedConsole)
            return;
        const saved = {};
        const target = console;
        for (const m of CONSOLE_METHODS) {
            saved[m] = target[m];
            target[m] = (...args) => {
                this.captured.push(args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.stack ?? a.message : safeJson(a))).join(' '));
                if (this.captured.length > 500)
                    this.captured.shift();
            };
        }
        this.savedConsole = saved;
    }
    freeConsole() {
        if (!this.savedConsole)
            return;
        const target = console;
        for (const m of CONSOLE_METHODS)
            target[m] = this.savedConsole[m];
        this.savedConsole = null;
    }
    listen(ev, fn) {
        this.io.proc.on(ev, fn);
        this.listeners.push([ev, fn]);
    }
    installGuards() {
        this.guarded = true;
        const win = this.io.proc.platform === 'win32';
        this.listen('exit', () => this.restore());
        const fatal = (err) => {
            this.restore();
            this.hooks.onFatal?.();
            if (this.captured.length)
                this.io.errorOut?.(`${this.captured.join('\n')}\n`);
            const text = err instanceof Error ? err.stack ?? err.message : String(err);
            this.io.errorOut?.(`${text}\n`);
            this.io.proc.exit(1);
        };
        this.listen('uncaughtException', fatal);
        this.listen('unhandledRejection', fatal);
        const codes = win ? { SIGINT: 2, SIGTERM: 15, SIGBREAK: 21 } : { SIGINT: 2, SIGTERM: 15, SIGHUP: 1 };
        for (const [sig, n] of Object.entries(codes)) {
            this.listen(sig, () => {
                if (sig === 'SIGINT' && this.inline && this.lent)
                    return; // Ctrl+C to the child, in the same group
                this.restore();
                this.hooks.onFatal?.();
                this.io.proc.exit(128 + n);
            });
        }
        if (!win) {
            this.listen('SIGTSTP', () => this.toShell());
            this.listen('SIGCONT', () => {
                if (this.waiting) {
                    clearInterval(this.waiting);
                    this.waiting = null;
                }
                if (this.active || this.lent || !this.guarded)
                    return;
                this.acquire(true);
                this.hooks.onInvalidate();
            });
        }
    }
    removeGuards() {
        if (this.waiting) {
            clearInterval(this.waiting);
            this.waiting = null;
        }
        for (const [ev, fn] of this.listeners)
            this.io.proc.off(ev, fn);
        this.listeners = [];
        this.guarded = false;
    }
}
function safeJson(v) {
    try {
        return JSON.stringify(v) ?? String(v);
    }
    catch {
        return String(v);
    }
}
