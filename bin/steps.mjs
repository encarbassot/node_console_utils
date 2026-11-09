#!/usr/bin/env node
// steps --title "Desplegar X" [--name x] -- <orden> [args…]
//
// Runs a script with the step view (dist/steps.js). Whatever is missing here (no terminal, no build of the kit,
// a view that cannot load), the script still runs, plainly: a deploy never depends on its decoration. Until the
// view says it has started the script (the mark file, MURALINK_STEPS_MARK), its failure is ours to absorb.
//
// Plain JavaScript all the way down: no esbuild, no tsx, so the same under Rosetta as anywhere.
import { spawn } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const argv = process.argv.slice(2)
const cut = argv.indexOf('--')
if (cut < 0 || cut === argv.length - 1) { console.error('uso: steps --title <t> [--name <n>] -- <orden> [args]'); process.exit(2) }
const flag = (k) => { const i = argv.indexOf(k); return i >= 0 && i < cut ? argv[i + 1] : undefined }
const [command, ...args] = argv.slice(cut + 1)

function plain() {
  const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, MURALINK_STEPS: '1' } })
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {})
  child.on('error', (err) => { console.error(String(err)); process.exit(127) })
  child.on('close', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
}

if (!process.stdout.isTTY || process.env.MURALINK_STEPS) plain()
else {
  const mark = join(tmpdir(), `muralink-steps-${process.pid}`)
  process.env.MURALINK_STEPS_MARK = mark
  const started = () => { const s = existsSync(mark); rmSync(mark, { force: true }); return s }
  try {
    const { runSteps } = await import('../dist/steps.js')
    const { slug } = await import('../dist/node.js')
    const title = flag('--title') ?? command
    const code = await runSteps({ title, name: flag('--name') ?? slug(title), command, args })
    started()
    process.exit(code)
  } catch {
    if (started()) process.exit(1)
    delete process.env.MURALINK_STEPS_MARK
    plain()
  }
}
