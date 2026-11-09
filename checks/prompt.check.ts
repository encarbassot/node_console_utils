// Questions in the flow of the terminal, the new components, and the panel for scripts.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buttons, buttonsKey, checkView, column, progress, qr, text, type Key, type Node } from '../src/contract.ts'
import { App } from '../src/app.ts'
import { Prompts } from '../src/prompt.ts'
import { renderOnce, runPanel, stepOf } from '../src/script.ts'
import { FakeTerminal } from '../src/testing.ts'

const say = console.log.bind(console)
let failed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); say(`  ok  ${name}`) } catch (err) { failed++; say(`  FAIL ${name}\n       ${err instanceof Error ? err.stack : err}`) }
}
const k = (name: string, m: Partial<Key> = {}): Key => ({ name, ctrl: false, alt: false, shift: false, meta: false, ...m })
const paint = async (node: Node, cols = 60, rows = 30) => {
  const t = new FakeTerminal({ cols, rows })
  void new App({ io: t.io }).run({ view: () => node })
  await t.settle()
  return t
}

await check('progress: fills to its value, says the figure, never past the width', async () => {
  const t = await paint(progress({ value: 0.5, label: 'Copiando' }), 40)
  assert.match(t.line(0), /^Copiando █+░+ +50%$/)
  const bar = t.line(0).match(/█+/)![0].length
  assert.equal(bar, t.line(0).match(/░+/)![0].length)
  assert.equal((await paint(progress({ value: 1 }), 20)).line(0).includes('░'), false)
  assert.match((await paint(progress({ value: 0 }), 20)).line(0), /^░+ +0%$/)
  assert.equal((await paint(progress({ value: 0.5, label: 'x' }), 12)).line(0).length <= 12, true)
})

await check('progress with no figure moves by itself and promises nothing', async () => {
  const t = await paint(progress({ label: 'Trabajando' }), 40)
  assert.doesNotMatch(t.line(0), /%/)
  const a = t.line(0)
  await t.settle(200)
  assert.notEqual(t.line(0), a)
})

await check('buttons: boxes in a row, the selected one stands out, stacked when they do not fit', async () => {
  const t = await paint(buttons({ items: ['Uno', { label: 'Dos', hint: 'pista' }], cursor: 1 }), 60)
  assert.deepEqual(t.screen().split('\n').map((l) => l.trimEnd()), ['╭─────╮ ╔════════════╗', '│ Uno │ ║ Dos  pista ║', '╰─────╯ ╚════════════╝'])
  assert.match(t.style(10, 1), /36/)
  const s = await paint(buttons({ items: ['Una opción bastante larga', 'Otra opción también larga'] }), 30)
  assert.equal(s.screen().split('\n').length, 6)
  assert.equal(s.cell(0, 0), '╔')
  assert.equal(s.cell(0, 3), '╭')
  assert.equal(buttonsKey(0, k('right'), 3), 1)
  assert.equal(buttonsKey(0, k('left'), 3), 2)
  assert.equal(buttonsKey(2, k('down'), 3), 0)
  assert.equal(buttonsKey(1, k('tab', { shift: true }), 3), 0)
  assert.equal(buttonsKey(1, k('a'), 3), 1)
})

await check('qr: half blocks with a quiet zone, the top module as text and the bottom as background, the modules exact', async () => {
  const size = 5
  const data = '1010101010101010101010101'
  const t = await paint(qr(size, data), 20, 10)
  const side = size + 4
  const rows = Math.ceil(side / 2)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < side; x++) {
      const top = y * 2 - 2 >= 0 && y * 2 - 2 < size && x - 2 >= 0 && x - 2 < size && data[(y * 2 - 2) * size + x - 2] === '1'
      const bottom = y * 2 - 1 >= 0 && y * 2 - 1 < size && x - 2 >= 0 && x - 2 < size && data[(y * 2 - 1) * size + x - 2] === '1'
      assert.equal(t.cell(x, y), '▀', `cell ${x},${y}`)
      assert.match(t.style(x, y), top ? /38;2;0;0;0/ : /38;2;255;255;255/, `cell ${x},${y} top`)
      assert.match(t.style(x, y), bottom ? /48;2;0;0;0/ : /48;2;255;255;255/, `cell ${x},${y} bottom`)
    }
  }
})

