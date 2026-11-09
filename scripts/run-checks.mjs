// Runs every compiled check in its own process: one failing does not hide the others.
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname ?? new URL('.', import.meta.url).pathname, '..', '.checks', 'checks')
let failed = 0
for (const f of readdirSync(dir).filter((f) => f.endsWith('.check.js')).sort()) {
  console.log(`▸ ${f.replace('.check.js', '')}`)
  const r = spawnSync(process.execPath, [join(dir, f)], { stdio: 'inherit' })
  if (r.status !== 0) { failed++; console.log(`✗ ${f}`) }
}
console.log(failed ? `✗ ${failed} con fallos` : '✓ todo en verde')
process.exit(failed ? 1 : 0)
