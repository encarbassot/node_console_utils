import type { TermIO } from './terminal.ts';
export interface FakeOptions {
    cols?: number;
    rows?: number;
    platform?: string;
    env?: Record<string, string | undefined>;
}
export declare class FakeTerminal {
    cols: number;
    rows: number;
    /** Every byte received, in order. */
    raw: string;
    unknown: string[];
    modes: Map<string, boolean>;
    altScreen: boolean;
    rawMode: boolean;
    cursor: {
        x: number;
        y: number;
    };
    /** Bytes of the last write, for diff assertions. */
    lastWrite: string;
    exits: number[];
    killed: string[];
    errors: string;
    /** Rows that scrolled off the top, as text. */
    scrollback: string[];
    private grid;
    private sgr;
    private currentSgr;
    private carry;
    private stdinEm;
    private stdoutEm;
    private procEm;
    readonly io: TermIO;
    constructor(opts?: FakeOptions);
    /** Bytes as the keyboard would send them (a string, or a Buffer to cut UTF-8 in two). */
    send(data: string | Uint8Array): void;
    press(...names: string[]): void;
    /** A left press and release on a cell, as a terminal in SGR mode reports it. */
    click(x: number, y: number): void;
    /** Where a text is on screen, first match: for checks that click on what they read. */
    find(s: string): {
        x: number;
        y: number;
    } | null;
    resize(cols: number, rows: number): void;
    signal(name: string, ...args: unknown[]): void;
    listeners(name: string): number;
    dataListeners(): number;
    /** Let timers and immediates run: the next paint is on the event loop. */
    settle(ms?: number): Promise<void>;
    line(y: number): string;
    screen(): string;
    cell(x: number, y: number): string;
    style(x: number, y: number): string;
    contains(s: string): boolean;
    /** Scrollback plus screen: everything still readable. */
    history(): string;
    mode(m: string): boolean;
    private reset;
    private consume;
    private csi;
    private print;
}
