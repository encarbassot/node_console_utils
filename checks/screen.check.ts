// Cells and bytes: widths, the buffer, the diff, the components, and giving the
// terminal back. Everything goes through FakeTerminal, which shows what a real
// terminal would show for the bytes we wrote.
import assert from 'node:assert/strict'
import { column, input, list, row, select, spacer, spinner, statusBar, text, type InputEvent, type Node } from '../src/contract.ts'
import { App, type Screen } from '../src/app.ts'
import { ScreenBuffer, StylePool, renderDiff } from '../src/buffer.ts'
import { LEAVE, Terminal, detectColorMode } from '../src/terminal.ts'
import { FakeTerminal, type FakeOptions } from '../src/testing.ts'
import { graphemeWidth, graphemes, stringWidth } from '../src/width.ts'

// A mounted terminal traps console.*, as it would in a real run.
const say = console.log.bind(console)
let failed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); say(`  ok  ${name}`) } catch (err) { failed++; say(`  FAIL ${name}\n       ${err instanceof Error ? err.stack : err}`) }
}

function mount(view: () => Node, opts: FakeOptions = {}, onEvent?: (ev: InputEvent) => void) {
  const t = new FakeTerminal(opts)
  const app = new App<string | void>({ io: t.io })
  const screen: Screen = { view, ...(onEvent ? { onEvent } : {}) }
  const done = app.run(screen)
  return { t, app, done }
}
const paint = async (node: Node, opts: FakeOptions = { cols: 40, rows: 10 }) => {
  const m = mount(() => node, opts)
  await m.t.settle()
  return m.t
}

// ── Width ──

await check('width: CJK, emoji and friends', () => {
  for (const [s, w] of [
    ['a', 1], ['ñ', 1], ['é', 1], ['日', 2], ['本語', 4], ['한', 2], ['ｱ', 1], ['Ａ', 2], ['　', 2],
    ['😀', 2], ['👍🏽', 2], ['👨‍👩‍👧', 2], ['🇪🇸', 2], ['1️⃣', 2], ['❤️', 2], ['❤', 1], ['☎︎', 1], ['⌚', 2], ['─', 1], ['❯', 1], ['●', 1],
    ['​', 0], ['́', 0], ['が', 2], ['한글', 4],
  ] as const) assert.equal(stringWidth(s), w, JSON.stringify(s))
})

await check('graphemes: one thing on screen is one thing here', () => {
  assert.deepEqual(graphemes('a👨‍👩‍👧é🇪🇸'), ['a', '👨‍👩‍👧', 'é', '🇪🇸'])
  assert.equal(graphemeWidth('🇪🇸'), 2)
})

// ── Buffer ──

await check('buffer: a wide grapheme takes two cells; half overwritten, the other half blanks', () => {
  const b = new ScreenBuffer(6, 1)
  b.put(0, 0, '日本')
  assert.equal(b.rowText(0), '日本  ')
  b.put(1, 0, 'x')                    // over the right half of 日
  assert.equal(b.rowText(0), ' x本  ')
  b.put(2, 0, 'y')                    // over the left half of 本
  assert.equal(b.rowText(0), ' xy   ')
})

await check('buffer: a wide grapheme cut by the edge or a clip becomes a blank', () => {
  const b = new ScreenBuffer(3, 1)
  b.put(2, 0, '日')
  assert.equal(b.rowText(0), '   ')
  const c = new ScreenBuffer(6, 1)
  c.fill({ x: 0, y: 0, w: 6, h: 1 }, '.')
  c.withClip({ x: 1, y: 0, w: 2, h: 1 }, () => c.put(0, 0, '日本語'))
  assert.equal(c.rowText(0), '.  ...')
})

await check('buffer: nothing crosses a clip, nothing crosses the screen', () => {
  const b = new ScreenBuffer(5, 2)
  b.withClip({ x: 1, y: 0, w: 2, h: 1 }, () => { b.put(-3, 0, 'abcdefghij'); b.put(1, 1, 'zzz') })
  assert.equal(b.rowText(0), ' ef  ')
  assert.equal(b.rowText(1), '     ')
  b.put(3, 1, 'abcdef')
  assert.equal(b.rowText(1), '   ab')
})

await check('buffer: escape sequences and bidi cannot get in', () => {
  const b = new ScreenBuffer(30, 1)
  b.put(0, 0, 'a\x1b[31m\x1b]52;c;aGk=\x07‮b\x9b2J')
  assert.equal(b.rowText(0).trimEnd(), 'a[31m]52;c;aGk=b2J')
})

