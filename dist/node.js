// The Node adapter: any script wraps its work in the step view in one line, and still works with no terminal
// (cron, CI, a pipe), where the same steps come out as plain lines.
//
//   import { steps, exec } from '@muralink/console/node'
//
//   await steps('Publicar la release', async (r) => {
//     r.step('Compilar');  await exec(r, 'npm', ['run', 'build'])
//     r.step('Subir');     await exec(r, 'rsync', ['-a', 'dist/', 'gamma:/srv/x'])
//     r.done('v1.2.3 publicada')
//   })
//
// A throw is the failure: it is shown (the last lines and the log) and thrown on.
import { spawn } from 'node:child_process';
import { lineReporter, reportLines } from "./contract.js";
import { canDrawSteps, runSteps, trackSteps } from "./steps.js";
export { canDrawSteps, lineReporter, reportLines };
export { parseStepLine } from "./contract.js";
export const slug = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'steps';
const opts = (title, o) => ({ title, name: o.name ?? slug(title), ...(o.dir ? { dir: o.dir } : {}) });
/** The work of a script, watched: the view for a person, `▸ ✗ ✓` lines for anything else. */
export function steps(title, work, o = {}) {
    return trackSteps(opts(title, o), work);
}
/** A whole command in the view (its `▸` lines are the steps); without a terminal, it runs as is. Its exit code. */
export function run(title, command, args = [], o = {}) {
    if (canDrawSteps())
        return runSteps({ ...opts(title, o), command, args });
    return new Promise((resolve) => {
        const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, MURALINK_STEPS: '1' } });
        child.on('error', (err) => { console.error(String(err)); resolve(127); });
        child.on('close', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
}
export class ExecError extends Error {
    command;
    code;
    output;
    constructor(command, code, output) {
        super(`${command} ha salido con ${code}`);
        this.command = command;
        this.code = code;
        this.output = output;
        this.name = 'ExecError';
    }
}
/**
 * A command inside a step: its lines are the step's detail (a `▸` in them opens a step, a `✗` is a failure), and
 * a non-zero exit rejects with ExecError. Resolves with everything it printed.
 */
export function exec(r, command, args = [], o = {}) {
    const { quiet, ...spawnOpts } = o;
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { ...spawnOpts, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...spawnOpts.env, MURALINK_STEPS: '1' } });
        let all = '';
        let pending = '';
        const take = (d) => {
            const s = d.toString('utf-8');
            all += s;
            if (quiet)
                return;
            pending += s;
            const cut = Math.max(pending.lastIndexOf('\n'), pending.lastIndexOf('\r'));
            if (cut < 0)
                return;
            reportLines(r, pending.slice(0, cut));
            pending = pending.slice(cut + 1);
        };
        child.stdout?.on('data', take);
        child.stderr?.on('data', take);
        child.on('error', (err) => reject(err));
        child.on('close', (code, signal) => {
            if (pending)
                reportLines(r, pending);
            const exit = code ?? (signal ? 1 : 0);
            if (exit === 0)
                resolve(all);
            else {
                if (quiet)
                    reportLines(r, all.split(/\r?\n/).slice(-15).join('\n'));
                reject(new ExecError([command, ...args].join(' '), exit, all));
            }
        });
    });
}
