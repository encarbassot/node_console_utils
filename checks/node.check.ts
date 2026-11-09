// The Node adapter and the bash binary: with no terminal everything is plain lines, the exit code is the script's,
// and nothing needs esbuild or tsx (the bin runs from dist/ with plain node).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ExecError, exec, run, slug, steps } from '../src/node.ts'
import { lineReporter, type StepReporter } from '../src/contract.ts'
import { qrFits, qrMissing, qrNode } from '../src/qr.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
const bin = join(root, 'bin', 'steps.mjs')
const tmp = mkdtempSync(join(tmpdir(), 'console-kit-'))
const script = join(tmp, 'job.sh')
writeFileSync(script, '#!/bin/sh\necho "▸ Uno"\necho "  haciendo"\necho "▸ Dos"\necho "✓ hecho"\nexit "${1:-0}"\n', { mode: 0o755 })

// slug
assert.equal(slug('Publicar la Release ñ'), 'publicar-la-release-n')
assert.equal(slug('···'), 'steps')

// The binary, no terminal (a pipe): plain passthrough, the script's code, MURALINK_STEPS set for it.
{
  const r = spawnSync(process.execPath, [bin, '--title', 'X', '--', script, '3'], { encoding: 'utf-8' })
  assert.equal(r.status, 3)
  assert.equal(r.stdout, '▸ Uno\n  haciendo\n▸ Dos\n✓ hecho\n')
  const env = spawnSync(process.execPath, [bin, '--title', 'X', '--', 'sh', '-c', 'echo $MURALINK_STEPS'], { encoding: 'utf-8' })
  assert.equal(env.stdout.trim(), '1')
  const usage = spawnSync(process.execPath, [bin, '--title', 'X'], { encoding: 'utf-8' })
  assert.equal(usage.status, 2)
  const missing = spawnSync(process.execPath, [bin, '--', join(tmp, 'nope')], { encoding: 'utf-8' })
  assert.equal(missing.status, 127)
}

// The adapter, no terminal: the reporter writes the lines.
{
  const out: string[] = []
  const log = console.log
  console.log = (l: string) => { out.push(l) }
  try {
    const v = await steps('Prueba', async (r) => {
      r.step('Uno')
      await exec(r, script)
      r.done('fin')
      return 42
    })
    assert.equal(v, 42)
    await assert.rejects(steps('Prueba', async (r) => { await exec(r, script, ['5']) }), (e: unknown) => e instanceof ExecError && e.code === 5)
  } finally { console.log = log }
  assert.deepEqual(out.slice(0, 6), ['▸ Uno', '▸ Uno', '  haciendo', '▸ Dos', '✓ hecho', '✓ fin'])
}

// exec quiet: nothing but the tail of a failure.
{
  const lines: string[] = []
  const r: StepReporter = lineReporter((l) => lines.push(l))
  assert.match(await exec(r, script, [], { quiet: true }), /hecho/)
  assert.equal(lines.length, 0)
  await assert.rejects(exec(r, script, ['1'], { quiet: true }))
  assert.ok(lines.includes('▸ Uno'))
}

// run with no terminal: passthrough and the code.
assert.equal(await run('X', 'sh', ['-c', 'exit 4']), 4)

// QR: the console rule (big by default) and an honest «does not fit».
{
  const n = qrNode({ size: 2, data: [1, 0, 0, 1] })
  assert.deepEqual(n, { t: 'qr', size: 2, data: '1001', big: true })
  assert.deepEqual(qrNode([[true, false], [false, true]], { big: false }), { t: 'qr', size: 2, data: '1001' })
  assert.deepEqual(qrFits(21, { cols: 80, rows: 40 }), { fits: true, cols: 0, rows: 0 })
  const miss = qrFits(21, { cols: 40, rows: 20 }, 2)
  assert.deepEqual(miss, { fits: false, cols: 10, rows: 7 })
  assert.match(qrMissing(miss), /10 columnas y 7 líneas/)
}

console.log('node adapter ok')
