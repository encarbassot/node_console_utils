import type { InputEvent, Key } from './contract.ts';
/** A press, a release, a move or a wheel turn, in cells from the top left. Not in the module contract: modules never see it. */
export interface MouseInput {
    type: 'mouse';
    action: 'down' | 'up' | 'move' | 'wheel';
    /** 0 left, 1 middle, 2 right; on `wheel`, −1 up and 1 down. */
    button: number;
    x: number;
    y: number;
    shift: boolean;
    alt: boolean;
    ctrl: boolean;
    /** The `clickable` under it, set by App. */
    hit?: string;
}
/** A press and a release on the same `clickable`. */
export interface ClickInput {
    type: 'click';
    hit: string;
    x: number;
    y: number;
}
export type TuiEvent = InputEvent | MouseInput | ClickInput;
export declare class KeyDecoder {
    private readonly opts;
    private buf;
    private paste;
    private utf8;
    /** `mouse`: decode what a terminal sends once asked to report it. Otherwise it is swallowed. */
    constructor(opts?: {
        mouse?: boolean;
    });
    /** Something is waiting: the caller should call flush() soon if no more bytes come. */
    get pending(): boolean;
    push(chunk: Uint8Array | string): TuiEvent[];
    flush(): TuiEvent[];
    private drain;
    private readPaste;
    /** Decode what starts with ESC. false = incomplete: wait for more. */
    private readEscape;
    private fromCsi;
}
/** `key('c', { ctrl: true })`, for code and checks that speak in keys. */
export declare const makeKey: (name: string, mods?: Partial<Key>) => Key;