// ── Diff ──

await check('diff: identical frames write nothing, one cell writes one cell', () => {
  const pool = new StylePool('truecolor')
  const a = new ScreenBuffer(20, 3)
  a.put(0, 0, 'hola mundo')
  const b = new ScreenBuffer(20, 3)
  b.put(0, 0, 'hola mundo')
  assert.equal(renderDiff(a, b, pool), '')
  b.put(5, 0, 'M')
  assert.equal(renderDiff(a, b, pool), '\x1b[1;6HM')
  const c = new ScreenBuffer(20, 3)
  c.put(0, 0, 'hola mundo')
  c.put(5, 2, 'x', pool.intern({ fg: 'red', bold: true }))
  assert.equal(renderDiff(a, c, pool), `\x1b[3;6H\x1b[0;1;31mx\x1b[0m`)
})

await check('diff: contiguous cells need one move; multi-code-point graphemes re-anchor the next cell', () => {
  const pool = new StylePool('truecolor')
  const a = new ScreenBuffer(10, 1)
  const b = new ScreenBuffer(10, 1)
  b.put(2, 0, 'abc')
  assert.equal(renderDiff(a, b, pool), '\x1b[1;3Habc')
  const c = new ScreenBuffer(10, 1)
  c.put(0, 0, '日x')
  assert.equal(renderDiff(a, c, pool), '\x1b[1;1H日x')
  const d = new ScreenBuffer(10, 1)
  d.put(0, 0, '👨‍👩‍👧x')
  assert.equal(renderDiff(a, d, pool), '\x1b[1;1H👨‍👩‍👧\x1b[1;3Hx')
})

await check('diff: any sequence of frames leaves the glass equal to the last frame', () => {
  let seed = 11
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  const words = ['hola', '日本語', '😀', 'x', '👨‍👩‍👧', '🇪🇸', 'é', '─', '  ', 'ñandú', '한글', '❤️']
  const t = new FakeTerminal({ cols: 24, rows: 6 })
  const pool = new StylePool('truecolor')
  const styles = [0, pool.intern({ fg: 'red' }), pool.intern({ bold: true }), pool.intern({ bg: '#102030', inverse: true })]
  let prev: ScreenBuffer | null = null
  for (let frame = 0; frame < 300; frame++) {
    const b = new ScreenBuffer(24, 6)
    for (let i = rnd(8); i >= 0; i--) b.put(rnd(26) - 1, rnd(6), words[rnd(words.length)]!, styles[rnd(styles.length)]!)
    t.io.stdout.write(renderDiff(prev, b, pool))
    for (let y = 0; y < 6; y++) assert.equal(t.line(y), b.rowText(y).trimEnd(), `frame ${frame} row ${y}`)
    prev = b
  }
  assert.deepEqual(t.unknown, [])
})

await check('colors: names, hex and palette, down to what the terminal has', () => {
  const sgr = (mode: 'truecolor' | '256' | '16' | 'none', fg: string | number) => { const p = new StylePool(mode); return p.sgr(p.intern({ fg })) }
  assert.equal(sgr('truecolor', '#ff8000'), '\x1b[0;38;2;255;128;0m')
  assert.equal(sgr('256', '#ff8000'), '\x1b[0;38;5;214m')
  assert.equal(sgr('16', '#ff0000'), '\x1b[0;91m')
  assert.equal(sgr('16', 'gray'), '\x1b[0;90m')
  assert.equal(sgr('truecolor', 'cyan'), '\x1b[0;36m')
  assert.equal(sgr('none', 'red'), '\x1b[0m')
  assert.equal(detectColorMode({ NO_COLOR: '1', COLORTERM: 'truecolor' }), 'none')
  assert.equal(detectColorMode({ TERM: 'dumb' }), 'none')
  assert.equal(detectColorMode({ COLORTERM: 'truecolor' }), 'truecolor')
  assert.equal(detectColorMode({ WT_SESSION: 'x' }), 'truecolor')
  assert.equal(detectColorMode({ TERM: 'xterm-256color' }), '256')
  assert.equal(detectColorMode({ TERM: 'xterm' }), '16')
})

// ── Components ──

await check('text: wraps at spaces, truncates with …, keeps newlines; spans keep their style', async () => {
  const t = await paint(column([
    text('una frase bastante larga para este ancho', { width: 12 }),
    text('uno\ndos', { width: 12 }),
    text('recortada por el final', { width: 10, overflow: 'truncate' }),
    text([{ text: 'rojo', fg: 'red' }, { text: ' normal' }]),
  ]))
  assert.deepEqual(t.screen().split('\n'), ['una frase', 'bastante', 'larga para', 'este ancho', 'uno', 'dos', 'recortada…', 'rojo normal'])
  assert.equal(t.style(0, 7), '31')
  assert.equal(t.style(5, 7), '')
})

