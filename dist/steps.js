// A long script, watched: the steps it announces (`▸ …`), how long each takes, what it is doing now, and at
// the end a clean summary. For deploy scripts, which stay plain bash and work the same with no terminal.
//
//   ▸ a step      «  ✓ / text» what it says    ✗ a failure
//
// The bar is never invented. With a previous run of the same script it estimates from those timings and says so
// (≈), stopping short of the end until the script really ends; without one it shows steps and time, no bar.
// All the output is kept in a log file: nothing is lost by not showing it.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { column, lineReporter, parseStepLine, text } from "./contract.js";
import { InlineRegion } from "./inline.js";
import { Terminal, processIO } from "./terminal.js";
import { stringWidth } from "./width.js";
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
export function fmtMs(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60)
        return `${s} s`;
    return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
export class StepsModel {
    title;
    startedAt;
    prior;
    steps = [];
    errors = [];
    /** The last lines, for a failure. */
    tail = [];
    detail = '';
    result = '';
    code = null;
    endedAt = 0;
    constructor(title, startedAt, prior = null) {
        this.title = title;
        this.startedAt = startedAt;
        this.prior = prior;
    }
    feed(raw, now) {
        for (const piece of raw.split(/[\r\n]+/)) {
            const line = piece.replace(ANSI, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trimEnd();
            if (!line.trim())
                continue;
            this.tail.push(line);
            if (this.tail.length > 20)
                this.tail.shift();
            const parsed = parseStepLine(line);
            if (parsed?.kind === 'step') {
                this.closeStep(now, 'done');
                this.steps.push({ label: parsed.text, startedAt: now, state: 'running' });
                this.detail = '';
            }
            else if (parsed?.kind === 'fail') {
                this.errors.push(parsed.text);
            }
            else if (parsed?.kind === 'done') {
                this.result = parsed.text;
            }
            else if (parsed) {
                this.detail = parsed.text;
            }
        }
    }
    closeStep(now, state) {
        const cur = this.steps[this.steps.length - 1];
        if (cur?.state === 'running') {
            cur.state = state;
            cur.ms = now - cur.startedAt;
        }
    }
    finish(code, now) {
        this.code = code;
        this.endedAt = now;
        this.closeStep(now, code === 0 ? 'done' : 'failed');
    }
    /** 0 to 1 from the last run's timings; null if there is nothing honest to say. Never 1 before the end. */
    progress(now) {
        if (this.code === 0)
            return 1;
        if (!this.prior)
            return null;
        const total = Object.values(this.prior).reduce((a, b) => a + b, 0);
        if (total <= 0)
            return null;
        let done = 0;
        for (const s of this.steps) {
            const expected = this.prior[s.label] ?? 0;
            done += s.state === 'running' ? Math.min(expected, now - s.startedAt) : expected;
        }
        return Math.min(0.99, done / total);
    }
    timings() {
        return Object.fromEntries(this.steps.filter((s) => s.ms !== undefined).map((s) => [s.label, s.ms]));
    }
    view(now, cols) {
        const running = this.code === null;
        const elapsed = fmtMs((running ? now : this.endedAt) - this.startedAt);
        const failed = this.code !== null && this.code !== 0;
        const head = [
            { text: failed ? '✗ ' : running ? '' : '✓ ', fg: failed ? 'red' : 'green', bold: true },
            { text: this.title, bold: true },
            { text: `  ${elapsed}`, dim: true },
        ];
        const rows = [text(head, { overflow: 'truncate' })];
        const p = this.progress(now);
        if (running && p !== null) {
            const width = Math.max(10, Math.min(40, cols - 14));
            const fill = Math.round(p * width);
            rows.push(text([
                { text: '█'.repeat(fill), fg: 'cyan' },
                { text: '░'.repeat(width - fill), dim: true },
                { text: ` ≈ ${Math.round(p * 100)} %`, dim: true },
            ], { overflow: 'truncate' }));
        }
        for (const s of this.steps) {
            const ms = s.ms ?? now - s.startedAt;
            const mark = s.state === 'running'
                ? { text: SPIN[Math.floor(now / 80) % SPIN.length], fg: 'cyan' }
                : s.state === 'done' ? { text: '✓', fg: 'green' } : { text: '✗', fg: 'red' };
            rows.push(text([mark, { text: ` ${s.label}`, bold: s.state === 'running' }, { text: `  ${fmtMs(ms)}`, dim: true }], { overflow: 'truncate' }));
        }
        if (running && this.detail)
            rows.push(text([{ text: `  ${this.detail}`, dim: true }], { overflow: 'truncate' }));
        if (!running && this.result)
            rows.push(text([{ text: this.result, fg: 'green' }], { overflow: 'truncate' }));
        for (const e of this.errors)
            rows.push(text([{ text: e, fg: 'red' }]));
        return column(rows);
    }
}
/** Is a person watching, and not already inside another step view? Otherwise: plain lines. */
export const canDrawSteps = (env = process.env, tty = Boolean(process.stdout.isTTY)) => tty && !env['MURALINK_STEPS'];
/** The view itself, fed by whoever does the work. */
function openView(o) {
    const dir = o.dir ?? join(homedir(), '.cache', 'muralink', 'steps');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const name = o.name.replace(/[^a-z0-9-]/gi, '-');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const logPath = join(dir, `${name}-${stamp}.log`);
    const log = createWriteStream(logPath, { mode: 0o600 });
    let prior = null;
    try {
        prior = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf-8'));
    }
    catch { /* the first time */ }
    const term = new Terminal(processIO(), { onEvent: () => { }, onInvalidate: () => { } });
    const region = new InlineRegion(term);
    const model = new StepsModel(o.title, Date.now(), prior);
    const paint = () => { region.drawNode(model.view(Date.now(), term.size.cols)); };
    paint();
    const timer = setInterval(paint, 100);
    return {
        model,
        feed(text) {
            log.write(text);
            model.feed(text.toString(), Date.now());
        },
        write(text) { log.write(text); },
        close(code) {
            clearInterval(timer);
            model.finish(code, Date.now());
            paint();
            region.commit();
            log.end();
            if (code === 0) {
                try {
                    writeFileSync(join(dir, `${name}.json`), JSON.stringify(model.timings()));
                }
                catch { /* only an estimate */ }
            }
            else {
                const shown = model.tail.slice(-15);
                const dim = (s) => (term.colorMode === 'none' ? s : `\x1b[2m${s}\x1b[0m`);
                term.write(`\r\n${shown.map((l) => dim(`  ${l.slice(0, Math.max(10, term.size.cols - 3))}`)).join('\r\n')}\r\n\r\n`);
                term.write(`Registro completo: ${logPath}\r\n`);
            }
        },
    };
}
/**
 * Any long work inside a program of ours: `await trackSteps({title, name}, async (r) => { r.step('Bajando'); … })`.
 * The step view for a person, the same lines for anything else. A throw is the failure, and is thrown on.
 */
export async function trackSteps(o, work) {
    if (!canDrawSteps())
        return work(lineReporter((l) => console.log(l)));
    const view = openView(o);
    try {
        const out = await work(lineReporter((l) => view.feed(`${l}\n`)));
        view.close(0);
        return out;
    }
    catch (err) {
        view.feed(`✗ ${err instanceof Error ? err.message : String(err)}\n`);
        view.close(1);
        throw err;
    }
}
/** Any command that prints the lines: its exit code is the result. */
export function runSteps(o) {
    const view = openView(o);
    return new Promise((resolve) => {
        // From here on the script has run: steps.mjs must not run it a second time.
        const mark = process.env['MURALINK_STEPS_MARK'];
        if (mark)
            writeFileSync(mark, '');
        const child = spawn(o.command, o.args, { stdio: ['inherit', 'pipe', 'pipe'], env: { ...process.env, MURALINK_STEPS: '1' } });
        const pending = { out: '', err: '' };
        const take = (key) => (d) => {
            view.write(d);
            pending[key] += d.toString('utf-8');
            const cut = Math.max(pending[key].lastIndexOf('\n'), pending[key].lastIndexOf('\r'));
            if (cut < 0)
                return;
            view.model.feed(pending[key].slice(0, cut), Date.now());
            pending[key] = pending[key].slice(cut + 1);
        };
        child.stdout?.on('data', take('out'));
        child.stderr?.on('data', take('err'));
        // Ctrl+C reaches the script too: wait for it to end, and say so.
        for (const sig of ['SIGINT', 'SIGTERM'])
            process.on(sig, () => { });
        const end = (code) => {
            view.model.feed(pending.out, Date.now());
            view.model.feed(pending.err, Date.now());
            view.close(code);
            resolve(code);
        };
        child.on('error', (err) => { view.model.errors.push(String(err)); end(127); });
        child.on('close', (code, signal) => end(code ?? (signal ? 1 : 0)));
    });
}
/** Exposed for the check: how wide a painted row is. */
export const rowWidth = (s) => stringWidth(s);
