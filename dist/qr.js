// A QR in the terminal, by the console sign-in rule (Muralink docs/uxui/login.md, 2026-11-03): only ever with
// background colour, one module per line and two columns wide. Half blocks depend on the font and were measured
// misaligning every module. If it does not fit, no QR: the link, and what is missing.
//
// The kit encodes nothing: it takes the modules from any encoder. `qrFromText` borrows the `qrcode` package if the
// project has it installed (it is not a dependency of the kit).
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { qr } from "./contract.js";
const QUIET = 2;
/** The `qr` node of a matrix, big (two columns per module) unless you say otherwise. */
export function qrNode(m, opts = { big: true }) {
    let size;
    let bits = '';
    if ('size' in m && typeof m.size === 'number') {
        size = m.size;
        for (let i = 0; i < size * size; i++)
            bits += m.data[i] ? '1' : '0';
    }
    else {
        const rows = m;
        size = rows.length;
        for (let r = 0; r < size; r++)
            for (let c = 0; c < size; c++)
                bits += rows[r]?.[c] ? '1' : '0';
    }
    return qr(size, bits, opts.big === false ? {} : { big: true });
}
/** Does a QR of `size` modules fit, leaving `chrome` rows for the rest? Big mode, quiet zone included. */
export function qrFits(size, term, chrome = 0) {
    const side = size + QUIET * 2;
    const needCols = side * 2;
    const needRows = side + chrome;
    const cols = term.cols ? Math.max(0, needCols - term.cols) : 0;
    const rows = term.rows ? Math.max(0, needRows - term.rows) : 0;
    return { fits: cols === 0 && rows === 0, cols, rows };
}
/** What to say instead of a QR that does not fit. */
export function qrMissing(miss) {
    const parts = [miss.cols ? `${miss.cols} columnas` : '', miss.rows ? `${miss.rows} líneas` : ''].filter(Boolean);
    return `El QR no cabe (faltan ${parts.join(' y ')}): agranda la ventana o usa el enlace.`;
}
/** The node for a text, encoded by the `qrcode` package when the project has it (error correction L). */
export async function qrFromText(text, opts = { big: true }) {
    let mod;
    try {
        const spec = 'qrcode';
        const m = (await import(__rewriteRelativeImportExtension(spec)));
        mod = m.default ?? m;
    }
    catch {
        throw new Error('qrFromText necesita el paquete «qrcode» (npm i qrcode), o pasa la matriz a qrNode()');
    }
    return qrNode(mod.create(text, { errorCorrectionLevel: 'L' }).modules, opts);
}
