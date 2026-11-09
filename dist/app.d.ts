import type { Node, Size } from './contract.ts';
import type { TuiEvent } from './keys.ts';
import { Terminal, type TermIO } from './terminal.ts';
export interface Screen {
    view(size: Size): Node;
    onEvent?(ev: TuiEvent): void;
    /** Ctrl+C. Default: leave the app. */
    onInterrupt?(): void;
    /** Now on top (pushed, or the one above it left). */
    onShow?(): void;
    onHide?(): void;
}
export interface AppOptions {
    io?: TermIO;
    now?: () => number;
    /** Report the mouse: a screen gets `mouse` events and, on what it marked with `clickable`, `click`. */
    mouse?: 'click' | 'hover';
}
export declare class App<R = void> {
    readonly term: Terminal;
    private stack;
    private pool;
    private prev;
    private prevCursor;
    private scheduled;
    private animTimer;
    private done;
    private failed;
    private lending;
    private readonly now;
    private hits;
    private pressed;
    /** The `clickable` under the pointer. Needs `mouse: 'hover'`. */
    hover: string | undefined;
    constructor(opts?: AppOptions);
    get size(): Size;
    get top(): Screen | undefined;
    run(first: Screen): Promise<R>;
    push(s: Screen): void;
    pop(): void;
    /** Leave, with the terminal back as it was. */
    exit(value: R): void;
    /** Lend the terminal (for a screen still in Ink), and repaint when it comes back. */
    lend<T>(fn: () => Promise<T>): Promise<T>;
    /** Something changed: repaint soon. */
    invalidate(): void;
    private clearTimers;
    private hitAt;
    private onEvent;
    private fail;
    /** The current frame as a buffer. Exposed for the checks. */
    paint(): void;
}