await check('text: CJK wraps by cells', async () => {
  const t = await paint(text('日本語のテキスト', { width: 6 }))
  assert.deepEqual(t.screen().split('\n'), ['日本語', 'のテキ', 'スト'])
})

await check('box: border, title, padding, column and row, grow', async () => {
  const t = await paint(column([
    column([text('dentro')], { border: 'round', paddingX: 1, title: 'caja', borderColor: 'cyan', width: 20 }),
    row([text('izq'), column([], { grow: 1 }), text('der')], { width: 20 }),
    column([], { grow: 1 }),
    text('abajo'),
  ]), { cols: 30, rows: 8 })
  assert.deepEqual(t.screen().split('\n'), [
    '╭─ caja ───────────╮',
    '│ dentro           │',
    '╰──────────────────╯',
    'izq              der',
    '',
    '',
    '',
    'abajo',
  ])
  assert.equal(t.style(0, 0), '36')
})

await check('list: marker on the cursor, scrolls to keep it in sight, hints, overflow marks', async () => {
  const t = await paint(list({ items: ['a', 'b', { text: 'c', hint: 'pista' }, 'd', 'e', 'f'], cursor: 2, height: 3 }))
  assert.deepEqual(t.screen().split('\n'), ['  a', '  b', '❯ c  pista'.padEnd(39) + '↓'])
  const u = await paint(list({ items: ['a', 'b', 'c', 'd', 'e', 'f'], cursor: 4, height: 3 }))
  assert.deepEqual(u.screen().split('\n'), ['  c'.padEnd(39) + '↑', '  d', '❯ e'.padEnd(39) + '↓'])
  const v = await paint(list({ items: ['a'], cursor: -1 }))
  assert.equal(v.line(0), '  a')
})

await check('input: label, real cursor, secret, placeholder, scrolls to the caret', async () => {
  const t = await paint(input({ label: 'Nombre:', value: 'ana', cursor: 1, focused: true }))
  assert.equal(t.line(0), 'Nombre: ana')
  assert.deepEqual(t.cursor, { x: 9, y: 0 })
  assert.equal(t.mode('25'), true)
  const s = await paint(input({ value: 'clave', secret: true, focused: true }))
  assert.equal(s.line(0), '•••••')
  assert.equal(s.raw.includes('clave'), false)
  const p = await paint(input({ value: '', placeholder: 'escribe', focused: false }))
  assert.equal(p.line(0), 'escribe')
  assert.equal(p.mode('25'), false)
  const w = await paint(input({ value: 'abcdefghij', focused: true, width: 5 }))
  assert.equal(w.line(0), 'ghij')
  assert.deepEqual(w.cursor, { x: 4, y: 0 })
  const c = await paint(input({ value: '日本語', focused: true }))
  assert.deepEqual(c.cursor, { x: 6, y: 0 })
})

await check('select, spinner, status bar', async () => {
  const t = await paint(column([
    select({ label: 'TLS:', options: ['acme', 'none'], index: 1, focused: true }),
    spinner('Cargando', { color: 'cyan' }),
    spacer(),
    statusBar([{ key: 'A', label: 'uno' }, { key: 'Esc', label: 'volver' }], { note: 'hecho' }),
  ]))
  assert.deepEqual(t.screen().replace(/^[|/\\-] /m, '* ').split('\n'), ['TLS: ‹ none ›', '* Cargando', '', ' A  uno   Esc  volver  hecho'])
  assert.equal(t.style(0, 3), '7')
  const small = await paint(statusBar([{ key: 'A', label: 'uno' }, { key: 'B', label: 'dos' }]), { cols: 10, rows: 3 })
  assert.deepEqual(small.screen().split('\n'), [' A  uno', ' B  dos'])
})

await check('spinner: animates by itself, and only while on screen', async () => {
  let at = 0
  const t = new FakeTerminal({ cols: 10, rows: 2 })
  const app = new App({ io: t.io, now: () => at })
  void app.run({ view: () => spinner() })
  await t.settle()
  assert.equal(t.cell(0, 0), '|')
  at = 90
  await t.settle(110)
  assert.equal(t.cell(0, 0), '/')
  const raw = t.raw.length
  at = 180
  app.exit(undefined)
  await t.settle(110)
  assert.equal(t.raw.length > raw, true)            // the leave sequence…
  assert.equal(t.cell(0, 0), '/')                   // …and no frame after it
})

