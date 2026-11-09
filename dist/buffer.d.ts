import { type Style } from './contract.ts';
export type ColorMode = 'truecolor' | '256' | '16' | 'none';
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** Styles as small integers, so cells compare fast and frames write each once. */
export declare class StylePool {
    readonly mode: ColorMode;
    private ids;
    private styles;
    private sgrs;
    constructor(mode?: ColorMode);
    intern(s: Style | undefined): number;
    /** The SGR that takes a terminal from anything to this style. */
    sgr(id: number): string;
}
export declare class ScreenBuffer {
    readonly cols: number;
    readonly rows: number;
    readonly ch: string[];
    readonly wd: Uint8Array;
    readonly st: Uint32Array;
    private clip;
    constructor(cols: number, rows: number);
    /** Run `fn` with writes limited to `r` ∩ the current clip. Nothing escapes it. */
    withClip(r: Rect, fn: () => void): void;
    get clipRect(): Rect;
    inClip(x: number, y: number): boolean;
    private setCell;
    /** One grapheme at x,y. A wide one that would be cut by the clip becomes a blank. Returns the next x. */
    putGrapheme(x: number, y: number, g: string, style: number): number;
    /** Text on one line; sanitized here too, so no path to the glass skips it. */
    put(x: number, y: number, text: string, style?: number): number;
    fill(r: Rect, ch: string, style?: number): void;
    /** The text of a row, for the checks. */
    rowText(y: number): string;
}
export interface Cursor {
    x: number;
    y: number;
}
/**
 * The bytes from `prev` to `next`: only cells that changed, cursor moved only
 * when the writes are not contiguous. `prev` null = paint everything from a
 * cleared screen. After any grapheme of several code points the position is
 * given again, so a terminal that measures it differently cannot shift the rest
 * of the row. Autowrap is off while we hold the terminal, so the last column
 * writes in place.
 */
export declare function renderDiff(prev: ScreenBuffer | null, next: ScreenBuffer, pool: StylePool): string;
