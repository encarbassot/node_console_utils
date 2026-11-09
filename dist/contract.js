// A module's CLI screens, as its author writes them.
//
//   import { defineScreens, column, text, list, statusBar, listKey, exit } from '@muralink/console/contract'
//
//   export default defineScreens({
//     hello: {
//       init: () => ({ cursor: 0 }),
//       update: (s, ev) => ev.type === 'key' && ev.key.name === 'escape' ? exit() : (ev.type === 'key' ? { cursor: listKey(s.cursor, ev.key, 3) } : s),
//       view: (s) => column([text('Hola'), list({ items: ['a', 'b', 'c'], cursor: s.cursor })]),
//     },
//   })
//
// A screen is three pure-ish functions over JSON: no stdout, no stdin, no
// escape sequences. It returns a description of what it wants on screen, the
// host validates it (checkView, the only authority), sanitizes every string
// and paints it into the cells it lends the module. That is why the same screen
// runs in the orchester's CLI process and inside the QuickJS sandbox: this file
// has no Node, no DOM and no Intl requirement.
//
// The terminal engine that paints this is the rest of this package (in Muralink, @muralink/tui). First-party screens use
// these same builders.
export const text = (value, opts = {}) => ({ t: 'text', text: value, ...opts });
export const column = (children, opts = {}) => ({ t: 'box', dir: 'column', children: children.filter(Boolean), ...opts });
export const row = (children, opts = {}) => ({ t: 'box', dir: 'row', children: children.filter(Boolean), ...opts });
export const list = (opts) => ({
    ...opts,
    t: 'list',
    cursor: opts.cursor ?? -1,
    items: opts.items.map((it) => (typeof it === 'string' || Array.isArray(it) ? { text: it } : it)),
});
export const input = (opts) => ({ t: 'input', ...opts });
export const select = (opts) => ({ t: 'select', ...opts });
export const spinner = (label, opts = {}) => ({ t: 'spinner', ...(label === undefined ? {} : { label }), ...opts });
export const statusBar = (items, opts = {}) => ({ t: 'status', items, ...opts });
export const spacer = (size = 1) => ({ t: 'spacer', size });
export const progress = (opts = {}) => ({ t: 'progress', ...opts });
export const buttons = (opts) => ({
    ...opts,
    t: 'buttons',
    cursor: opts.cursor ?? 0,
    items: opts.items.map((it) => (typeof it === 'string' ? { label: it } : it)),
});
export const qr = (size, data, opts = {}) => ({ t: 'qr', size, data, ...opts });
// ── Keeping a widget's state ──────────────────────────────────────────────────
function clusters(s) {
    const Seg = globalThis.Intl?.Segmenter;
    if (Seg)
        return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment);
    // No Intl in the sandbox: a code point and its marks / joined parts is near enough to move a caret.
    return s.match(/\P{M}(?:\p{M}|️|‍\P{M})*|\p{M}+/gu) ?? [];
}
/** The next state of a text field for a key or a paste (the same object when it did not concern it). */
export function inputKey(s, ev, opts = {}) {
    const at = Math.max(0, Math.min(s.cursor, s.value.length));
    const insert = (t) => {
        const clean = sanitizeText(t).replace(/[\t\n]+/g, ' ');
        const room = (opts.maxLength ?? Infinity) - s.value.length;
        if (room <= 0 || !clean)
            return s;
        const add = clean.length > room ? clean.slice(0, room) : clean;
        return { value: s.value.slice(0, at) + add + s.value.slice(at), cursor: at + add.length };
    };
    if (ev.type === 'paste')
        return insert(ev.text);
    if (ev.type !== 'key')
        return s;
    const k = ev.key;
    const parts = clusters(s.value);
    const offsets = [0];
    for (const p of parts)
        offsets.push(offsets[offsets.length - 1] + p.length);
    const prev = () => [...offsets].reverse().find((o) => o < at) ?? 0;
    const next = () => offsets.find((o) => o > at) ?? s.value.length;
    const wordStart = () => {
        let i = at;
        while (i > 0 && s.value[i - 1] === ' ')
            i--;
        while (i > 0 && s.value[i - 1] !== ' ')
            i--;
        return i;
    };
    const wordEnd = () => {
        let i = at;
        while (i < s.value.length && s.value[i] === ' ')
            i++;
        while (i < s.value.length && s.value[i] !== ' ')
            i++;
        return i;
    };
    const move = (cursor) => ({ value: s.value, cursor });
    const cut = (from, to) => ({ value: s.value.slice(0, from) + s.value.slice(to), cursor: from });
    if (k.ctrl) {
        switch (k.name) {
            case 'a': return move(0);
            case 'e': return move(s.value.length);
            case 'b': return move(prev());
            case 'f': return move(next());
            case 'u': return cut(0, at);
            case 'k': return cut(at, s.value.length);
            case 'w':
            case 'backspace': return cut(wordStart(), at);
            case 'd': return at < s.value.length ? cut(at, next()) : s;
            case 'left': return move(wordStart());
            case 'right': return move(wordEnd());
            default: return s;
        }
    }
    if (k.alt) {
        if (k.name === 'b' || k.name === 'left')
            return move(wordStart());
        if (k.name === 'f' || k.name === 'right')
            return move(wordEnd());
        if (k.name === 'backspace')
            return cut(wordStart(), at);
        if (k.name === 'd')
            return cut(at, wordEnd());
        return s;
    }
    switch (k.name) {
        case 'left': return move(prev());
        case 'right': return move(next());
        case 'home': return move(0);
        case 'end': return move(s.value.length);
        case 'backspace': return at > 0 ? cut(prev(), at) : s;
        case 'delete': return at < s.value.length ? cut(at, next()) : s;
    }
    return k.text ? insert(k.text) : s;
}
/** The next cursor of a list. −1 («nothing yet») goes to the first item with either arrow. */
export function listKey(cursor, key, count, page = 10) {
    if (count <= 0 || key.ctrl || key.alt)
        return cursor;
    const last = count - 1;
    switch (key.name) {
        case 'up': return cursor < 0 ? 0 : Math.max(0, cursor - 1);
        case 'down': return Math.min(last, cursor + 1);
        case 'home': return 0;
        case 'end': return last;
        case 'pageup': return Math.max(0, cursor - page);
        case 'pagedown': return Math.min(last, Math.max(cursor, 0) + page);
        default: return cursor;
    }
}
/** The next index of a select: ←/→, and round again at the ends. */
export function selectKey(index, key, count) {
    if (count <= 0 || key.ctrl || key.alt)
        return index;
    if (key.name === 'left')
        return (index - 1 + count) % count;
    if (key.name === 'right')
        return (index + 1) % count;
    return index;
}
/** The next cursor of some buttons: any arrow or Tab, round at the ends. */
export function buttonsKey(cursor, key, count) {
    if (count <= 0 || key.ctrl || key.alt)
        return cursor;
    if (key.name === 'left' || key.name === 'up' || (key.name === 'tab' && key.shift))
        return (cursor - 1 + count) % count;
    if (key.name === 'right' || key.name === 'down' || key.name === 'tab')
        return (cursor + 1) % count;
    return cursor;
}
const EXIT = '__muralink_cli_exit';
export const exit = () => ({ [EXIT]: true });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function defineScreens(defs) {
    return {
        screens: Object.keys(defs),
        async step(msg, ctx) {
            const def = Object.prototype.hasOwnProperty.call(defs, msg.screen) ? defs[msg.screen] : undefined;
            if (!def)
                throw new Error(`unknown screen «${msg.screen}»`);
            let state = msg.state;
            if (msg.event.type === 'open') {
                state = def.init ? await def.init(ctx, msg.event.args) : null;
            }
            else if (def.update) {
                const r = await def.update(state, msg.event, ctx);
                if (r && typeof r === 'object' && EXIT in r)
                    return { state: null, view: null, exit: true };
                state = r;
            }
            else if (msg.event.type === 'key' && msg.event.key.name === 'escape') {
                return { state: null, view: null, exit: true };
            }
            return { state, view: def.view(state, msg.size), ...(def.refreshMs ? { refreshMs: def.refreshMs } : {}) };
        },
    };
}
/**
 * The same screens as one action of a sandboxed module:
 *   defineModule({ actions: { cli: screenAction(screens) } })
 * Each step is one ordinary action call, with everything `ctx` brings and limits.
 */