// ── The app and its terminal ──

await check('start: alt screen, raw, cursor hidden, no wrap, bracketed paste', async () => {
  const { t } = mount(() => text('x'))
  await t.settle()
  assert.equal(t.altScreen, true)
  assert.equal(t.rawMode, true)
  assert.equal(t.mode('25'), false)
  assert.equal(t.mode('7'), false)
  assert.equal(t.mode('2004'), true)
  assert.deepEqual(t.unknown, [])
})

const assertRestored = (t: FakeTerminal) => {
  assert.equal(t.altScreen, false, 'alt screen')
  assert.equal(t.rawMode, false, 'raw mode')
  assert.equal(t.mode('25'), true, 'cursor')
  assert.equal(t.mode('7'), true, 'wrap')
  assert.equal(t.mode('2004'), false, 'paste')
  assert.equal(t.dataListeners(), 0, 'stdin listener')
}

await check('exit: everything back, once, and the promise answers', async () => {
  const { t, app, done } = mount(() => text('x'))
  await t.settle()
  app.exit('fin')
  assertRestored(t)
  assert.equal(await done, 'fin')
  for (const ev of ['exit', 'uncaughtException', 'unhandledRejection', 'SIGTERM']) assert.equal(t.listeners(ev), 0, ev)
  const n = t.raw.length
  app.term.restore()
  assert.equal(t.raw.length, n)
})

await check('Ctrl+C with no handler leaves; with one it is the screen\'s', async () => {
  const { t, done } = mount(() => text('x'))
  await t.settle()
  t.press('ctrl+c')
  await done
  assertRestored(t)
  const u = new FakeTerminal()
  const app = new App({ io: u.io })
  let hits = 0
  void app.run({ view: () => text('x'), onInterrupt: () => { hits++ } })
  await u.settle()
  u.press('ctrl+c')
  assert.equal(hits, 1)
  assert.equal(u.altScreen, true)
})

for (const [name, sig, code, platform] of [
  ['SIGTERM', 'SIGTERM', 143, 'linux'], ['SIGHUP', 'SIGHUP', 129, 'darwin'], ['SIGINT', 'SIGINT', 130, 'linux'],
  ['Windows SIGBREAK', 'SIGBREAK', 149, 'win32'], ['Windows SIGTERM', 'SIGTERM', 143, 'win32'],
] as const) {
  await check(`signal ${name}: terminal back, exit ${code}`, async () => {
    const { t } = mount(() => text('x'), { platform })
    await t.settle()
    t.signal(sig)
    assertRestored(t)
    assert.deepEqual(t.exits, [code])
  })
}

await check('fatal: uncaught error and unhandled rejection restore first, then say why', async () => {
  for (const ev of ['uncaughtException', 'unhandledRejection']) {
    const { t, app } = mount(() => text('x'))
    await t.settle()
    console.log('captured line')                    // into the trap, not over the frame
    assert.equal(app.term.captured.length, 1)
    t.signal(ev, new Error('boom'))
    assertRestored(t)
    assert.deepEqual(t.exits, [1])
    assert.match(t.errors, /captured line/)
    assert.match(t.errors, /boom/)
  }
})

await check('a screen that throws: terminal back, the error reaches the caller', async () => {
  const { t, done } = mount(() => text('x'), {}, () => { throw new Error('en onEvent') })
  await t.settle()
  t.press('a')
  await assert.rejects(done, /en onEvent/)
  assertRestored(t)
  const v = mount(() => { throw new Error('en view') })
  await assert.rejects(v.done, /en view/)
  assertRestored(v.t)
})

await check('the exit handler restores whatever else happened, and bytes match the published sequence', async () => {
  const t = new FakeTerminal()
  const term = new Terminal(t.io, { onEvent: () => {}, onInvalidate: () => {} })
  term.start()
  t.signal('exit')
  assertRestored(t)
  assert.equal(t.lastWrite, LEAVE)
  term.stop()
})

await check('Windows: no POSIX signals, Ctrl+Z is a key, escape is still decoded', async () => {
  const seen: string[] = []
  const { t } = mount(() => text('x'), { platform: 'win32' }, (ev) => { if (ev.type === 'key') seen.push(ev.key.name) })
  await t.settle()
  assert.equal(t.listeners('SIGTSTP'), 0)
  assert.equal(t.listeners('SIGHUP'), 0)
  t.press('ctrl+z')
  t.send('\x1b[[A')                                 // F1 from a Windows console
  assert.deepEqual(seen, ['z', 'f1'])
  assert.deepEqual(t.killed, [])
})

