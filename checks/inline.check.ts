// A region in the flow of the terminal: relative moves only, nothing absolute,
// the scrollback kept, and a child's Ctrl+C not ending us.
import assert from 'node:assert/strict'
import { column, text } from '../src/contract.ts'
import { InlineRegion } from '../src/inline.ts'
import { Terminal } from '../src/terminal.ts'
import { FakeTerminal, type FakeOptions } from '../src/testing.ts'

const say = console.log.bind(console)
let failed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); say(`  ok  ${name}`) } catch (err) { failed++; say(`  FAIL ${name}\n       ${err instanceof Error ? err.stack : err}`) }
}

function mount(opts: FakeOptions = { cols: 30, rows: 8 }, invalidate: () => void = () => {}) {
  const t = new FakeTerminal(opts)
  t.io.stdout.write('antes\r\n')
  const term = new Terminal(t.io, { onEvent: () => {}, onInvalidate: invalidate }, { inline: true })
  term.start()
  return { t, term, region: new InlineRegion(term) }
}

await check('holds the terminal without the alternate screen; what was there stays', () => {
  const { t, term } = mount()
  assert.equal(t.altScreen, false)
  assert.equal(t.rawMode, true)
  assert.equal(t.mode('2004'), true)
  assert.equal(t.mode('7'), false)
  assert.equal(t.line(0), 'antes')
  term.stop()
  assert.equal(t.rawMode, false)
  assert.equal(t.mode('2004'), false)
  assert.equal(t.mode('7'), true)
  assert.equal(t.raw.includes('1049'), false)
})

