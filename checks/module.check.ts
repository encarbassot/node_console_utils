// A screen behind the module host, and what it cannot do. The same screen called directly and through JSON,
// one action per step (how a sandbox runs it): the host cannot tell.
import assert from 'node:assert/strict'
import { column, defineScreens, exit, screenAction, text, type Step, type StepMsg } from '../src/contract.ts'
import { App } from '../src/app.ts'
import { ModuleScreen, actionDriver, type ScreenDriver } from '../src/host.ts'
import { FakeTerminal } from '../src/testing.ts'

// A mounted terminal traps console.*, as it would in a real run.
const say = console.log.bind(console)
let failed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  try { await fn(); say(`  ok  ${name}`) } catch (err) { failed++; say(`  FAIL ${name}\n       ${err instanceof Error ? err.stack : err}`) }
}

function open(driver: ScreenDriver, opts: { cols?: number; rows?: number; slowMs?: number; screen?: string } = {}) {
  const t = new FakeTerminal({ cols: opts.cols ?? 50, rows: opts.rows ?? 10 })
  const app = new App<unknown>({ io: t.io })
  let closed = 0
  const screen = new ModuleScreen(app, {
    moduleId: 'hello', moduleName: 'Hola', screen: opts.screen ?? 'notes', title: 'Notas', driver,
    onClose: () => { closed++ },
    ...(opts.slowMs ? { slowMs: opts.slowMs } : {}),
  })
  void app.run(screen)
  return { t, app, screen, closed: () => closed }
}

const stepping = (fn: (msg: StepMsg) => unknown | Promise<unknown>): ScreenDriver => ({ step: async (m) => (await fn(m)) as Step })
const example = (await import('./fixtures/hello-screens.ts')).default as { step(m: StepMsg, ctx: unknown): Promise<Step> }

async function driveExample(driver: ScreenDriver, settle: (t: FakeTerminal) => Promise<void>) {
  const { t, closed } = open(driver)
  await settle(t)
  assert.match(t.line(0), /módulo «Hola» · Notas/)
  assert.match(t.screen(), /1 notas · 50×8/)
  assert.match(t.screen(), /❯ Primera nota/)
  t.send('ñ')
  t.send('日')
  t.send('\x1b[200~ pegado\x1b[201~')
  await settle(t)
  assert.match(t.screen(), /Nueva: ñ日 pegado/)
  t.press('enter')
  await settle(t)
  assert.match(t.screen(), /2 notas/)
  assert.match(t.screen(), /ñ日 pegado/)
  t.press('down')
  await settle(t)
  assert.match(t.screen(), /❯ ñ日 pegado/)
  t.resize(30, 8)
  await settle(t)
  assert.match(t.screen(), /2 notas · 30×6/)
  t.press('escape')
  await new Promise((r) => setTimeout(r, 70))
  await settle(t)
  assert.equal(closed(), 1)
}

await check('the example, in this process', async () => {
  await driveExample({ step: (m) => example.step(m, {}) }, (t) => t.settle(15))
})

await check('the example as one action per step: the same screen through JSON, as a sandbox would run it', async () => {
  const act = screenAction(example as never)
  await driveExample(actionDriver((p) => act({}, p)), (t) => t.settle(15))
})

await check('bars: the host\'s; a module cannot paint on them or off its rows', async () => {
  const big = Array.from({ length: 100 }, (_, i) => text(`línea ${i} ${'x'.repeat(200)}`))
  const { t } = open(stepping(() => ({ state: null, view: column(big) })), { cols: 30, rows: 6 })
  await t.settle(15)
  assert.match(t.line(0), /módulo «Hola»/)
  assert.match(t.line(5), /Ctrl\+C/)
  assert.match(t.line(1), /^línea 0/)
  assert.equal(t.line(1).length <= 30, true)
  assert.equal(t.screen().split('\n').length, 6)
})

await check('names too are sanitized: a module cannot fake the bar with its title', async () => {
  const t = new FakeTerminal({ cols: 50, rows: 4 })
  const app = new App<unknown>({ io: t.io })
  void app.run(new ModuleScreen(app, { moduleId: 'x', moduleName: 'a\x1b[2Jb', screen: 's', title: 't‮u', driver: stepping(() => ({ state: null, view: text('x') })), onClose: () => {} }))
  await t.settle(15)
  assert.match(t.line(0), /«a\[2Jb» · tu/)
})

await check('escape sequences and hostile nodes never reach the terminal', async () => {
  const hostile = '\x1b[2J\x1b]52;c;aGk=\x07\x1b]0;titulo\x07\x1b[?1049l\u009b31m‮evil'
  const { t } = open(stepping(() => ({ state: null, view: column([text(hostile), text([{ text: hostile, fg: 'red' }]), { t: 'list', cursor: 0, items: [{ text: hostile, hint: hostile }] }, { t: 'input', value: hostile, label: hostile, focused: true }, { t: 'status', items: [{ key: hostile, label: hostile }], note: hostile }]) })), { cols: 200 })
  await t.settle(15)
  const after = t.raw.slice(t.raw.indexOf('módulo'))              // what comes after our own first clear
  assert.equal(/\x1b\]/.test(t.raw), false, 'no OSC at all')
  assert.equal(after.includes('\x1b[2J'), false, 'no clear')
  assert.equal(after.includes('\x1b[?1049l'), false, 'no leaving the alt screen')
  assert.equal(t.raw.includes('‮'), false)
  assert.equal(t.altScreen, true)
  assert.deepEqual(t.unknown, [])
  assert.match(t.screen(), /\[2J\]52;c;aGk=/)                       // shown as the text it is
})

