// Un script de Node con el adaptador: node examples/release.mjs
// Con terminal, la vista de pasos; sin terminal, líneas ▸ ✗ ✓.
import { exec, steps } from '../dist/node.js'   // en otro proyecto: '@muralink/console/node'

const version = await steps('Publicar la release', async (r) => {
  r.step('Leer la versión')
  const v = (await exec(r, 'node', ['-p', 'require("./package.json").version'], { quiet: true })).trim()
  r.detail(`v${v}`)

  r.step('Compilar')
  await exec(r, 'npm', ['run', '--silent', 'build'])

  r.step('Empaquetar')
  await exec(r, 'npm', ['pack', '--dry-run', '--silent'], { quiet: true })

  r.done(`v${v} lista`)
  return v
})
console.log(version)
