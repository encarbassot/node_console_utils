/** A name (`red`, `gray`, `brightcyan`…), `#rrggbb`, or a 256-palette index. */
export type Color = string | number;
export interface Style {
    fg?: Color;
    bg?: Color;
    bold?: boolean;
    dim?: boolean;
    italic?: boolean;
    underline?: boolean;
    inverse?: boolean;
}
export interface Span extends Style {
    text: string;
}
export interface Key {
    /** `up` `enter` `escape` `f5` `space` `backspace`… or the letter, lowercase. */
    name: string;
    /** What the key would type, when it types something. Any Unicode, one grapheme. */
    text?: string;
    ctrl: boolean;
    alt: boolean;
    shift: boolean;
    meta: boolean;
}
export type InputEvent = {
    type: 'key';
    key: Key;
} | {
    type: 'paste';
    text: string;
} | {
    type: 'resize';
    cols: number;
    rows: number;
};
export interface Size {
    cols: number;
    rows: number;
}
export interface Layout {
    /** Share of the space left over in the parent. */
    grow?: number;
    width?: number;
    height?: number;
}
export interface TextNode extends Style, Layout {
    t: 'text';
    text: string | Span[];
    /** `wrap` (default) folds at spaces; `truncate` keeps one line per line and ends in …. */
    overflow?: 'wrap' | 'truncate';
}
export interface BoxNode extends Layout {
    t: 'box';
    dir?: 'column' | 'row';
    gap?: number;
    padding?: number;
    paddingX?: number;
    paddingY?: number;
    border?: 'none' | 'single' | 'round' | 'double';
    borderColor?: Color;
    title?: string;
    children: Node[];
}
export interface ListItem {
    text: string | Span[];
    hint?: string;
}
export interface ListNode extends Layout {
    t: 'list';
    items: ListItem[];
    /** −1 = nothing selected. */
    cursor: number;
    focused?: boolean;
    color?: Color;
}
export interface InputNode extends Layout {
    t: 'input';
    label?: string;
    labelWidth?: number;
    value: string;
    /** Index into `value`. */
    cursor?: number;
    placeholder?: string;
    secret?: boolean;
    focused?: boolean;
}
export interface SelectNode extends Layout {
    t: 'select';
    label?: string;
    labelWidth?: number;
    options: string[];
    index: number;
    focused?: boolean;
}
/** Animated by the host: a screen does not need ticks for it. */
export interface SpinnerNode extends Layout {
    t: 'spinner';
    label?: string;
    color?: Color;
}
export interface StatusBarNode extends Layout {
    t: 'status';
    items: {
        key: string;
        label: string;
    }[];
    note?: string;
}
export interface SpacerNode extends Layout {
    t: 'spacer';
    size?: number;
}
/** `value` from 0 to 1; without it, a bar that says «working» and no more (the host animates it). */
export interface ProgressNode extends Layout {
    t: 'progress';
    value?: number;
    label?: string;
    color?: Color;
}
/** Boxes you move between with the arrows. They stack when they do not fit in a row. */
export interface ButtonsNode extends Layout {
    t: 'buttons';
    items: {
        label: string;
        hint?: string;
    }[];
    cursor: number;
    dir?: 'row' | 'column';
    focused?: boolean;
}
/**
 * A QR as modules: `data` is size×size of 0 and 1, by rows. The host paints it with its quiet zone.
 * `big`: a module per row, twice as wide. Takes four times the cells, and survives a terminal with
 * line spacing, where a gap between rows otherwise cuts through two modules.
 */