await check('an unknown node, or a bad answer: the screen says so in words, Esc leaves', async () => {
  for (const bad of [{ state: null, view: { t: 'raw', bytes: 'x' } }, { state: null, view: 'hola' }, 'nada', null, { state: 'x'.repeat(300 * 1024), view: text('x') }]) {
    const { t, closed } = open(stepping(() => bad))
    await t.settle(15)
    assert.match(t.screen(), /El módulo ha fallado/, JSON.stringify(bad).slice(0, 60))
    t.press('enter')
    assert.equal(closed(), 1)
  }
})

await check('a step that throws: same, and it gets no more events', async () => {
  let steps = 0
  const { t, closed } = open(stepping(() => { steps++; throw new Error('roto \x1b[31m') }))
  await t.settle(15)
  assert.match(t.screen(), /El módulo ha fallado: roto \[31m/)
  t.press('a', 'b', 'c')
  await t.settle(15)
  assert.equal(steps, 1)
  t.press('escape')
  await t.settle(70)
  assert.equal(closed(), 1)
})

await check('Ctrl+C always leaves and never reaches the module, even hung', async () => {
  const events: string[] = []
  const hang = stepping((m) => {
    events.push(m.event.type)
    return m.event.type === 'open' ? { state: null, view: text('x') } : new Promise(() => {})
  })
  const { t, closed } = open(hang, { slowMs: 20 })
  await t.settle(15)
  t.press('a')
  await t.settle(40)
  assert.match(t.screen(), /no responde/)
  t.press('ctrl+c')
  assert.equal(closed(), 1)
  assert.deepEqual(events, ['open', 'key'])
  assert.equal(t.altScreen, true, 'the app is still there')
})

await check('a screen answers one step at a time, in order, with a bounded queue', async () => {
  const order: string[] = []
  let running = 0
  let max = 0
  const slow = stepping(async (m) => {
    running++
    max = Math.max(max, running)
    await new Promise((r) => setTimeout(r, 1))
    running--
    if (m.event.type === 'key') order.push(m.event.key.name)
    return { state: null, view: text('x') }
  })
  const { t } = open(slow)
  await t.settle(10)
  t.press('a', 'b', 'c')
  await t.settle(30)
  assert.deepEqual(order, ['a', 'b', 'c'])
  assert.equal(max, 1)
  let seen = 0
  const stuck: { release?: () => void } = {}
  const q = open(stepping(async (m) => {
    if (m.event.type === 'open') return { state: null, view: text('x') }
    seen++
    if (seen === 1) await new Promise<void>((r) => { stuck.release = r })
    return { state: null, view: text('x') }
  }))
  await q.t.settle(10)
  for (let i = 0; i < 500; i++) q.t.press('x')
  await q.t.settle(5)
  stuck.release?.()
  await q.t.settle(30)
  assert.equal(seen <= 66, true, `saw ${seen}`)
})

await check('refresh: only while on top, never faster than the host allows', async () => {
  let refreshes = 0
  const { t, app, screen } = open(stepping((m) => {
    if (m.event.type === 'refresh') refreshes++
    return { state: null, view: text('x'), refreshMs: 1 }
  }))
  await t.settle(600)
  assert.equal(refreshes >= 1 && refreshes <= 3, true, `refreshes ${refreshes}`)
  screen.onHide()
  const n = refreshes
  await t.settle(300)
  assert.equal(refreshes <= n + 1, true)
  app.term.stop()
})

await check('state is data: through JSON in every driver', async () => {
  const seen: unknown[] = []
  const mod = defineScreens({ s: { init: () => ({ at: new Date(0), fn: () => 1, ok: 1 }), update: (st) => { seen.push(st); return exit() }, view: () => text('x') } })
  const { t } = open({ step: (m) => mod.step(m, {}) }, { screen: 's' })
  await t.settle(15)
  t.press('a')
  await t.settle(15)
  assert.deepEqual(seen, [{ at: '1970-01-01T00:00:00.000Z', ok: 1 }])
})

if (failed) { say(`\n${failed} failed`); process.exit(1) }
say('\nmodule screens ok')
process.exit(0)