await check('Ctrl+Z on POSIX: terminal back, stop ourselves; SIGCONT repaints all', async () => {
  const seen: string[] = []
  const { t } = mount(() => text('hola'), { platform: 'linux' }, (ev) => { if (ev.type === 'key') seen.push(ev.key.name) })
  await t.settle()
  t.press('ctrl+z')
  assertRestored(t)
  assert.deepEqual(t.killed, ['SIGSTOP'])
  assert.deepEqual(seen, [])
  t.signal('SIGCONT')
  await t.settle()
  assert.equal(t.altScreen, true)
  assert.equal(t.rawMode, true)
  assert.equal(t.line(0), 'hola')
  t.press('a')
  assert.deepEqual(seen, ['a'])
})

await check('a real Esc after the timeout; an arrow in two chunks is not an Esc', async () => {
  const seen: string[] = []
  const { t } = mount(() => text('x'), {}, (ev) => { if (ev.type === 'key') seen.push(ev.key.name) })
  await t.settle()
  t.press('escape')
  assert.deepEqual(seen, [])
  await t.settle(70)
  assert.deepEqual(seen, ['escape'])
  t.send('\x1b')
  await t.settle(5)
  t.send('[A')
  await t.settle(70)
  assert.deepEqual(seen, ['escape', 'up'])
})

await check('paints only the difference; resize repaints all, at the new size', async () => {
  let label = 'uno'
  const { t, app } = mount(() => column([text(label), text('fijo'), text('—'.repeat(200), { overflow: 'truncate' })]), { cols: 20, rows: 5 })
  await t.settle()
  assert.equal(t.line(1), 'fijo')
  const before = t.raw.length
  app.invalidate()
  await t.settle()
  assert.equal(t.raw.length, before, 'no change, no bytes')
  label = 'dos'
  app.invalidate()
  await t.settle()
  assert.equal(t.line(0), 'dos')
  assert.equal(t.lastWrite.includes('fijo'), false)
  assert.equal(t.raw.length - before < 40, true, `wrote ${t.raw.length - before} bytes`)
  t.resize(10, 3)
  await t.settle()
  assert.deepEqual(t.screen().split('\n'), ['dos', 'fijo', `${'—'.repeat(9)}…`])
  t.resize(1, 1)
  await t.settle()
  t.resize(30, 3)
  await t.settle()
  assert.equal(t.line(2).endsWith('…'), true)
  assert.deepEqual(t.unknown, [])
})

await check('resize reaches the screen as an event', async () => {
  const seen: unknown[] = []
  const { t } = mount(() => text('x'), {}, (ev) => seen.push(ev))
  await t.settle()
  t.resize(100, 50)
  assert.deepEqual(seen, [{ type: 'resize', cols: 100, rows: 50 }])
})

await check('a paste reaches the screen whole', async () => {
  const seen: unknown[] = []
  const { t } = mount(() => text('x'), {}, (ev) => seen.push(ev))
  await t.settle()
  t.send('\x1b[200~hola\nmundo\x1b[201~')
  assert.deepEqual(seen, [{ type: 'paste', text: 'hola\nmundo' }])
})

await check('lend: the terminal is someone else\'s, and comes back painted', async () => {
  const seen: string[] = []
  const { t, app } = mount(() => text('propia'), {}, (ev) => { if (ev.type === 'key') seen.push(ev.key.name) })
  await t.settle()
  const answer = await app.lend(async () => {
    assert.equal(t.rawMode, false)
    assert.equal(t.altScreen, true, 'stays in the alt screen')
    assert.equal(t.mode('2004'), false)
    assert.equal(t.mode('7'), true)
    assert.equal(t.mode('25'), true)
    assert.equal(t.dataListeners(), 0)
    assert.equal(t.contains('propia'), false)
    t.press('a')
    app.invalidate()
    await t.settle()
    assert.equal(t.contains('propia'), false, 'no frames while lent')
    t.signal('SIGCONT')
    assert.equal(t.rawMode, false)
    return 42
  })
  assert.equal(answer, 42)
  await t.settle()
  assert.equal(t.rawMode, true)
  assert.equal(t.line(0), 'propia')
  assert.equal(t.mode('2004'), true)
  t.press('b')
  assert.deepEqual(seen, ['b'])
})

if (failed) { say(`\n${failed} failed`); process.exit(1) }
say('\nscreen ok')
process.exit(0)