await check('qr big: two columns per module on one row, solid colour, no glyphs', async () => {
  const t = await paint(qr(1, '1', { big: true }), 12, 6)
  assert.equal(t.screen(), '')
  assert.match(t.style(4, 2), /48;2;0;0;0/)
  assert.match(t.style(5, 2), /48;2;0;0;0/)
  assert.match(t.style(3, 2), /48;2;255;255;255/)
  assert.match(t.style(6, 2), /48;2;255;255;255/)
  assert.match(t.style(0, 0), /48;2;255;255;255/)
  assert.deepEqual(t.unknown, [])
})

await check('the new nodes pass the boundary only as they should', () => {
  assert.equal((checkView(progress({ value: 7 })) as { value: number }).value, 1)
  assert.throws(() => checkView({ t: 'qr', size: 2, data: '101' }), /size×size/)
  assert.throws(() => checkView({ t: 'qr', size: 1, data: '\x1b' }), /size×size/)
  assert.throws(() => checkView({ t: 'buttons' }), /need items/)
  const b = checkView({ t: 'buttons', cursor: 0, items: [{ label: 'a\x1b[2J', onClick: 'x' }] }) as { items: Record<string, unknown>[] }
  assert.deepEqual(b.items, [{ label: 'a[2J' }])
})

function prompts(cols = 60, rows = 12) {
  const t = new FakeTerminal({ cols, rows })
  t.io.stdout.write('antes\r\n')
  return { t, p: new Prompts(t.io) }
}

await check('input: types, checks, and leaves the answer as a line; stays in the flow', async () => {
  const { t, p } = prompts()
  const answer = p.input({ label: 'Correo:', check: (v) => (v.includes('@') ? null : 'Mal escrito.') })
  await t.settle()
  assert.equal(t.altScreen, false)
  assert.equal(t.rawMode, true)
  t.send('ana')
  await t.settle()
  assert.match(t.screen(), /Correo: ana/)
  t.press('enter')
  await t.settle()
  assert.match(t.screen(), /Mal escrito\./)
  t.send('@x.y')
  await t.settle()
  assert.doesNotMatch(t.screen(), /Mal escrito/)
  t.press('enter')
  assert.equal(await answer, 'ana@x.y')
  p.stop()
  assert.deepEqual(t.screen().split('\n'), ['antes', '✓ Correo: ana@x.y'])
  assert.equal(t.rawMode, false)
  assert.equal(t.mode('2004'), false)
})

await check('a secret never reaches the terminal, not even in its line', async () => {
  const { t, p } = prompts()
  const a = p.input({ label: 'Clave:', secret: true })
  t.send('hunter2\r')
  assert.equal(await a, 'hunter2')
  p.stop()
  assert.equal(t.raw.includes('hunter2'), false)
  assert.match(t.screen(), /Clave: •+/)
})

await check('choose: boxes with the arrows, a list with --list, Enter takes it', async () => {
  const { t, p } = prompts()
  const a = p.choose({ title: 'Qué', items: ['Uno', 'Dos', 'Tres'] })
  await t.settle()
  assert.match(t.screen(), /╔═+╗/)
  t.press('right', 'right')
  await t.settle()
  t.press('enter')
  assert.equal(await a, 2)
  const b = p.choose({ title: 'Lista', items: ['x', 'y'], list: true })
  await t.settle()
  assert.match(t.screen(), /❯ x/)
  t.press('down', 'enter')
  assert.equal(await b, 1)
  p.stop()
  assert.match(t.screen(), /✓ Qué Tres\n✓ Lista y/)
})

await check('confirm, and Esc or Ctrl+C is «cancelled», not «no»', async () => {
  const { t, p } = prompts()
  const y = p.confirm('¿Seguro?')
  t.press('enter')
  assert.equal(await y, true)
  const n = p.confirm('¿Seguro?', { defaultNo: true })
  t.press('enter')
  assert.equal(await n, false)
  const c = p.confirm('¿Seguro?')
  t.press('ctrl+c')
  assert.equal(await c, null)
  const e = p.input({ label: 'x' })
  t.send('\x1b')
  await t.settle(70)
  assert.equal(await e, null)
  p.stop()
  assert.match(t.screen(), /Cancelado\./)
})

