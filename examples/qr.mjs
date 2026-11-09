// Un QR en el terminal según la regla de la consola: fondo de color, dos columnas por módulo.
// node examples/qr.mjs https://auth.mural.ink/qr/abc   (necesita `npm i qrcode` en el proyecto)
import { column, qrFits, qrFromText, qrMissing, renderOnce, text, detectColorMode } from '../dist/index.js'

const url = process.argv[2] ?? 'https://mural.ink'
const node = await qrFromText(url)
const mode = process.stdout.isTTY ? detectColorMode(process.env) : 'none'
const fit = qrFits(node.size, { cols: process.stdout.columns, rows: process.stdout.rows }, 3)
// Sin colores un QR de fondo no se ve: entonces solo el enlace, que hace lo mismo.
const view = mode === 'none'
  ? text(url, { fg: 'cyan' })
  : fit.fits
  ? column([text('Escanea con tu móvil', { bold: true }), node, text(url, { fg: 'cyan' })])
  : column([text(qrMissing(fit)), text(url, { fg: 'cyan' })])
console.log(renderOnce(view, process.stdout.columns ?? 80, mode))
