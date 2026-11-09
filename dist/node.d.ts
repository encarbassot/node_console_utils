import { type SpawnOptions } from 'node:child_process';
import { lineReporter, reportLines, type StepReporter } from './contract.ts';
import { canDrawSteps } from './steps.ts';
export { canDrawSteps, lineReporter, reportLines, type StepReporter };
export { parseStepLine, type StepLine } from './contract.ts';
export interface AdapterOptions {
    /** Names the timings (the bar of the next run) and the log. By default, the title in kebab-case. */
    name?: string;
    /** Where timings and logs go. By default ~/.cache/muralink/steps. */
    dir?: string;
}
export declare const slug: (s: string) => string;
/** The work of a script, watched: the view for a person, `▸ ✗ ✓` lines for anything else. */
export declare function steps<T>(title: string, work: (r: StepReporter) => Promise<T>, o?: AdapterOptions): Promise<T>;
/** A whole command in the view (its `▸` lines are the steps); without a terminal, it runs as is. Its exit code. */
export declare function run(title: string, command: string, args?: string[], o?: AdapterOptions): Promise<number>;
export interface ExecOptions extends Omit<SpawnOptions, 'stdio'> {
    /** Only the output of a failure (the default shows each line as the step's detail). */
    quiet?: boolean;
}
export declare class ExecError extends Error {
    readonly command: string;
    readonly code: number;
    readonly output: string;
    constructor(command: string, code: number, output: string);
}
/**
 * A command inside a step: its lines are the step's detail (a `▸` in them opens a step, a `✗` is a failure), and
 * a non-zero exit rejects with ExecError. Resolves with everything it printed.
 */
export declare function exec(r: StepReporter, command: string, args?: string[], o?: ExecOptions): Promise<string>;
