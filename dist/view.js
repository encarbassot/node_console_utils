// Paints the view contract (./contract.ts, the same as @muralink/module-sdk/cli) into a ScreenBuffer.
//
// A small box model, on purpose: a box stacks its children in a column or a
// row; what does not fit is clipped; `grow` shares what is left. Every paint
// runs inside its rectangle's clip, so a node cannot touch a cell outside it.
import { sanitizeText } from "./contract.js";
import { ScreenBuffer, StylePool } from "./buffer.js";
import { graphemes, graphemeWidth, stringWidth } from "./width.js";
export const SPINNER_FRAMES = ['|', '/', '-', '\\'];
export const SPINNER_MS = 90;
/**
 * Marks a node as something the mouse can press: App sends `{ type: 'click', hit: id }`.
 * Outside the module contract on purpose: checkView rebuilds a module's view from known
 * fields, so a module's nodes never carry it.
 */
export function clickable(id, node) {
    return { ...node, hit: id };
}
const BORDERS = {
    single: ['┌', '┐', '└', '┘', '─', '│'],
    round: ['╭', '╮', '╰', '╯', '─', '│'],
    double: ['╔', '╗', '╚', '╝', '═', '║'],
};
function pickStyle(n) {
    return n.fg !== undefined || n.bg !== undefined || n.bold || n.dim || n.italic || n.underline || n.inverse
        ? { fg: n.fg, bg: n.bg, bold: n.bold, dim: n.dim, italic: n.italic, underline: n.underline, inverse: n.inverse }
        : undefined;
}
function spansOf(value, base) {
    const parts = typeof value === 'string'
        ? [{ text: value, style: base }]
        : value.map((sp) => ({ text: sp.text, style: base || pickStyle(sp) ? { ...base, ...pickStyle(sp) } : undefined }));
    const cells = [];
    for (const p of parts) {
        for (const g of graphemes(sanitizeText(p.text))) {
            if (g === '\n') {
                cells.push({ g, w: 0, style: undefined });
                continue;
            }
            if (g === '\t') {
                cells.push({ g: ' ', w: 1, style: p.style }, { g: ' ', w: 1, style: p.style });
                continue;
            }
            const w = graphemeWidth(g);
            if (w > 0)
                cells.push({ g, w, style: p.style });
        }
    }
    return cells;
}
/** The cells of each visual line at this width. */
function layoutText(value, base, width, overflow) {
    const hard = [[]];
    for (const c of spansOf(value, base)) {
        if (c.g === '\n')
            hard.push([]);
        else
            hard[hard.length - 1].push(c);
    }
    const out = [];
    for (const line of hard) {
        if (overflow === 'truncate') {
            out.push(truncate(line, width));
            continue;
        }
        let rest = line;
        for (;;) {
            let w = 0;
            let i = 0;
            let lastSpace = -1;
            while (i < rest.length && w + rest[i].w <= width) {
                if (rest[i].g === ' ')
                    lastSpace = i;
                w += rest[i].w;
                i++;
            }
            if (i >= rest.length) {
                out.push(rest);
                break;
            }
            if (i === 0) {
                i = 1;
                lastSpace = -1;
            } // a cell wider than the line: it gets clipped
            const cut = lastSpace > 0 ? lastSpace : i;
            out.push(rest.slice(0, cut));
            rest = rest.slice(lastSpace > 0 ? cut + 1 : cut);
        }
    }
    return out;
}
function truncate(line, width) {
    let total = 0;
    for (const c of line)
        total += c.w;
    if (total <= width)
        return line;
    const out = [];
    let w = 0;
    for (const c of line) {
        if (w + c.w > width - 1)
            break;
        out.push(c);
        w += c.w;
    }
    if (width >= 1)
        out.push({ g: '…', w: 1, style: line[Math.max(0, out.length - 1)]?.style });
    return out;
}
function lineWidth(line) {
    let w = 0;
    for (const c of line)
        w += c.w;
    return w;
}
const chrome = (n) => {
    const b = n.border && n.border !== 'none' ? 1 : 0;
    return { x: b + (n.paddingX ?? n.padding ?? 0), y: b + (n.paddingY ?? n.padding ?? 0) };
};
function statusLines(n, width) {
    let lines = 1;
    let x = 0;
    const item = (w) => {
        if (x > 0 && x + w > width) {
            lines++;
            x = 0;
        }
        x += w + 2;
    };
    for (const it of n.items)
        item(stringWidth(it.key) + 2 + 1 + stringWidth(it.label));
    if (n.note)
        item(stringWidth(n.note));
    return lines;
}
export function measure(n, maxW) {
    const width = Math.max(0, Math.min(n.width ?? maxW, maxW));
    const fixed = (m) => ({ w: n.width !== undefined ? width : Math.min(m.w, width), h: n.height ?? m.h });
    switch (n.t) {
        case 'text': {
            const lines = layoutText(n.text, undefined, width, n.overflow);
            return fixed({ w: Math.max(0, ...lines.map(lineWidth)), h: lines.length });
        }
        case 'box': {
            const c = chrome(n);
            const inner = Math.max(0, width - c.x * 2);
            const gaps = Math.max(0, n.children.length - 1) * (n.gap ?? 0);
            if (n.dir === 'row') {
                let w = gaps;
                let h = 0;
                // What grows takes what the others leave: measured first, it would leave them nothing.
                for (const k of [...n.children.filter((c) => !c.grow), ...n.children.filter((c) => c.grow)]) {
                    const m = measure(k, Math.max(0, inner - w));
                    w += m.w;
                    h = Math.max(h, m.h);
                }
                return fixed({ w: w + c.x * 2, h: h + c.y * 2 });
            }
            let w = 0;
            let h = gaps;
            for (const k of n.children) {
                const m = measure(k, inner);
                w = Math.max(w, m.w);
                h += m.h;
            }
            return fixed({ w: w + c.x * 2, h: h + c.y * 2 });
        }
        case 'list': {
            let w = 0;
            for (const it of n.items) {
                const t = typeof it.text === 'string' ? stringWidth(it.text) : it.text.reduce((a, s) => a + stringWidth(s.text), 0);
                w = Math.max(w, 2 + t + (it.hint ? 2 + stringWidth(it.hint) : 0));
            }
            return fixed({ w, h: n.items.length });
        }
        case 'input': return fixed({ w: width, h: 1 });
        case 'select': {
            const label = n.label ? Math.max(n.labelWidth ?? 0, stringWidth(n.label) + 1) : 0;
            return fixed({ w: label + 4 + Math.max(0, ...n.options.map(stringWidth)), h: 1 });
        }
        case 'spinner': return fixed({ w: 1 + (n.label ? 1 + stringWidth(n.label) : 0), h: 1 });
        case 'status': return fixed({ w: width, h: statusLines(n, width) });
        case 'spacer': return { w: n.width ?? n.size ?? 1, h: n.height ?? n.size ?? 1 };
        case 'progress': return fixed({ w: width, h: 1 });
        case 'buttons': {
            const w = n.items.map(buttonWidth);
            const inRow = n.dir !== 'column' && w.reduce((a, b) => a + b, 0) + Math.max(0, w.length - 1) <= width;
            return fixed({ w: inRow ? w.reduce((a, b) => a + b + 1, -1) : Math.max(0, ...w), h: inRow ? 3 : 3 * w.length });
        }
        case 'qr': {
            const side = n.size + QR_QUIET * 2;
            return fixed(n.big ? { w: side * 2, h: side } : { w: side, h: Math.ceil(side / 2) });
        }
    }
}
// ── Painting ──────────────────────────────────────────────────────────────────
function putCells(ctx, x, y, cells) {
    let at = x;
    for (const c of cells)
        at = ctx.buf.putGrapheme(at, y, c.g, ctx.pool.intern(c.style));
    return at;
}
function paintText(n, r, ctx) {
    const lines = layoutText(n.text, pickStyle(n), r.w, n.overflow);
    for (let i = 0; i < lines.length && i < r.h; i++)
        putCells(ctx, r.x, r.y + i, lines[i]);
}
function paintBox(n, r, ctx) {
    const hasBorder = n.border !== undefined && n.border !== 'none';
    if (hasBorder && r.w >= 2 && r.h >= 2) {
        const [tl, tr, bl, br, hz, vt] = BORDERS[n.border];
        const s = ctx.pool.intern(n.borderColor !== undefined ? { fg: n.borderColor } : undefined);
        const right = r.x + r.w - 1;
        const bottom = r.y + r.h - 1;
        ctx.buf.put(r.x, r.y, tl, s);
        ctx.buf.put(right, r.y, tr, s);
        ctx.buf.put(r.x, bottom, bl, s);
        ctx.buf.put(right, bottom, br, s);
        for (let x = r.x + 1; x < right; x++) {
            ctx.buf.put(x, r.y, hz, s);
            ctx.buf.put(x, bottom, hz, s);
        }
        for (let y = r.y + 1; y < bottom; y++) {
            ctx.buf.put(r.x, y, vt, s);
            ctx.buf.put(right, y, vt, s);
        }
        if (n.title) {
            ctx.buf.withClip({ x: r.x + 2, y: r.y, w: Math.max(0, r.w - 4), h: 1 }, () => {
                ctx.buf.put(r.x + 2, r.y, ` ${n.title} `, ctx.pool.intern(n.borderColor !== undefined ? { fg: n.borderColor, bold: true } : { bold: true }));
            });
        }
    }
    const c = chrome(n);
    const inner = { x: r.x + c.x, y: r.y + c.y, w: Math.max(0, r.w - c.x * 2), h: Math.max(0, r.h - c.y * 2) };
    const gap = n.gap ?? 0;
    const kids = n.children;
    if (n.dir === 'row') {
        const sizes = kids.map((k) => (k.grow ? 0 : measure(k, inner.w).w));
        distribute(kids, sizes, inner.w, gap);
        let x = inner.x;
        kids.forEach((k, i) => {
            const w = Math.min(sizes[i], inner.x + inner.w - x);
            paintNode(k, { x, y: inner.y, w, h: inner.h }, ctx);
            x += w + gap;
        });
        return;
    }
    const sizes = kids.map((k) => (k.grow ? 0 : measure(k, inner.w).h));
    distribute(kids, sizes, inner.h, gap);
    let y = inner.y;
    kids.forEach((k, i) => {
        const h = Math.max(0, Math.min(sizes[i], inner.y + inner.h - y));
        paintNode(k, { x: inner.x, y, w: inner.w, h }, ctx);
        y += h + gap;
    });
}
function distribute(kids, sizes, room, gap) {
    const left = room - sizes.reduce((a, b) => a + b, 0) - Math.max(0, kids.length - 1) * gap;
    const total = kids.reduce((a, k) => a + (k.grow ?? 0), 0);
    if (total <= 0 || left <= 0)
        return;
    let given = 0;
    let lastGrow = -1;
    kids.forEach((k, i) => {
        if (!k.grow)
            return;
        sizes[i] = Math.floor(left * k.grow / total);
        given += sizes[i];
        lastGrow = i;
    });
    if (lastGrow >= 0)
        sizes[lastGrow] += left - given;
}
function paintList(n, r, ctx) {
    if (r.h <= 0)
        return;
    const start = n.cursor >= r.h ? n.cursor - r.h + 1 : 0;
    const accent = n.color ?? 'cyan';
    const active = n.focused !== false;
    for (let row = 0; row < r.h && start + row < n.items.length; row++) {
        const i = start + row;
        const it = n.items[i];
        const sel = i === n.cursor;
        const y = r.y + row;
        ctx.buf.put(r.x, y, sel ? '❯ ' : '  ', ctx.pool.intern(sel && active ? { fg: accent } : undefined));
        const base = sel && active && typeof it.text === 'string' ? { fg: accent } : undefined;
        const hint = it.hint ? stringWidth(it.hint) + 2 : 0;
        const room = Math.max(0, r.w - 2 - hint);
        const line = layoutText(it.text, base, room, 'truncate')[0] ?? [];
        const end = putCells(ctx, r.x + 2, y, line);
        if (it.hint)
            ctx.buf.put(end + 2, y, it.hint, ctx.pool.intern({ dim: true }));
    }
    const mark = ctx.pool.intern({ dim: true });
    if (start > 0 && r.w > 0)
        ctx.buf.put(r.x + r.w - 1, r.y, '↑', mark);
    if (start + r.h < n.items.length && r.w > 0)
        ctx.buf.put(r.x + r.w - 1, r.y + r.h - 1, '↓', mark);
}
function paintLabel(label, labelWidth, focused, r, ctx) {
    if (!label)
        return r.x;
    const s = ctx.pool.intern(focused ? { fg: 'cyan' } : undefined);
    const end = ctx.buf.put(r.x, r.y, label, s);
    return Math.max(end + 1, r.x + (labelWidth ?? 0));
}
function paintInput(n, r, ctx) {
    if (r.h <= 0 || r.w <= 0)
        return;
    const x0 = paintLabel(n.label, n.labelWidth, n.focused, r, ctx);
    const room = Math.max(1, r.x + r.w - x0);
    if (!n.value && !n.focused && n.placeholder) {
        ctx.buf.withClip({ x: x0, y: r.y, w: room, h: 1 }, () => ctx.buf.put(x0, r.y, n.placeholder, ctx.pool.intern({ dim: true })));
        return;
    }
    // The window of the value that keeps the caret in sight.
    const parts = graphemes(n.value);
    const caretAt = Math.max(0, Math.min(n.cursor ?? n.value.length, n.value.length));
    let offset = 0;
    let caretCell = 0;
    const widths = parts.map((g) => (n.secret ? 1 : Math.max(1, Math.min(graphemeWidth(g), 2))));
    parts.forEach((g, i) => {
        if (offset < caretAt)
            caretCell += widths[i];
        offset += g.length;
    });
    const scroll = Math.max(0, caretCell - room + 1);
    ctx.buf.withClip({ x: x0, y: r.y, w: room, h: 1 }, () => {
        let cell = 0;
        parts.forEach((g, i) => {
            if (cell + widths[i] > scroll)
                ctx.buf.putGrapheme(x0 + cell - scroll, r.y, n.secret ? '•' : g, 0);
            cell += widths[i];
        });
        if (!n.value && n.placeholder)
            ctx.buf.put(x0, r.y, n.placeholder, ctx.pool.intern({ dim: true }));
    });
    if (n.focused) {
        const at = { x: x0 + caretCell - scroll, y: r.y };
        if (ctx.buf.inClip(at.x, at.y))
            ctx.cursor = at;
    }
}
function paintSelect(n, r, ctx) {
    if (r.h <= 0)
        return;
    const x0 = paintLabel(n.label, n.labelWidth, n.focused, r, ctx);
    const s = ctx.pool.intern(n.focused ? { fg: 'cyan' } : undefined);
    ctx.buf.put(x0, r.y, `‹ ${n.options[n.index] ?? ''} ›`, s);
}
function paintStatus(n, r, ctx) {
    let x = r.x;
    let y = r.y;
    const room = r.x + r.w;
    const keyStyle = ctx.pool.intern({ inverse: true });
    const labelStyle = ctx.pool.intern({ dim: true });
    for (const it of n.items) {
        const w = stringWidth(it.key) + 2 + 1 + stringWidth(it.label);
        if (x > r.x && x + w > room) {
            x = r.x;
            y++;
        }
        const a = ctx.buf.put(x, y, ` ${it.key} `, keyStyle);
        x = ctx.buf.put(a, y, ` ${it.label}`, labelStyle) + 2;
    }
    if (n.note) {
        if (x > r.x && x + stringWidth(n.note) > room) {
            x = r.x;
            y++;
        }
        ctx.buf.put(x, y, n.note, ctx.pool.intern({ fg: 'green' }));
    }
}
const QR_QUIET = 2;
const buttonWidth = (it) => stringWidth(it.label) + (it.hint ? 2 + stringWidth(it.hint) : 0) + 4;
function paintProgress(n, r, ctx) {
    if (r.h <= 0)
        return;
    const percent = n.value === undefined ? '' : `${Math.round(n.value * 100)}%`;
    const label = n.label ? `${n.label} ` : '';
    const right = percent ? ` ${percent.padStart(4)}` : '';
    const room = Math.max(1, Math.min(r.w - stringWidth(label) - right.length, 60));
    const color = ctx.pool.intern({ fg: n.color ?? 'cyan' });
    const dim = ctx.pool.intern({ dim: true });
    let x = ctx.buf.put(r.x, r.y, label);
    if (n.value === undefined) {
        // No figure to give: a piece that travels, so it is plainly alive and promises nothing.
        ctx.animated = true;
        const piece = Math.max(1, Math.floor(room / 5));
        const at = Math.floor(ctx.now / 80) % (room + piece);
        for (let i = 0; i < room; i++)
            x = ctx.buf.put(x, r.y, i >= at - piece && i < at ? '█' : '░', i >= at - piece && i < at ? color : dim);
        return;
    }
    const full = Math.round(n.value * room);
    for (let i = 0; i < room; i++)
        x = ctx.buf.put(x, r.y, i < full ? '█' : '░', i < full ? color : dim);
    ctx.buf.put(x, r.y, right);
}
function paintButtons(n, r, ctx) {
    const w = n.items.map(buttonWidth);
    const inRow = n.dir !== 'column' && w.reduce((a, b) => a + b, 0) + Math.max(0, w.length - 1) <= r.w;
    let x = r.x;
    let y = r.y;
    n.items.forEach((it, i) => {
        const sel = i === n.cursor && n.focused !== false;
        const width = inRow ? w[i] : Math.min(r.w, Math.max(...w));
        const parts = [{ text: it.label, ...(sel ? { fg: 'cyan', bold: true } : {}) }];
        if (it.hint)
            parts.push({ text: `  ${it.hint}`, dim: true });
        paintNode({
            t: 'box', border: sel ? 'double' : 'round', paddingX: 1,
            ...(sel ? { borderColor: 'cyan' } : { borderColor: 'gray' }),
            children: [{ t: 'text', text: parts, overflow: 'truncate' }],
        }, { x, y, w: width, h: 3 }, ctx);
        if (inRow)
            x += w[i] + 1;
        else
            y += 3;
    });
}
/** Half blocks, black on white with its quiet zone, so a phone reads it on a dark terminal too. */
function paintQr(n, r, ctx) {
    const side = n.size + QR_QUIET * 2;
    const dark = (mx, my) => {
        const cx = mx - QR_QUIET;
        const cy = my - QR_QUIET;
        return cx >= 0 && cy >= 0 && cx < n.size && cy < n.size && n.data[cy * n.size + cx] === '1';
    };
    if (n.big) {
        const black = ctx.pool.intern({ bg: '#000000' });
        for (let row = 0; row < side; row++) {
            for (let col = 0; col < side; col++) {
                const s = dark(col, row) ? black : ctx.pool.intern({ bg: '#ffffff' });
                ctx.buf.putGrapheme(r.x + col * 2, r.y + row, ' ', s);
                ctx.buf.putGrapheme(r.x + col * 2 + 1, r.y + row, ' ', s);
            }
        }
        return;
    }
    for (let row = 0; row * 2 < side; row++) {
        for (let col = 0; col < side; col++) {
            // Always «▀», the top module as text and the bottom one as background: a terminal
            // with line spacing paints the gap in the background, so a dark column stays whole.
            // Dark glyphs on white leave a white line across every module, and readers give up.
            const top = dark(col, row * 2) ? '#000000' : '#ffffff';
            const bottom = row * 2 + 1 < side && dark(col, row * 2 + 1) ? '#000000' : '#ffffff';
            ctx.buf.putGrapheme(r.x + col, r.y + row, '▀', ctx.pool.intern({ fg: top, bg: bottom }));
        }
    }
}
export function paintNode(n, rect, ctx) {
    const r = { ...rect, w: Math.min(rect.w, n.width ?? rect.w), h: Math.min(rect.h, n.height ?? rect.h) };
    ctx.buf.withClip(r, () => {
        const hit = n.hit;
        if (hit && ctx.hits)
            ctx.hits.push({ id: hit, rect: ctx.buf.clipRect });
        switch (n.t) {
            case 'text':
                paintText(n, r, ctx);
                break;
            case 'box':
                paintBox(n, r, ctx);
                break;
            case 'list':
                paintList(n, r, ctx);
                break;
            case 'input':
                paintInput(n, r, ctx);
                break;
            case 'select':
                paintSelect(n, r, ctx);
                break;
            case 'status':
                paintStatus(n, r, ctx);
                break;
            case 'spinner': {
                ctx.animated = true;
                const f = SPINNER_FRAMES[Math.floor(ctx.now / SPINNER_MS) % SPINNER_FRAMES.length];
                const end = ctx.buf.put(r.x, r.y, f, ctx.pool.intern(n.color !== undefined ? { fg: n.color } : undefined));
                if (n.label)
                    ctx.buf.put(end + 1, r.y, n.label);
                break;
            }
            case 'progress':
                paintProgress(n, r, ctx);
                break;
            case 'buttons':
                paintButtons(n, r, ctx);
                break;
            case 'qr':
                paintQr(n, r, ctx);
                break;
            case 'spacer': break;
        }
    });
}
