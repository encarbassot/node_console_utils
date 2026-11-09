// The step view of a long script: what each line means, an honest bar, and the end.
import assert from 'node:assert/strict'
import { StepsModel, fmtMs } from '../src/steps.ts'

const m = new StepsModel('Desplegar', 0)
m.feed('\n▸ DNS: app.mural.ink\n  ✓\n', 0)
m.feed('▸ Compilar\n  no website depends ✓\n\x1b[32mcolor\x1b[0m\rprogreso 50%\r', 1000)
assert.deepEqual(m.steps.map((s) => [s.label, s.state, s.ms]), [['DNS: app.mural.ink', 'done', 1000], ['Compilar', 'running', undefined]])
assert.equal(m.detail, 'progreso 50%')
assert.equal(m.progress(2000), null, 'sin una vuelta anterior no hay barra')
m.feed('✓ https://app.mural.ink is live\n', 3000)
m.finish(0, 4000)
assert.equal(m.result, 'https://app.mural.ink is live')
assert.equal(m.steps[1]!.ms, 3000)
assert.equal(m.progress(4000), 1)
assert.deepEqual(m.timings(), { 'DNS: app.mural.ink': 1000, Compilar: 3000 })

const est = new StepsModel('x', 0, { a: 1000, b: 9000 })
est.feed('▸ a', 0)
assert.equal(est.progress(500), 0.05)
est.feed('▸ b', 1000)
assert.equal(est.progress(1000), 0.1)
assert.equal(est.progress(999_999), 0.99, 'nunca llega al final antes de acabar')

const bad = new StepsModel('x', 0)
bad.feed('▸ a\n✗ nginx -t failed\n', 0)
bad.finish(1, 500)
assert.equal(bad.steps[0]!.state, 'failed')
assert.deepEqual(bad.errors, ['nginx -t failed'])
assert.equal(bad.progress(500), null)
assert.equal(fmtMs(65_000), '1 min 05 s')

// One convention, whoever writes it: a reporter's lines mean the same when read back.
const { lineReporter, reportLines, parseStepLine } = await import('../src/contract.ts')
const out: string[] = []
const rep = lineReporter((l) => out.push(l))
rep.step('Pedir'); rep.detail('página\n3'); rep.fail('sin red'); rep.done('240')
assert.deepEqual(out, ['▸ Pedir', '  página 3', '✗ sin red', '✓ 240'])
const read = new StepsModel('x', 0)
read.feed(out.join('\n'), 0)
assert.equal(read.steps[0]!.label, 'Pedir'); assert.equal(read.errors[0], 'sin red'); assert.equal(read.result, '240')
assert.equal(parseStepLine('  ✓ una comprobación')!.kind, 'detail')
assert.equal(parseStepLine('   '), null)
const copy: string[] = []
reportLines(lineReporter((l) => copy.push(l)), out.join('\n'))
assert.deepEqual(copy, out)

const { canDrawSteps } = await import('../src/steps.ts')
assert.equal(canDrawSteps({}, true), true)
assert.equal(canDrawSteps({}, false), false, 'sin terminal, texto')
assert.equal(canDrawSteps({ MURALINK_STEPS: '1' }, true), false, 'dentro de otra vista, texto')
console.log('steps check: OK')
