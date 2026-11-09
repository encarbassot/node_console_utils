import type { Size } from './contract.ts';
import { type TuiEvent } from './keys.ts';
import type { ColorMode } from './buffer.ts';
export declare const ENTER = "\u001B[?1049h\u001B[?25l\u001B[?7l\u001B[?2004h\u001B[2J\u001B[H";
export declare const RELEASE = "\u001B[0m\u001B[?2004l\u001B[?7h\u001B[?25h\u001B[?1003l\u001B[?1000l\u001B[?1006l";
export declare const LEAVE = "\u001B[0m\u001B[?2004l\u001B[?7h\u001B[?25h\u001B[?1003l\u001B[?1000l\u001B[?1006l\u001B[?1049l";
/** Same as LEAVE as bytes for anyone who cleans up after us without importing this. */
export declare const RESTORE_SEQUENCE = "\u001B[0m\u001B[?2004l\u001B[?7h\u001B[?25h\u001B[?1003l\u001B[?1000l\u001B[?1006l\u001B[?1049l";
export interface InStream {
    isTTY?: boolean;
    setRawMode?(on: boolean): unknown;
    on(ev: 'data', fn: (chunk: Uint8Array | string) => void): unknown;
    off(ev: 'data', fn: (chunk: Uint8Array | string) => void): unknown;
    resume(): unknown;
    pause(): unknown;
    /** Ink leaves stdin unref'd when it lets go. */
    ref?(): unknown;
}
export interface OutStream {
    isTTY?: boolean;
    columns?: number;
    rows?: number;
    write(s: string): unknown;
    on(ev: 'resize', fn: () => void): unknown;
    off(ev: 'resize', fn: () => void): unknown;
}
/** The bit of `process` we use. */
export interface ProcLike {
    platform: string;
    pid: number;
    on(ev: string, fn: (...a: unknown[]) => void): unknown;
    off(ev: string, fn: (...a: unknown[]) => void): unknown;
    exit(code: number): unknown;
    kill(pid: number, sig: string): unknown;
}
export interface TermIO {
    stdin: InStream;
    stdout: OutStream;
    env: Record<string, string | undefined>;
    proc: ProcLike;
    /** A write that is done when it returns; on Windows a TTY write is not, and an exit handler has no later. */
    writeNow?: (s: string) => void;
    /** Where a fatal error's text goes, after the terminal is back. */
    errorOut?: (s: string) => void;
}
export declare function processIO(): TermIO;
export declare function detectColorMode(env: Record<string, string | undefined>): ColorMode;
export interface TerminalHooks {
    onEvent(ev: TuiEvent): void;
    /** The screen's contents are gone (resize, back from the shell or a hand-off): paint it all. */
    onInvalidate(): void;
    /** Ending by a signal or a fatal error, terminal already restored, about to exit. */
    onFatal?(): void;
}
export interface TerminalOptions {
    /**
     * Stay in the normal screen, in the flow of the scrollback, cursor visible: for
     * a prompt that paints a few rows (InlineRegion), not a full-screen app. A lend
     * is then to a child in a cooked terminal: Ctrl+C is the child's, not ours.
     */
    inline?: boolean;
    /** Ask the terminal to report the mouse: presses and releases, or `hover` for every move too. */
    mouse?: 'click' | 'hover';
}
export declare class Terminal {
    private readonly io;
    private readonly hooks;
    readonly colorMode: ColorMode;
    private active;
    private guarded;
    private decoder;
    private escTimer;
    private listeners;
    private savedConsole;
    private lent;
    private waiting;
    /** What console.* said while we held the screen. Shown after a fatal error; otherwise it would have ruined a frame. */
    readonly captured: string[];
    private readonly inline;
    private readonly mouse;
    constructor(io: TermIO, hooks: TerminalHooks, opts?: TerminalOptions);
    get isActive(): boolean;
    get size(): Size;
    write(s: string): void;
    /** Take the terminal. */
    start(): void;
    /** Give it back for good. Safe to call any number of times, from anywhere. */
    stop(): void;
    /** Undo everything on the terminal, now. */
    restore(): void;
    /**
     * Lend the terminal to someone else (Ink) inside our alternate screen, so its
     * frames do not land in the scrollback: raw mode, keys and console are theirs.
     */
    lend<T>(fn: () => Promise<T>): Promise<T>;
    private acquire;
    private release;
    private writeRaw;
    private onData;
    private dispatch;
    private onResize;
    /** Ctrl+Z: terminal back, stop ourselves; SIGCONT brings us back to here. */
    private toShell;
    private trapConsole;
    private freeConsole;
    private listen;
    private installGuards;
    private removeGuards;
}