export interface QrNode extends Layout {
    t: 'qr';
    size: number;
    data: string;
    big?: boolean;
}
export type Node = TextNode | BoxNode | ListNode | InputNode | SelectNode | SpinnerNode | StatusBarNode | SpacerNode | ProgressNode | ButtonsNode | QrNode;
type TextOpts = Omit<TextNode, 't' | 'text'>;
type BoxOpts = Omit<BoxNode, 't' | 'children' | 'dir'>;
export declare const text: (value: string | Span[], opts?: TextOpts) => TextNode;
export declare const column: (children: (Node | null | undefined | false)[], opts?: BoxOpts) => BoxNode;
export declare const row: (children: (Node | null | undefined | false)[], opts?: BoxOpts) => BoxNode;
export declare const list: (opts: Omit<ListNode, "t" | "items" | "cursor"> & {
    items: (string | Span[] | ListItem)[];
    cursor?: number;
}) => ListNode;
export declare const input: (opts: Omit<InputNode, "t">) => InputNode;
export declare const select: (opts: Omit<SelectNode, "t">) => SelectNode;
export declare const spinner: (label?: string, opts?: Omit<SpinnerNode, "t" | "label">) => SpinnerNode;
export declare const statusBar: (items: {
    key: string;
    label: string;
}[], opts?: Omit<StatusBarNode, "t" | "items">) => StatusBarNode;
export declare const spacer: (size?: number) => SpacerNode;
export declare const progress: (opts?: Omit<ProgressNode, "t">) => ProgressNode;
export declare const buttons: (opts: Omit<ButtonsNode, "t" | "items" | "cursor"> & {
    items: (string | {
        label: string;
        hint?: string;
    })[];
    cursor?: number;
}) => ButtonsNode;
export declare const qr: (size: number, data: string, opts?: Omit<QrNode, "t" | "size" | "data">) => QrNode;
export interface InputState {
    value: string;
    cursor: number;
}
/** The next state of a text field for a key or a paste (the same object when it did not concern it). */
export declare function inputKey(s: InputState, ev: InputEvent, opts?: {
    maxLength?: number;
}): InputState;
/** The next cursor of a list. −1 («nothing yet») goes to the first item with either arrow. */
export declare function listKey(cursor: number, key: Key, count: number, page?: number): number;
/** The next index of a select: ←/→, and round again at the ends. */
export declare function selectKey(index: number, key: Key, count: number): number;
/** The next cursor of some buttons: any arrow or Tab, round at the ends. */
export declare function buttonsKey(cursor: number, key: Key, count: number): number;
export interface ScreenDef<S = unknown, C = unknown> {
    /** First state. May await `ctx`. */
    init?: (ctx: C, args: unknown) => S | Promise<S>;
    /** Next state from an event, or `exit()`. Omitted: Esc leaves. */
    update?: (state: S, event: InputEvent | {
        type: 'refresh';
    }, ctx: C) => S | ScreenExit | Promise<S | ScreenExit>;
    view: (state: S, size: Size) => Node;
    /** Ask for a `refresh` event this often while on screen (the host keeps it ≥ 250 ms). */
    refreshMs?: number;
}
declare const EXIT = "__muralink_cli_exit";
export interface ScreenExit {
    [EXIT]: true;
}
export declare const exit: () => ScreenExit;
/** What the host sends for each step. `state` is what the last step returned. */
export interface StepMsg {
    screen: string;
    event: InputEvent | {
        type: 'open';
        args?: unknown;
    } | {
        type: 'refresh';
    };
    state: unknown;
    size: Size;
}
export interface Step {
    state: unknown;
    view: Node | null;
    exit?: boolean;
    refreshMs?: number;
}
export interface ScreenModule<C = unknown> {
    screens: string[];
    step(msg: StepMsg, ctx: C): Promise<Step>;
}
export declare function defineScreens<C = any>(defs: Record<string, ScreenDef<any, C>>): ScreenModule<C>;
/**
 * The same screens as one action of a sandboxed module:
 *   defineModule({ actions: { cli: screenAction(screens) } })
 * Each step is one ordinary action call, with everything `ctx` brings and limits.
 */
export declare function screenAction<C>(mod: ScreenModule<C>): (ctx: C, params: Record<string, string | number | boolean | undefined>) => Promise<Step>;
/**
 * What a string may carry to a terminal: printable text, tabs and newlines. No
 * C0/C1 controls (so no escape sequence, ever) and no bidi overrides (so the
 * text cannot read differently from what it is).
 */
export declare function sanitizeText(s: string): string;
export declare const VIEW_LIMITS: {
    depth: number;
    nodes: number;
    textChars: number;
    stateChars: number;
};
export declare class CliViewError extends Error {
    constructor(message: string);
}
export declare function isColor(c: unknown): c is Color;
/**
 * The only authority on what a view may be. Rebuilds the tree from known fields:
 * an unknown type throws, an unknown field is dropped, every string comes out
 * sanitized and every number in range. Anything the host paints passed here.
 */
export declare function checkView(input: unknown): Node;
export type StepLine = {
    kind: 'step' | 'fail' | 'done' | 'detail';
    text: string;
};
/** What one line of output means. Nothing here is a failure of the parser: an unknown line is a detail. */
export declare function parseStepLine(raw: string): StepLine | null;
/** What a long process is given to say how it goes. It knows nothing about who draws it. */
export interface StepReporter {
    step(label: string): void;
    detail(text: string): void;
    fail(text: string): void;
    done(text: string): void;
}
/** Pass along lines someone else wrote (a script's output, a log being followed). */
export declare function reportLines(r: StepReporter, text: string): void;
/** A reporter that writes the lines: for an adapter or a server part, whose output a host reads. */
export declare function lineReporter(write: (line: string) => void): StepReporter;
export {};