export function screenAction(mod) {
    return (ctx, params) => mod.step(JSON.parse(String(params['msg'])), ctx);
}
// ── The boundary ──────────────────────────────────────────────────────────────
const STRIP = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩﻿￹-￻]/g;
const LONE_SURROGATE = /\p{Cs}/gu;
/**
 * What a string may carry to a terminal: printable text, tabs and newlines. No
 * C0/C1 controls (so no escape sequence, ever) and no bidi overrides (so the
 * text cannot read differently from what it is).
 */
export function sanitizeText(s) {
    return s.replace(STRIP, '').replace(LONE_SURROGATE, '�');
}
export const VIEW_LIMITS = { depth: 32, nodes: 5000, textChars: 256 * 1024, stateChars: 256 * 1024 };
export class CliViewError extends Error {
    constructor(message) {
        super(message);
        this.name = 'CliViewError';
    }
}
const NAMED = new Set(['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'gray', 'grey',
    'brightblack', 'brightred', 'brightgreen', 'brightyellow', 'brightblue', 'brightmagenta', 'brightcyan', 'brightwhite']);
export function isColor(c) {
    if (typeof c === 'number')
        return Number.isInteger(c) && c >= 0 && c <= 255;
    return typeof c === 'string' && (NAMED.has(c) || /^#[0-9a-fA-F]{6}$/.test(c));
}
/**
 * The only authority on what a view may be. Rebuilds the tree from known fields:
 * an unknown type throws, an unknown field is dropped, every string comes out
 * sanitized and every number in range. Anything the host paints passed here.
 */
export function checkView(input) {
    let nodes = 0;
    let chars = 0;
    const str = (v) => {
        const s = sanitizeText(typeof v === 'string' ? v : String(v ?? ''));
        chars += s.length;
        if (chars > VIEW_LIMITS.textChars)
            throw new CliViewError('view has too much text');
        return s;
    };
    const num = (v, max = 4096) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : undefined);
    const put = (o, k, v) => { if (v !== undefined)
        o[k] = v; };
    const style = (o) => {
        const out = {};
        if (isColor(o['fg']))
            out.fg = o['fg'];
        if (isColor(o['bg']))
            out.bg = o['bg'];
        for (const k of ['bold', 'dim', 'italic', 'underline', 'inverse'])
            if (o[k] === true)
                out[k] = true;
        return out;
    };
    const layout = (o) => {
        const out = {};
        put(out, 'grow', num(o['grow'], 100));
        put(out, 'width', num(o['width']));
        put(out, 'height', num(o['height']));
        return out;
    };
    const content = (v) => {
        if (!Array.isArray(v))
            return str(v);
        return v.map((sp) => (typeof sp === 'string' ? { text: str(sp) } : { ...style(sp), text: str(sp.text) }));
    };
    const walk = (raw, depth) => {
        if (!raw || typeof raw !== 'object')
            throw new CliViewError('a view node must be an object');
        if (depth > VIEW_LIMITS.depth)
            throw new CliViewError('view is nested too deep');
        if (++nodes > VIEW_LIMITS.nodes)
            throw new CliViewError('view has too many nodes');
        const o = raw;
        const base = layout(o);
        switch (o['t']) {
            case 'text': {
                const n = { t: 'text', text: content(o['text']), ...base, ...style(o) };
                if (o['overflow'] === 'truncate')
                    n.overflow = 'truncate';
                return n;
            }
            case 'box': {
                const kids = o['children'];
                if (!Array.isArray(kids))
                    throw new CliViewError('a box needs children');
                const n = { t: 'box', dir: o['dir'] === 'row' ? 'row' : 'column', children: kids.map((c) => walk(c, depth + 1)), ...base };
                for (const k of ['gap', 'padding', 'paddingX', 'paddingY'])
                    put(n, k, num(o[k], 64));
                if (o['border'] === 'single' || o['border'] === 'round' || o['border'] === 'double')
                    n.border = o['border'];
                if (isColor(o['borderColor']))
                    n.borderColor = o['borderColor'];
                if (o['title'] !== undefined)
                    n.title = str(o['title']);
                return n;
            }
            case 'list': {
                if (!Array.isArray(o['items']))
                    throw new CliViewError('a list needs items');
                nodes += o['items'].length;
                if (nodes > VIEW_LIMITS.nodes)
                    throw new CliViewError('view has too many nodes');
                const n = {
                    t: 'list',
                    items: o['items'].map((it) => {
                        const r = (it ?? {});
                        return { text: content(r['text']), ...(r['hint'] === undefined ? {} : { hint: str(r['hint']) }) };
                    }),
                    cursor: typeof o['cursor'] === 'number' && Number.isInteger(o['cursor']) ? o['cursor'] : -1,
                    ...base,
                };
                if (o['focused'] === false)
                    n.focused = false;
                if (isColor(o['color']))
                    n.color = o['color'];
                return n;
            }
            case 'input': {
                const n = { t: 'input', value: str(o['value']), ...base };
                if (o['label'] !== undefined)
                    n.label = str(o['label']);
                put(n, 'labelWidth', num(o['labelWidth'], 256));
                put(n, 'cursor', num(o['cursor'], 1 << 24));
                if (o['placeholder'] !== undefined)
                    n.placeholder = str(o['placeholder']);
                if (o['secret'] === true)
                    n.secret = true;
                if (o['focused'] === true)
                    n.focused = true;
                return n;
            }
            case 'select': {
                if (!Array.isArray(o['options']))
                    throw new CliViewError('a select needs options');
                const n = { t: 'select', options: o['options'].map(str), index: num(o['index'], 1 << 16) ?? 0, ...base };
                if (o['label'] !== undefined)
                    n.label = str(o['label']);
                put(n, 'labelWidth', num(o['labelWidth'], 256));
                if (o['focused'] === true)
                    n.focused = true;
                return n;
            }
            case 'spinner': {
                const n = { t: 'spinner', ...base };
                if (o['label'] !== undefined)
                    n.label = str(o['label']);
                if (isColor(o['color']))
                    n.color = o['color'];
                return n;
            }
            case 'status': {
                if (!Array.isArray(o['items']))
                    throw new CliViewError('a status bar needs items');
                const n = { t: 'status', items: o['items'].map((i) => ({ key: str(i?.key), label: str(i?.label) })), ...base };
                if (o['note'] !== undefined)
                    n.note = str(o['note']);
                return n;
            }
            case 'progress': {
                const n = { t: 'progress', ...base };
                if (typeof o['value'] === 'number' && Number.isFinite(o['value']))
                    n.value = Math.max(0, Math.min(1, o['value']));
                if (o['label'] !== undefined)
                    n.label = str(o['label']);
                if (isColor(o['color']))
                    n.color = o['color'];
                return n;
            }
            case 'buttons': {
                if (!Array.isArray(o['items']))
                    throw new CliViewError('buttons need items');
                nodes += o['items'].length;
                if (nodes > VIEW_LIMITS.nodes)
                    throw new CliViewError('view has too many nodes');
                const n = {
                    t: 'buttons',
                    items: o['items'].map((i) => {
                        const r = (i ?? {});
                        return { label: str(r['label']), ...(r['hint'] === undefined ? {} : { hint: str(r['hint']) }) };
                    }),
                    cursor: num(o['cursor'], 1 << 16) ?? 0,
                    ...base,
                };
                if (o['dir'] === 'column')
                    n.dir = 'column';
                if (o['focused'] === false)
                    n.focused = false;
                return n;
            }
            case 'qr': {
                const size = num(o['size'], 177) ?? 0;
                const data = typeof o['data'] === 'string' ? o['data'] : '';
                if (size < 1 || data.length !== size * size || /[^01]/.test(data))
                    throw new CliViewError('a QR needs size×size modules of 0 and 1');
                return { t: 'qr', size, data, ...(o['big'] === true ? { big: true } : {}), ...base };
            }
            case 'spacer': {
                const n = { t: 'spacer', ...base };
                put(n, 'size', num(o['size'], 4096));
                return n;
            }
            default:
                throw new CliViewError(`unknown view node «${String(o['t'])}»`);
        }
    };
    return walk(input, 0);
}
/** What one line of output means. Nothing here is a failure of the parser: an unknown line is a detail. */
export function parseStepLine(raw) {
    const line = raw.trimEnd();
    const t = line.trimStart();
    if (!t)
        return null;
    if (t.startsWith('▸'))
        return { kind: 'step', text: t.replace(/^▸\s*/, '') };
    if (t.startsWith('✗'))
        return { kind: 'fail', text: t.replace(/^✗\s*/, '') };
    // Indented «✓» is a check inside a step (a detail); at the margin, the result of the whole run.
    if (line.startsWith('✓'))
        return { kind: 'done', text: t.replace(/^✓\s*/, '') };
    return { kind: 'detail', text: t };
}
/** Pass along lines someone else wrote (a script's output, a log being followed). */
export function reportLines(r, text) {
    for (const raw of text.split(/[\r\n]+/)) {
        const line = parseStepLine(raw);
        if (line?.kind === 'step')
            r.step(line.text);
        else if (line?.kind === 'fail')
            r.fail(line.text);
        else if (line?.kind === 'done')
            r.done(line.text);
        else if (line)
            r.detail(line.text);
    }
}
/** A reporter that writes the lines: for an adapter or a server part, whose output a host reads. */
export function lineReporter(write) {
    const one = (s) => s.replace(/[\r\n]+/g, ' ');
    return {
        step: (l) => write(`▸ ${one(l)}`),
        detail: (t) => write(`  ${one(t)}`),
        fail: (t) => write(`✗ ${one(t)}`),
        done: (t) => write(`✓ ${one(t)}`),
    };
}
