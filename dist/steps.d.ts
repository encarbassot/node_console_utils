import { type Node, type StepReporter } from './contract.ts';
export interface Step {
    label: string;
    startedAt: number;
    ms?: number;
    state: 'running' | 'done' | 'failed';
}
export type Prior = Record<string, number>;
export declare function fmtMs(ms: number): string;
export declare class StepsModel {
    readonly title: string;
    readonly startedAt: number;
    readonly prior: Prior | null;
    readonly steps: Step[];
    readonly errors: string[];
    /** The last lines, for a failure. */
    readonly tail: string[];
    detail: string;
    result: string;
    code: number | null;
    endedAt: number;
    constructor(title: string, startedAt: number, prior?: Prior | null);
    feed(raw: string, now: number): void;
    private closeStep;
    finish(code: number, now: number): void;
    /** 0 to 1 from the last run's timings; null if there is nothing honest to say. Never 1 before the end. */
    progress(now: number): number | null;
    timings(): Prior;
    view(now: number, cols: number): Node;
}
export interface StepsOptions {
    title: string;
    /** Names the timings and the log. */
    name: string;
    dir?: string;
}
export interface RunOptions extends StepsOptions {
    command: string;
    args: string[];
}
/** Is a person watching, and not already inside another step view? Otherwise: plain lines. */
export declare const canDrawSteps: (env?: NodeJS.ProcessEnv, tty?: boolean) => boolean;
/**
 * Any long work inside a program of ours: `await trackSteps({title, name}, async (r) => { r.step('Bajando'); … })`.
 * The step view for a person, the same lines for anything else. A throw is the failure, and is thrown on.
 */
export declare function trackSteps<T>(o: StepsOptions, work: (r: StepReporter) => Promise<T>): Promise<T>;
/** Any command that prints the lines: its exit code is the result. */
export declare function runSteps(o: RunOptions): Promise<number>;
/** Exposed for the check: how wide a painted row is. */
export declare const rowWidth: (s: string) => number;