await check('a screen of your own: animates, finishes by itself, leaves no trace unless asked', async () => {
  const { t, p } = prompts()
  let undone = 0
  const a = p.screen<string>({
    view: () => column([text('Paso')]),
    onShow: (finish) => { setTimeout(() => finish('listo'), 10); return () => { undone++ } },
  })
  await t.settle()
  assert.equal(await a, 'listo')
  assert.equal(undone, 1)
  p.stop()
  assert.equal(t.screen(), 'antes')
})

await check('stepOf: what deploy scripts already write', () => {
  assert.equal(stepOf('==> Installing deps'), 'Installing deps')
  assert.equal(stepOf('→ control panel (x)'), 'control panel (x)')
  assert.equal(stepOf('  ▸ Node 22'), 'Node 22')
  assert.equal(stepOf('### Build'), 'Build')
  assert.equal(stepOf('plain line'), null)
  assert.equal(stepOf('a → b'), null)
})

const script = (s: string) => ['bash', '-c', s]
const logIn = () => join(mkdtempSync(join(tmpdir(), 'mtui-check-')), 'log')

await check('run: steps with ✓, its exit code, everything in the log', async () => {
  const t = new FakeTerminal({ cols: 70, rows: 16 })
  const log = logIn()
  const code = await runPanel('Despliegue', script('echo "==> Uno"; echo línea; echo "==> Dos"; printf "\\033[31mrojo\\033[0m\\n"'), { io: t.io, log })
  assert.equal(code, 0)
  const s = t.history()
  assert.match(s, /✓ Uno {2}\d+ s/)
  assert.match(s, /✓ Dos {2}\d+ s/)
  assert.match(s, /✓ Despliegue {2}\d+ s/)
  assert.doesNotMatch(s, /rojo/, 'a finished step folds its lines')
  assert.equal(t.mode('7'), true)
  assert.equal(t.mode('25'), true)
  assert.deepEqual(t.unknown, [])
  const saved = readFileSync(log, 'utf-8')
  assert.match(saved, /línea/)
  assert.match(saved, /==> Dos/)
})

await check('run: a failure says where, what it said, its code and the log', async () => {
  const t = new FakeTerminal({ cols: 300, rows: 16 })
  const log = logIn()
  const code = await runPanel('Despliegue', script('echo "==> Compilar"; echo "error: falta algo" >&2; exit 7'), { io: t.io, log })
  assert.equal(code, 7)
  const s = t.history()
  assert.match(s, /✗ Compilar {2}salió con 7/)
  assert.match(s, /error: falta algo/)
  assert.ok(s.includes(`Registro completo: ${log}`))
  assert.deepEqual(t.unknown, [])
})

await check('run: a command that does not exist, and escape codes in its output stay out of the panel', async () => {
  const t = new FakeTerminal({ cols: 70, rows: 16 })
  assert.equal(await runPanel('Nada', ['/no/existe'], { io: t.io, log: logIn() }), 127)
  const u = new FakeTerminal({ cols: 70, rows: 16 })
  await runPanel('Eco', script('printf "\\033[2J\\033]52;c;aGk=\\007texto\\n"; exit 1'), { io: u.io, log: logIn() })
  assert.equal(/\x1b\]/.test(u.raw), false)
  assert.match(u.history(), /texto/)
})

await check('run without a terminal passes the output through, untouched', async () => {
  const t = new FakeTerminal({ cols: 70, rows: 16 })
  ;(t.io.stdout as { isTTY?: boolean }).isTTY = false
  assert.equal(await runPanel('Cron', script('echo "==> Uno"; echo dos'), { io: t.io, log: logIn() }), 0)
  assert.equal(/\x1b/.test(t.raw), false)
  assert.match(t.history(), /==> Uno/)
  assert.doesNotMatch(t.history(), /✓/)
})

await check('renderOnce: a box as plain text, wherever stdout goes', () => {
  const out = renderOnce(column([text('Hola')], { border: 'round', title: 'T', paddingX: 1 }), 12, 'plain')
  assert.deepEqual(out.trimEnd().split('\n').map((l) => l.trimEnd()), ['╭─ T ──────╮', '│ Hola     │', '╰──────────╯'])
  assert.equal(/\x1b/.test(out), false)
})

if (failed) { say(`\n${failed} failed`); process.exit(1) }
say('\nprompt ok')
process.exit(0)