await check('paints below, repaints in place, grows and shrinks', () => {
  const { t, region } = mount()
  region.drawNode(text('uno'))
  assert.deepEqual(t.screen().split('\n'), ['antes', 'uno'])
  region.drawNode(column([text('uno'), text('dos'), text('tres')]))
  assert.deepEqual(t.screen().split('\n'), ['antes', 'uno', 'dos', 'tres'])
  region.drawNode(text('otro'))
  assert.deepEqual(t.screen().split('\n'), ['antes', 'otro'])
  assert.equal(/\x1b\[\d+;\d+H|\x1b\[2J/.test(t.raw), false, 'nothing absolute')
  assert.deepEqual(t.unknown, [])
})

await check('only the rows that changed are written', () => {
  const { t, region } = mount()
  region.drawNode(column([text('fija'), text('a')]))
  region.drawNode(column([text('fija'), text('b')]))
  assert.equal(t.lastWrite.includes('fija'), false)
  assert.equal(t.lastWrite.includes('b'), true)
})

await check('the cursor goes where the paint says, and shows only then', () => {
  const { t, region } = mount()
  region.draw(3, (ctx) => { ctx.buf.put(0, 0, 'abc'); ctx.buf.put(0, 2, 'xyz'); ctx.cursor = { x: 2, y: 0 } })
  assert.deepEqual(t.cursor, { x: 2, y: 1 })
  assert.equal(t.mode('25'), true)
  region.draw(3, (ctx) => { ctx.buf.put(0, 0, 'abd'); ctx.buf.put(0, 2, 'xyz'); ctx.cursor = { x: 1, y: 2 } })
  assert.deepEqual(t.cursor, { x: 1, y: 3 })
  assert.equal(t.line(1), 'abd')
  region.draw(1, (ctx) => { ctx.buf.put(0, 0, 'z') })
  assert.equal(t.mode('25'), false)
})

await check('commit: stays above, next draw below; clear: gone', () => {
  const { t, region } = mount()
  region.drawNode(column([text('queda'), text('también')]))
  region.commit()
  region.drawNode(text('nueva'))
  assert.deepEqual(t.screen().split('\n'), ['antes', 'queda', 'también', 'nueva'])
  region.clear()
  assert.deepEqual(t.screen().split('\n'), ['antes', 'queda', 'también'])
})

await check('at the bottom it scrolls, and the scrollback keeps what went', () => {
  const { t, region } = mount({ cols: 30, rows: 4 })
  for (const n of ['a', 'b', 'c', 'd', 'e']) { region.drawNode(text(n)); region.commit() }
  region.drawNode(column([text('x'), text('y')]))
  assert.deepEqual(t.history().split('\n'), ['antes', 'a', 'b', 'c', 'd', 'e', 'x', 'y'])
  region.drawNode(column([text('x2'), text('y2')]))
  assert.deepEqual(t.history().split('\n'), ['antes', 'a', 'b', 'c', 'd', 'e', 'x2', 'y2'])
})

await check('taller than the screen: capped, so moving up never leaves the screen', () => {
  const { t, region } = mount({ cols: 30, rows: 4 })
  region.draw(50, (ctx) => { ctx.buf.put(0, 0, 'top'); ctx.cursor = { x: 0, y: 0 } })
  assert.equal(ctx0(t), 'top')
  region.draw(50, (ctx) => { ctx.buf.put(0, 0, 'tip') })
  assert.equal(t.history().includes('top'), false)
})
function ctx0(t: FakeTerminal): string { return t.history().split('\n').find((l) => l.startsWith('t')) ?? '' }

await check('CJK and emoji keep the row aligned; styles close', () => {
  const { t, region } = mount()
  region.drawNode(text([{ text: '日本', fg: 'red' }, { text: '👨‍👩‍👧x' }]))
  assert.equal(t.line(1), '日本👨‍👩‍👧x')
  assert.equal(t.cell(4, 1), '👨‍👩‍👧')
  assert.equal(t.cell(6, 1), 'x')
  assert.equal(t.style(6, 1), '')
  assert.deepEqual(t.unknown, [])
})

await check('narrower terminal: the next draw starts where the rewrapped rows start', () => {
  const { t, region } = mount({ cols: 20, rows: 8 })
  region.draw(2, (ctx) => { ctx.buf.put(0, 0, 'x'.repeat(20)); ctx.buf.put(0, 1, 'y'); ctx.cursor = { x: 1, y: 1 } })
  region.resized(10)                       // 20 cells at width 10 = two rows now
  t.cols = 10
  region.draw(1, (ctx) => { ctx.buf.put(0, 0, 'nuevo') })
  assert.match(t.lastWrite, /\x1b\[2A\r\x1b\[J/)
})

await check('lend: nothing cleared, cooked for the child, painted again after', async () => {
  let back = 0
  const { t, term } = mount(undefined, () => { back++ })
  await term.lend(async () => {
    assert.equal(t.rawMode, false)
    assert.equal(t.mode('7'), true)
    assert.equal(t.mode('25'), true)
    assert.equal(t.line(0), 'antes')
    t.signal('SIGINT')                     // Ctrl+C reaches the whole group: it is the child's
    assert.deepEqual(t.exits, [])
    assert.equal(t.rawMode, false)
    t.press('ctrl+z')
  })
  assert.equal(back, 1)
  assert.equal(t.rawMode, true)
  assert.equal(t.line(0), 'antes')
})

await check('SIGINT at the prompt, with nothing running: the terminal back, and out', () => {
  const { t } = mount()
  t.signal('SIGINT')
  assert.equal(t.rawMode, false)
  assert.deepEqual(t.exits, [130])
})

await check('stopped with a child running: the whole group stops, the terminal stays the child\'s', async () => {
  const { t, term } = mount()
  await term.lend(async () => {
    t.signal('SIGTSTP')
    assert.deepEqual(t.killed, ['SIGSTOP'])
    assert.equal(t.rawMode, false)
  })
})

await check('stopped at the prompt: something holds the event loop until SIGCONT', () => {
  const { t, term } = mount()
  const timers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length
  const before = timers()
  t.press('ctrl+z')
  assert.deepEqual(t.killed, ['SIGSTOP'])
  assert.equal(t.rawMode, false)
  assert.equal(timers(), before + 1)
  t.signal('SIGCONT')
  assert.equal(timers(), before)
  assert.equal(t.rawMode, true)
  term.stop()
})

if (failed) { say(`\n${failed} failed`); process.exit(1) }
say('\ninline ok')
process.exit(0)
