import type { InputEvent, Node, Size } from './contract.ts';
import { type TermIO } from './terminal.ts';
/** The terminal itself, whatever stdin and stdout are piped to. null = there is none. */
export declare function ttyIO(): TermIO | null;
export interface PromptScreen<T> {
    view(size: Size, now: number): Node;
    /** `finish` ends the screen with that answer. Ctrl+C always ends it with null. */
    onEvent?(ev: InputEvent, finish: (value: T) => void): void;
    /** Called once on showing it; may finish by itself, and returns what to undo on leaving. */
    onShow?(finish: (value: T) => void, redraw: () => void): (() => void) | void;
    /** What stays in the scrollback for this answer. Nothing: the screen leaves no trace. */
    summary?(value: T | null): Node | null;
}
export declare class Prompts {
    private readonly term;
    private readonly region;
    private current;
    private started;
    private resized;
    constructor(io?: TermIO);
    get size(): Size;
    private start;
    /** Back to how the terminal was. Safe to call twice. */
    stop(): void;
    /** A line (or any node) above whatever comes next. */
    note(node: Node): void;
    screen<T>(s: PromptScreen<T>): Promise<T | null>;
    /** A text. null = cancelled (Esc, Ctrl+C). */
    input(o: {
        label: string;
        value?: string;
        placeholder?: string;
        secret?: boolean;
        hint?: string;
        check?: (v: string) => string | null;
        empty?: boolean;
    }): Promise<string | null>;
    /** One of these, in boxes or as a list. The index, or null. */
    choose(o: {
        title?: string;
        items: (string | {
            label: string;
            hint?: string;
        })[];
        cursor?: number;
        list?: boolean;
        keepAnswer?: boolean;
    }): Promise<number | null>;
    /** Yes or no. null = cancelled. */
    confirm(question: string, opts?: {
        yes?: string;
        no?: string;
        defaultNo?: boolean;
    }): Promise<boolean | null>;
}
export declare const blank: () => Node;
