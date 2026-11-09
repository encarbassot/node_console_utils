// The kit for any shell script, like this:
//
//   mail=$(mtui input --label "Tu correo")          the answer goes to stdout
//   mtui confirm "¿Desplegar?" || exit 1            exit 0 yes, 1 no, 130 cancelled
//   what=$(mtui choose --title "Qué" web api todo)
//   mtui run --title "Despliegue" -- ./deploy.sh    panel with steps; its exit code
//   ./copia.sh | mtui progress --title "Copiando"   reads «NN texto» per line
//   mtui box --title "Hecho" "Ya está en marcha"
//
// The questions draw on /dev/tty, so `x=$(…)` works. No terminal: a question fails
// with exit 2, and `run`, `progress` and `box` just pass the output through, so the
// same script works in cron or a CI log.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { column, progress, sanitizeText, spinner, text } from "./contract.js";
import { ScreenBuffer, StylePool } from "./buffer.js";
import { InlineRegion } from "./inline.js";
import { Prompts, ttyIO } from "./prompt.js";
import { Terminal, detectColorMode, processIO } from "./terminal.js";
import { measure, paintNode } from "./view.js";
const USAGE = `mtui: el kit de terminal para cualquier script.

  mtui input [--label T] [--value V] [--placeholder T] [--secret] [--pattern RE]
  mtui choose [--title T] [--list] A B C…     imprime la elegida
  mtui confirm "Pregunta" [--default-no]      sale con 0 sí, 1 no
  mtui run [--title T] [--log FICHERO] -- comando args…   panel de progreso; su código de salida
  mtui progress [--title T]                   lee «NN texto» por stdin, de 0 a 100
  mtui box [--title T] [--color C] texto…

Cancelar (Esc, Ctrl+C) sale con 130. Una pregunta sin terminal sale con 2.
`;
const BOOL = new Set(['secret', 'list', 'default-no', 'help']);
function parse(argv) {
    const flags = {};
    const rest = [];
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--') {
            rest.push(...argv.slice(i + 1));
            break;
        }
        if (a.startsWith('--')) {
            const name = a.slice(2);
            if (BOOL.has(name) || i + 1 >= argv.length)
                flags[name] = true;
            else
                flags[name] = argv[++i];
        }
        else
            rest.push(a);
    }
    return { flags, rest };
}
const str = (v) => (typeof v === 'string' ? v : undefined);
/** A node as plain bytes, once, wherever stdout goes. */
export function renderOnce(node, cols, mode) {
    const h = measure(node, cols).h;
    const buf = new ScreenBuffer(cols, Math.max(h, 1));
    const pool = new StylePool(mode === 'plain' ? 'none' : mode);
    paintNode(node, { x: 0, y: 0, w: cols, h: Math.max(h, 1) }, { buf, pool, now: 0, cursor: null, animated: false });
    let out = '';
    for (let y = 0; y < buf.rows; y++) {
        let end = buf.cols;
        while (end > 0 && buf.ch[y * buf.cols + end - 1] === ' ' && buf.st[y * buf.cols + end - 1] === 0)
            end--;
        let style = 0;
        for (let x = 0; x < end; x++) {
            const i = y * buf.cols + x;
            if (buf.wd[i] === 0)
                continue;
            if (mode !== 'plain' && buf.st[i] !== style) {
                style = buf.st[i];
                out += pool.sgr(style);
            }
            out += buf.ch[i];
        }
        if (style !== 0)
            out += '\x1b[0m';
        out += '\n';
    }
    return out;
}
const stripAnsi = (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g, '');
/** A deploy script's own headings become the steps: `==> x`, `→ x`, `▸ x`, `### x`. */
export const stepOf = (line) => /^\s*(?:==+>|-->|→|▸|###+)\s+(.+?)\s*$/.exec(line)?.[1] ?? null;
const LAST_LINES = 6;
/** The command, with a live panel: the step it is on, the ones done, its last lines. */
export async function runPanel(title, cmd, deps = {}) {
    const io = deps.io ?? processIO();
    const logFile = deps.log ?? join(mkdtempSync(join(tmpdir(), 'mtui-')), 'run.log');
    const log = createWriteStream(logFile);
    const live = io.stdout.isTTY === true;
    const term = new Terminal(io, { onEvent: () => { }, onInvalidate: () => { } }, { inline: true });
    const region = new InlineRegion(term);
    const started = Date.now();
    let step = null;
    let stepAt = started;
    let tail = [];
    const secs = (from) => `${Math.round((Date.now() - from) / 1000)} s`;
    const panel = () => column([
        spinner(step ?? title, { color: 'cyan' }),
        ...tail.map((l) => text(`  ${l}`, { dim: true, overflow: 'truncate' })),
    ]);
    let timer = null;
    const draw = () => { if (live)
        region.drawNode(panel()); };
    const finishStep = () => {
        if (!step || !live)
            return;
        region.clear();
        region.drawNode(text([{ text: '✓ ', fg: 'green' }, { text: step }, { text: `  ${secs(stepAt)}`, dim: true }], { overflow: 'truncate' }));
        region.commit();
    };
    const onLine = (raw) => {
        log.write(`${raw}\n`);
        const line = sanitizeText(stripAnsi(raw)).replace(/\t/g, '  ').replace(/\n/g, ' ');
        if (!live) {
            io.stdout.write(`${raw}\n`);
            return;
        }
        const s = stepOf(line);
        if (s) {
            finishStep();
            step = s;
            stepAt = Date.now();
            tail = [];
        }
        else if (line.trim()) {
            tail = [...tail, line].slice(-LAST_LINES);
        }
        draw();
    };
    if (live) {
        term.write('\x1b[?7l');
        draw();
        timer = setInterval(draw, 100);
    }
    const code = await new Promise((resolve) => {
        const child = spawn(cmd[0], cmd.slice(1), { stdio: ['inherit', 'pipe', 'pipe'] });
        for (const stream of [child.stdout, child.stderr]) {
            const rl = createInterface({ input: stream });
            rl.on('line', onLine);
        }
        // Ctrl+C reaches the whole group: the command decides, and we report what it answered.
        const ignore = () => { };
        for (const sig of ['SIGINT', 'SIGTERM'])
            process.on(sig, ignore);
        child.on('error', (err) => { onLine(`mtui: ${err.message}`); resolve(127); });
        child.on('close', (c, signal) => {
            for (const sig of ['SIGINT', 'SIGTERM'])
                process.off(sig, ignore);
            resolve(c ?? (signal === 'SIGINT' ? 130 : 1));
        });
    });
    if (timer)
        clearInterval(timer);
    await new Promise((r) => log.end(r));
    if (live) {
        const failed = code !== 0;
        if (!failed)
            finishStep();
        else
            region.clear();
        const ended = failed
            ? [{ text: `✗ ${step ?? title}`, fg: 'red', bold: true }, { text: `  salió con ${code} tras ${secs(started)}`, dim: true }]
            : [{ text: `✓ ${title}`, fg: 'green', bold: true }, { text: `  ${secs(started)}`, dim: true }];
        region.drawNode(column([
            text(ended, { overflow: 'truncate' }),
            ...(failed ? [...tail.map((l) => text(`  ${l}`, { overflow: 'truncate' })), text(`  Registro completo: ${logFile}`, { dim: true, overflow: 'truncate' })] : []),
        ]));
        region.commit();
        term.write('\x1b[?7h\x1b[?25h');
    }
    return code;
}
async function progressFromStdin(title, io) {
    const live = io.stdout.isTTY === true;
    const term = new Terminal(io, { onEvent: () => { }, onInvalidate: () => { } }, { inline: true });
    const region = new InlineRegion(term);
    let value = 0;
    let note = '';
    if (live)
        term.write('\x1b[?7l');
    const draw = () => { if (live)
        region.drawNode(column([progress({ value, label: title }), note ? text(note, { dim: true, overflow: 'truncate' }) : null].filter(Boolean))); };
    draw();
    for await (const raw of createInterface({ input: process.stdin })) {
        const m = /^\s*(\d{1,3}(?:\.\d+)?)%?\s*(.*)$/.exec(raw);
        if (m) {
            value = Math.min(100, Number(m[1])) / 100;
            note = sanitizeText(m[2] ?? '');
        }
        else
            note = sanitizeText(stripAnsi(raw));
        if (live)
            draw();
        else
            io.stdout.write(`${raw}\n`);
    }
    if (live) {
        value = 1;
        note = '';
        draw();
        region.commit();
        term.write('\x1b[?7h\x1b[?25h');
    }
    return 0;
}
const NO_TTY = (what) => {
    process.stderr.write(`mtui ${what}: no hay terminal para preguntar.\n`);
    return 2;
};
/** The whole command. Returns the exit code. */
export async function runUi(argv) {
    const [cmd, ...args] = argv;
    const { flags, rest } = parse(args);
    const io = processIO();
    const cols = io.stdout.columns || 80;
    const mode = io.stdout.isTTY ? detectColorMode(io.env) : 'plain';
    const ask = async (what, fn, answer) => {
        const tty = ttyIO();
        if (!tty)
            return NO_TTY(what);
        const p = new Prompts(tty);
        const v = await fn(p);
        p.stop();
        return v === null ? 130 : answer(v);
    };
    switch (cmd) {
        case 'input': {
            const pattern = str(flags['pattern']);
            const re = pattern ? new RegExp(pattern) : null;
            return ask('input', (p) => p.input({
                label: str(flags['label']) ?? 'Respuesta:',
                ...(str(flags['value']) ? { value: str(flags['value']) } : {}),
                ...(str(flags['placeholder']) ? { placeholder: str(flags['placeholder']) } : {}),
                ...(flags['secret'] ? { secret: true } : {}),
                ...(re ? { check: (v) => (re.test(v) ? null : 'No tiene el formato esperado.') } : {}),
            }), (v) => { process.stdout.write(`${v}\n`); return 0; });
        }
        case 'choose':
            if (!rest.length) {
                process.stderr.write(USAGE);
                return 2;
            }
            return ask('choose', (p) => p.choose({ ...(str(flags['title']) ? { title: str(flags['title']) } : {}), items: rest, ...(flags['list'] ? { list: true } : {}) }), (i) => { process.stdout.write(`${rest[i]}\n`); return 0; });
        case 'confirm':
            return ask('confirm', (p) => p.confirm(rest.join(' ') || '¿Seguir?', { ...(flags['default-no'] ? { defaultNo: true } : {}) }), (yes) => (yes ? 0 : 1));
        case 'run':
            if (!rest.length) {
                process.stderr.write(USAGE);
                return 2;
            }
            return runPanel(str(flags['title']) ?? rest.join(' '), rest, { ...(str(flags['log']) ? { log: str(flags['log']) } : {}) });
        case 'progress':
            return progressFromStdin(str(flags['title']) ?? '', io);
        case 'box':
            io.stdout.write(renderOnce(column([text(rest.join(' '))], {
                border: 'round', paddingX: 1, ...(str(flags['title']) ? { title: str(flags['title']) } : {}), borderColor: (str(flags['color']) ?? 'cyan'),
            }), cols, mode));
            return 0;
        default:
            process.stderr.write(USAGE);
            return cmd === undefined || flags['help'] ? 0 : 2;
    }
}
