import { type Node, type Step, type StepMsg } from './contract.ts';
import type { TuiEvent } from './keys.ts';
import type { App, Screen } from './app.ts';
export interface ScreenDriver {
    step(msg: StepMsg): Promise<Step>;
}
/** The driver of a sandboxed module: each step is its `cli` action, one ordinary sandbox call. */
export declare function actionDriver(call: (params: {
    msg: string;
}) => Promise<unknown>): ScreenDriver;
export interface ModuleScreenOptions {
    moduleId: string;
    moduleName?: string;
    screen: string;
    title?: string;
    driver: ScreenDriver;
    args?: unknown;
    /** Back to whatever opened it. */
    onClose: () => void;
    /** Show «no responde» after this long. Default 3 s. */
    slowMs?: number;
}
export declare class ModuleScreen implements Screen {
    private readonly app;
    private readonly o;
    private state;
    private content;
    private failure;
    private busy;
    private slow;
    private closed;
    private queue;
    private refreshTimer;
    private slowTimer;
    private opened;
    private visible;
    private lastRefresh;
    constructor(app: App<unknown>, o: ModuleScreenOptions);
    onShow(): void;
    onHide(): void;
    /** Always the host's, never the module's. */
    onInterrupt(): void;
    onEvent(ev: TuiEvent): void;
    view(): Node;
    private close;
    private enqueue;
    private pump;
    /** The module's rows: the screen minus our two bars. */
    private regionSize;
    private accept;
    private scheduleRefresh;
}
