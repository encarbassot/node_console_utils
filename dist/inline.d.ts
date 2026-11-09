import type { Node } from './contract.ts';
import { type PaintCtx } from './view.ts';
import type { Terminal } from './terminal.ts';
export declare class InlineRegion {
    private readonly term;
    private prev;
    private widths;
    private row;
    private col;
    private wipe;
    private readonly pool;
    constructor(term: Terminal);
    /** Paint `height` rows (at most what fits on screen). `paint` may set ctx.cursor. */
    draw(height: number, paint: (ctx: PaintCtx) => void): void;
    /** Paint a node at the height it asks for. */
    drawNode(node: Node): void;
    /** What is painted stays above, in the scrollback; the next draw starts below it. */
    commit(): void;
    /** Remove what is painted. */
    clear(): void;
    /** The cursor is on a fresh line, whatever happened while someone else held the terminal. */
    reset(): void;
    /**
     * The terminal changed width and rewrapped our rows: work out where the cursor
     * ended up, so the next draw starts at the top of what is ours and wipes it.
     */
    resized(cols: number): void;
    /** A row as bytes, up to its last cell that shows anything, and its width in cells. */
    private rowBytes;
}
