// How many cells a piece of text takes. Graphemes, not code points: a flag, a
// family emoji or an accent typed as two code points are one thing on screen.
//
// East Asian Wide/Fullwidth and emoji presentation are 2, marks and format
// characters 0, the rest 1. Ambiguous stays 1, as every terminal defaults to.
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
const ASCII = /^[\x20-\x7e]*$/;
export function graphemes(s) {
    if (ASCII.test(s))
        return s.split('');
    if (segmenter)
        return Array.from(segmenter.segment(s), (x) => x.segment);
    return s.match(/\P{M}(?:\p{M}|️|‍\P{M})*|\p{M}+/gu) ?? [];
}
// East Asian Wide + Fullwidth without the emoji, which \p{Emoji_Presentation} covers.
const WIDE = [
    [0x1100, 0x115f], [0x2329, 0x232a], [0x2e80, 0x2e99], [0x2e9b, 0x2ef3], [0x2f00, 0x2fd5], [0x2ff0, 0x303e],
    [0x3041, 0x3096], [0x3099, 0x30ff], [0x3105, 0x312f], [0x3131, 0x318e], [0x3190, 0x31e5], [0x31ef, 0x321e],
    [0x3220, 0x3247], [0x3250, 0xa48c], [0xa490, 0xa4c6], [0xa960, 0xa97c], [0xac00, 0xd7a3], [0xf900, 0xfaff],
    [0xfe10, 0xfe19], [0xfe30, 0xfe52], [0xfe54, 0xfe66], [0xfe68, 0xfe6b], [0xff01, 0xff60], [0xffe0, 0xffe6],
    [0x16fe0, 0x16fe4], [0x16ff0, 0x16ff6], [0x17000, 0x18cd5], [0x18cff, 0x18d1e], [0x18d80, 0x18df2], [0x1aff0, 0x1aff3],
    [0x1aff5, 0x1affb], [0x1affd, 0x1affe], [0x1b000, 0x1b122], [0x1b132, 0x1b132], [0x1b150, 0x1b152], [0x1b155, 0x1b155],
    [0x1b164, 0x1b167], [0x1b170, 0x1b2fb], [0x1d300, 0x1d356], [0x1d360, 0x1d376], [0x1f200, 0x1f202], [0x1f210, 0x1f23b],
    [0x1f240, 0x1f248], [0x1f250, 0x1f251], [0x1f260, 0x1f265], [0x20000, 0x2fffd], [0x30000, 0x3fffd],
];
function inWide(cp) {
    let lo = 0;
    let hi = WIDE.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const r = WIDE[mid];
        if (cp < r[0])
            hi = mid - 1;
        else if (cp > r[1])
            lo = mid + 1;
        else
            return true;
    }
    return false;
}
const PRESENTATION = /\p{Emoji_Presentation}/u;
const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const ZERO = /[\p{Mn}\p{Me}\p{Cf}]/u;
const RI = /^[\u{1f1e6}-\u{1f1ff}]{2}$/u;
export function codePointWidth(cp) {
    if (cp < 0x7f)
        return cp < 0x20 ? 0 : 1;
    if (cp < 0xa0)
        return 0;
    if (cp < 0x300)
        return 1;
    if ((cp >= 0x1160 && cp <= 0x11ff) || (cp >= 0xd7b0 && cp <= 0xd7ff))
        return 0;
    const ch = String.fromCodePoint(cp);
    if (ZERO.test(ch))
        return 0;
    return inWide(cp) || PRESENTATION.test(ch) ? 2 : 1;
}
/** A grapheme's cells: 0, 1 or 2 for an emoji; a script with spacing marks may add up to more. */
export function graphemeWidth(g) {
    if (g.length === 1)
        return codePointWidth(g.charCodeAt(0));
    if (RI.test(g))
        return 2;
    if (g.includes('︎'))
        return 1; // text presentation asked for
    if (g.includes('️') || g.includes('‍') || g.includes('⃣')) {
        if (PICTOGRAPH.test(g) || g.includes('⃣'))
            return 2;
    }
    let w = 0;
    for (const ch of g)
        w += codePointWidth(ch.codePointAt(0));
    return PRESENTATION.test(g) ? 2 : w;
}
export function stringWidth(s) {
    if (ASCII.test(s))
        return s.length;
    let w = 0;
    for (const g of graphemes(s))
        w += graphemeWidth(g);
    return w;
}
