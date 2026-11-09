# @muralink/console

La consola bonita de Muralink, sacada del monorepo para usarla en cualquier sitio: una **vista de pasos** con
barra, colores y tiempos para cualquier script largo, **preguntas y cajas** para bash, y el motor de terminal
entero (teclas, celdas, diferencias, pantallas) con el que está hecho `orchester`.

- **Sin dependencias.** Solo Node (≥ 20). Va compilado a JavaScript en `dist/`: nada de esbuild ni tsx al
  ejecutar, así que funciona igual en un Mac arm64, bajo Rosetta con un node x86_64 o en Linux.
- **La decoración nunca manda.** Sin terminal (cron, CI, una tubería) todo sale como líneas de texto normales y
  el código de salida es siempre el del script.
- **La misma API que `@muralink/tui`** (y el contrato de vistas de `@muralink/module-sdk/cli`), para poder
  cambiar de uno a otro sin tocar código.

## Instalar

```bash
npm i github:encarbassot/beautyConsole      # o una ruta: npm i ../console-kit
```

Al clonar el repo no hace falta compilar: `dist/` va incluido, y `bin/steps.mjs` funciona directamente.

## La convención: `▸ ✗ ✓`

Todo lo largo dice cómo va de la misma manera. Una línea por cosa:

| Línea | Significa |
|---|---|
| `▸ Compilar la app` | Empieza un paso |
| `✗ nginx -t failed` | Lo que ha fallado |
| `✓ https://x está en vivo` | Cómo ha acabado (al margen; un `✓` con sangría es un detalle) |
| Cualquier otra | Qué está haciendo ahora |

Con terminal se dibuja como vista de pasos: un spinner en el paso en curso, ✓ y su tiempo en los hechos, el
detalle debajo y un resumen al final. **La barra no se inventa:** desde la segunda vuelta se estima con los
tiempos de la anterior y lo dice (≈), sin llegar al 100 % hasta que el script acaba de verdad; la primera vez no
hay barra. Todo lo que imprime el script queda en un registro en `~/.cache/muralink/steps/` y, si falla, se
enseñan sus últimas líneas y dónde está el registro.

## Desde bash

### Un script entero, sin cambiarlo: `steps`

```bash
node node_modules/@muralink/console/bin/steps.mjs --title "Desplegar" --name deploy -- ./deploy.sh --dry-run
# o, instalado: npx steps --title "Desplegar" -- ./deploy.sh
```

El script solo tiene que imprimir sus `▸ pasos`. `--name` nombra los tiempos y el registro (por defecto, el
título en minúsculas con guiones). Sin terminal, o si la vista no puede cargar, el script corre tal cual. Dentro,
el script ve `MURALINK_STEPS=1`: así sabe que ya le están dibujando y que no debe abrir otra vista.

Un script puede envolverse a sí mismo:

```bash
#!/usr/bin/env bash
set -euo pipefail
KIT=../console-kit/bin/steps.mjs
if [[ -z "${MURALINK_STEPS:-}" && -t 1 && -f "$KIT" ]]; then
  exec node "$KIT" --title "Publicar la release" -- "$0" "$@"
fi

echo "▸ Compilar"
npm run build
echo "▸ Subir"
rsync -a dist/ servidor:/srv/web/
echo "✓ publicada"
```

### Preguntas y cajas: `mtui`

```bash
mail=$(mtui input --label "Tu correo:" --pattern '@')    # la respuesta va a stdout
mtui confirm "¿Desplegar?" || exit 1                     # 0 sí, 1 no
que=$(mtui choose --title "Qué" web api todo)            # cajas con flechas (--list para una lista)
mtui run --title "Despliegue" -- ./deploy.sh             # panel en vivo; devuelve su código de salida
./copia.sh | mtui progress --title "Copiando"            # lee «NN texto» por línea, de 0 a 100
mtui box --title "Hecho" "Ya está en marcha"
```

- Las preguntas se pintan en `/dev/tty`, así que `x=$(…)` funciona. Esc o Ctrl+C salen con 130. Sin terminal,
  una pregunta sale con 2.
- `mtui run` también reconoce los títulos de siempre (`==> x`, `→ x`, `▸ x`, `### x`). `steps` es la vista de
  pasos completa (tiempos aprendidos, barra ≈, registro); `run` es un panel más sencillo.

(Sin instalarlo: `node ruta/al/kit/bin/mtui.mjs …`.)

## Desde Node: el adaptador

```js
import { steps, exec, run } from '@muralink/console/node'

const version = await steps('Publicar la release', async (r) => {
  r.step('Compilar')
  await exec(r, 'npm', ['run', 'build'])          // sus líneas son el detalle del paso
  r.step('Subir')
  await exec(r, 'rsync', ['-a', 'dist/', 'gamma:/srv/x'], { quiet: true })
  r.done('v1.2.3 publicada')
  return '1.2.3'
})

const code = await run('Desplegar', './deploy.sh', ['--dry-run'])   // un comando entero en la vista
```

