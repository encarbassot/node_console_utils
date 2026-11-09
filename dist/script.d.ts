import { type Node } from './contract.ts';
import { type ColorMode } from './buffer.ts';
import type { TermIO } from './terminal.ts';
/** A node as plain bytes, once, wherever stdout goes. */
export declare function renderOnce(node: Node, cols: number, mode: ColorMode | 'plain'): string;
/** A deploy script's own headings become the steps: `==> x`, `→ x`, `▸ x`, `### x`. */
export declare const stepOf: (line: string) => string | null;
export interface RunDeps {
    io?: TermIO;
    log?: string;
}
/** The command, with a live panel: the step it is on, the ones done, its last lines. */
export declare function runPanel(title: string, cmd: string[], deps?: RunDeps): Promise<number>;
/** The whole command. Returns the exit code. */
export declare function runUi(argv: string[]): Promise<number>;
