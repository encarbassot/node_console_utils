import type { Node } from './contract.ts';
import { ScreenBuffer, StylePool, type Cursor, type Rect } from './buffer.ts';
export declare const SPINNER_FRAMES: string[];
export declare const SPINNER_MS = 90;
export interface PaintCtx {
    buf: ScreenBuffer;
    pool: StylePool;
    now: number;
    cursor: Cursor | null;
    /** A spinner was painted: the app keeps frames coming. */
    animated: boolean;
    /** Where each `clickable` landed, if someone is collecting them. */
    hits?: {
        id: string;
        rect: Rect;
    }[];
}
/**
 * Marks a node as something the mouse can press: App sends `{ type: 'click', hit: id }`.
 * Outside the module contract on purpose: checkView rebuilds a module's view from known
 * fields, so a module's nodes never carry it.
 */
export declare function clickable<T extends Node>(id: string, node: T): T;
export interface Measured {
    w: number;
    h: number;
}
export declare function measure(n: Node, maxW: number): Measured;
export declare function paintNode(n: Node, rect: Rect, ctx: PaintCtx): void;