| Función | Qué hace |
|---|---|
| `steps(título, async (r) => …, { name?, dir? })` | La vista para una persona, líneas `▸ ✗ ✓` para lo demás. Un `throw` es el fallo: se enseña y se vuelve a lanzar |
| `exec(r, orden, args, { quiet?, cwd?, env? })` | Un proceso dentro de un paso. Sus líneas pasan a `r` (un `▸` suyo abre paso). Si sale con ≠ 0, rechaza con `ExecError` (`code`, `output`). `quiet`: solo el final de un fallo |
| `run(título, orden, args)` | Un comando entero con la vista; sin terminal, tal cual. Resuelve con su código |
| `r.step / r.detail / r.fail / r.done` | El `StepReporter`: qué paso, qué hace, qué falló, cómo acabó |

Un módulo o una librería que no quiere saber quién la dibuja recibe un `StepReporter` y ya está:

```js
import { lineReporter } from '@muralink/console/node'
export async function sync(report = lineReporter(console.log)) { report.step('Pedir los pedidos') }
```

`trackSteps`, `runSteps`, `StepsModel`, `canDrawSteps`, `parseStepLine`, `reportLines` y `lineReporter` están
también en la raíz del paquete, con la misma firma que en `@muralink/tui`.

## Pantallas, preguntas y QR

El motor completo está en `@muralink/console`:

- `App` + `Screen`: pantalla completa (pantalla alternativa, ratón opcional), repintando solo las celdas que cambian.
- `Prompts` (`input`, `choose`, `confirm`, `note`, `screen`): asistentes en línea, lo respondido queda arriba.
- `InlineRegion`: unas filas repintadas en el sitio, sin pantalla alternativa.
- Componentes: `text`, `column`, `row`, `list`, `input`, `select`, `spinner`, `statusBar`, `spacer`, `progress`,
  `buttons`, `qr`, con sus ayudantes puros `inputKey`, `listKey`, `selectKey`, `buttonsKey`.
- `renderOnce(nodo, columnas, modo)`: un nodo pintado una vez, como texto, para imprimirlo con `console.log`.
- El terminal se devuelve siempre (salida, señales, excepciones) y los colores se rebajan a lo que haya
  (`COLORTERM`, `TERM`, `NO_COLOR`, `FORCE_COLOR`).

```js
import { App, column, text, list, listKey, statusBar } from '@muralink/console'

class Hola {
  cursor = 0
  constructor(app) { this.app = app }
  onEvent(ev) {
    if (ev.type !== 'key') return
    if (ev.key.name === 'q') this.app.exit()
    else this.cursor = listKey(this.cursor, ev.key, 3)
  }
  view() {
    return column([
      text('Hola', { bold: true, fg: 'cyan' }),
      list({ items: ['uno', 'dos', 'tres'], cursor: this.cursor, grow: 1 }),
      statusBar([{ key: '↑↓', label: 'mover' }, { key: 'Q', label: 'salir' }]),
    ], { padding: 1 })
  }
}
const app = new App()
await app.run(new Hola(app))
```

### QR en la consola

Regla de Muralink para iniciar sesión desde una consola: **un QR en ASCII y un enlace corto para pulsar**, nunca
nada copiado a mano. El QR se pinta **solo con color de fondo, un módulo por línea y dos columnas de ancho** (los
medios bloques dependen de la fuente y descuadran todos los módulos). Si no cabe, no hay QR: el enlace, y cuántas
líneas o columnas faltan.

El kit no codifica QR (no tiene dependencias): toma los módulos de cualquier codificador.

```js
import { qrNode, qrFits, qrMissing, qrFromText } from '@muralink/console'
import QRCode from 'qrcode'

const node = qrNode(QRCode.create(url, { errorCorrectionLevel: 'L' }).modules)   // grande por defecto
// o, si el proyecto tiene `qrcode` instalado: const node = await qrFromText(url)
const fit = qrFits(node.size, { cols: process.stdout.columns, rows: process.stdout.rows }, 3)
if (!fit.fits) console.log(qrMissing(fit))
```

Ejemplo completo: `examples/qr.mjs`.

## Ejemplos

```bash
node bin/steps.mjs --title "Desplegar demo" -- examples/despliegue.sh
node examples/release.mjs
bash examples/preguntas.sh
node examples/qr.mjs https://mural.ink      # con `npm i qrcode`
```

## Desarrollo

```bash
npm install
npm run check        # compila src y checks y los pasa todos (terminal falso, sin TTY)
npm run build        # regenera dist/ — se sube al repo
```

`@muralink/console/testing` trae `FakeTerminal`, que emula lo que se vería por los bytes recibidos y anota
cualquier secuencia que no entienda, para que un check pueda exigir que solo se escriba lo previsto:

```js
const t = new FakeTerminal({ cols: 80, rows: 24 })
const app = new App({ io: t.io })
void app.run(new Hola(app))
await t.settle()
t.press('down')
await t.settle()
assert.match(t.screen(), /❯ dos/)
```

Probado en un PTY real en macOS (también con node x86_64 bajo Rosetta). En Linux y Windows, solo con el terminal falso.

## Licencia

AGPL-3.0-or-later. © Eloi Wenceslao Fàbrega Grech.
