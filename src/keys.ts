// From the bytes a terminal sends to keys. Every byte ends up as a key, a paste
// or nothing: an unknown sequence is swallowed whole, never typed as text.
//
// Sequences can arrive cut at any byte, so what is not complete yet stays
// pending. A lone ESC is ambiguous until the next byte; `flush()`, called by the
// caller's timer, settles it as the Escape key (or Alt+<char> for `ESC [`, `ESC O`…).

import type { InputEvent, Key } from './contract.ts'
import { graphemes } from './width.ts'

const MAX_SEQUENCE = 256
const MAX_PASTE = 1024 * 1024
const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

const key = (name: string, mods: Partial<Key> = {}): Key => ({ name, ctrl: false, alt: false, shift: false, meta: false, ...mods })

const TILDE: Record<number, string> = {
  1: 'home', 2: 'insert', 3: 'delete', 4: 'end', 5: 'pageup', 6: 'pagedown', 7: 'home', 8: 'end',
  11: 'f1', 12: 'f2', 13: 'f3', 14: 'f4', 15: 'f5', 17: 'f6', 18: 'f7', 19: 'f8', 20: 'f9', 21: 'f10',
  23: 'f11', 24: 'f12', 25: 'f13', 26: 'f14', 28: 'f15', 29: 'f16', 31: 'f17', 32: 'f18', 33: 'f19', 34: 'f20',
}
const LETTER: Record<string, string> = {
  A: 'up', B: 'down', C: 'right', D: 'left', E: 'begin', F: 'end', H: 'home',
  P: 'f1', Q: 'f2', R: 'f3', S: 'f4',
}
// The Linux console and Windows consoles: ESC [ [ A … F1.
const CONSOLE_F: Record<string, string> = { A: 'f1', B: 'f2', C: 'f3', D: 'f4', E: 'f5' }
// SS3 from the keypad in application mode.
const SS3_KEYPAD: Record<string, Key> = { M: key('enter'), j: key('*', { text: '*' }), k: key('+', { text: '+' }), l: key(',', { text: ',' }), m: key('-', { text: '-' }), n: key('.', { text: '.' }), o: key('/', { text: '/' }) }
for (let i = 0; i < 10; i++) SS3_KEYPAD[String.fromCharCode(0x70 + i)] = key(String(i), { text: String(i) })

function modifiers(n: number): Partial<Key> {
  const m = Math.max(0, n - 1)
  return { shift: (m & 1) !== 0, alt: (m & 2) !== 0, ctrl: (m & 4) !== 0, meta: (m & 8) !== 0 }
}

/** A code point with modifiers (kitty's CSI u, xterm's modifyOtherKeys) as one key. */
function fromCodePoint(cp: number, mods: Partial<Key>): Key {
  switch (cp) {
    case 13: return key('enter', mods)
    case 9: return key('tab', mods)
    case 27: return key('escape', mods)
    case 127: case 8: return key('backspace', mods)
    case 32: return mods.ctrl || mods.alt ? key('space', mods) : key('space', { ...mods, text: ' ' })
  }
  const ch = String.fromCodePoint(cp)
  const text = mods.ctrl || mods.alt || mods.meta ? {} : { text: mods.shift ? ch.toUpperCase() : ch }
  return key(ch.toLowerCase(), { ...mods, ...text })
}

function printable(g: string, mods: Partial<Key> = {}): Key {
  if (g === ' ') return key('space', mods.alt ? mods : { ...mods, text: ' ' })
  const lower = g.toLowerCase()
  const shift = lower !== g && g.length === 1
  return key(lower, { ...mods, ...(shift ? { shift: true } : {}), ...(mods.alt ? {} : { text: g }) })
}

function control(code: number, mods: Partial<Key> = {}): Key | null {
  switch (code) {
    case 0x0d: case 0x0a: return key('enter', mods)
    case 0x09: return key('tab', mods)
    case 0x7f: return key('backspace', mods)
    case 0x08: return key('backspace', { ...mods, ctrl: true })
    case 0x00: return key('space', { ...mods, ctrl: true })
    case 0x1c: return key('\\', { ...mods, ctrl: true })
    case 0x1d: return key(']', { ...mods, ctrl: true })
    case 0x1e: return key('^', { ...mods, ctrl: true })
    case 0x1f: return key('_', { ...mods, ctrl: true })
  }
  if (code >= 1 && code <= 26) return key(String.fromCharCode(code + 96), { ...mods, ctrl: true })
  return null
}

/** A press, a release, a move or a wheel turn, in cells from the top left. Not in the module contract: modules never see it. */
export interface MouseInput {
  type: 'mouse'
  action: 'down' | 'up' | 'move' | 'wheel'
  /** 0 left, 1 middle, 2 right; on `wheel`, −1 up and 1 down. */
  button: number
  x: number
  y: number
  shift: boolean
  alt: boolean
  ctrl: boolean
  /** The `clickable` under it, set by App. */
  hit?: string
}

/** A press and a release on the same `clickable`. */
export interface ClickInput { type: 'click'; hit: string; x: number; y: number }

export type TuiEvent = InputEvent | MouseInput | ClickInput

/** SGR (1006): `ESC [ < b ; x ; y M|m`. */
function sgrMouse(params: string, final: string): MouseInput | null {
  const m = /^<(\d+);(\d+);(\d+)$/.exec(params)
  if (!m || (final !== 'M' && final !== 'm')) return null
  const b = Number(m[1])
  const base = { type: 'mouse' as const, x: Number(m[2]) - 1, y: Number(m[3]) - 1, shift: (b & 4) !== 0, alt: (b & 8) !== 0, ctrl: (b & 16) !== 0 }
  if (b & 64) return { ...base, action: 'wheel', button: (b & 1) ? 1 : -1 }
  if (b & 32) return { ...base, action: 'move', button: b & 3 }
  return { ...base, action: final === 'M' ? 'down' : 'up', button: b & 3 }
}

export class KeyDecoder {
  private buf = ''
  private paste: string | null = null
  private utf8 = new TextDecoder('utf-8')

  /** `mouse`: decode what a terminal sends once asked to report it. Otherwise it is swallowed. */
  constructor(private readonly opts: { mouse?: boolean } = {}) {}

  /** Something is waiting: the caller should call flush() soon if no more bytes come. */
  get pending(): boolean { return this.buf.length > 0 && this.paste === null }

  push(chunk: Uint8Array | string): TuiEvent[] {
    this.buf += typeof chunk === 'string' ? chunk : this.utf8.decode(chunk, { stream: true })
    return this.drain()
  }

  flush(): TuiEvent[] {
    if (!this.pending) return []
    const b = this.buf
    this.buf = ''
    if (b === '\x1b') return [{ type: 'key', key: key('escape') }]
    if (b === '\x1b\x1b') return [{ type: 'key', key: key('escape') }, { type: 'key', key: key('escape') }]
    if (b.length === 2 && b[0] === '\x1b') return [{ type: 'key', key: printable(b[1]!, { alt: true }) }]
    return []                                        // half a sequence that never ended
  }

  private drain(): TuiEvent[] {
    const out: TuiEvent[] = []
    while (this.buf.length) {
      if (this.paste !== null) {
        if (!this.readPaste(out)) break
        continue
      }
      const c = this.buf.charCodeAt(0)
      if (c === 0x1b) {
        if (!this.readEscape(out)) break
        continue
      }
      if (c < 0x20 || c === 0x7f) {
        const k = control(c)
        if (k) out.push({ type: 'key', key: k })
        this.buf = this.buf.slice(1)
        continue
      }
      if (c >= 0x80 && c <= 0x9f) { this.buf = this.buf.slice(1); continue }       // C1: never text
      // A run of text: one key per grapheme.
      let end = 1
      while (end < this.buf.length) {
        const d = this.buf.charCodeAt(end)
        if (d < 0x20 || (d >= 0x7f && d <= 0x9f)) break
        end++
      }
      for (const g of graphemes(this.buf.slice(0, end))) out.push({ type: 'key', key: printable(g) })
      this.buf = this.buf.slice(end)
    }
    return out
  }

  private readPaste(out: TuiEvent[]): boolean {
    const at = this.buf.indexOf(PASTE_END)
    if (at < 0) {
      // Keep back only what could be the start of the terminator.
      if (this.buf.length > PASTE_END.length) {
        const keep = PASTE_END.length - 1
        const room = MAX_PASTE - this.paste!.length
        if (room > 0) this.paste += this.buf.slice(0, Math.max(0, Math.min(room, this.buf.length - keep)))
        this.buf = this.buf.slice(-keep)
      }
      return false
    }
    const text = (this.paste! + this.buf.slice(0, at)).slice(0, MAX_PASTE).replace(/\r\n?/g, '\n')
    this.buf = this.buf.slice(at + PASTE_END.length)
    this.paste = null
    out.push({ type: 'paste', text })
    return true
  }

  /** Decode what starts with ESC. false = incomplete: wait for more. */
  private readEscape(out: TuiEvent[], alt = false): boolean {
    const b = this.buf
    if (b.startsWith(PASTE_START)) {
      this.buf = b.slice(PASTE_START.length)
      this.paste = ''
      return true
    }
    if (b.length === 1) return false
    const emit = (k: Key, used: number): boolean => {
      out.push({ type: 'key', key: alt ? { ...k, alt: true } : k })
      this.buf = b.slice(used)
      return true
    }
    const skip = (used: number): boolean => { this.buf = b.slice(used); return true }
    const c1 = b[1]!
    if (c1 === '\x1b') {
      // ESC ESC [ A: Alt+Up on some terminals. Otherwise the first ESC was the key.
      if (b.length === 2) return false
      if (b[2] === '[' || b[2] === 'O') {
        this.buf = b.slice(1)
        const done = this.readEscape(out, true)
        if (!done) this.buf = b
        return done
      }
      return emit(key('escape'), 1)
    }
    if (c1 === '[') {
      if (b[2] === '[') {
        if (b.length < 4) return false
        const name = CONSOLE_F[b[3]!]
        return name ? emit(key(name), 4) : skip(4)
      }
      const m = /^\x1b\[([0-?]*)([ -/]*)([@-~])/.exec(b)
      if (!m) {
        if (b.length > MAX_SEQUENCE || /^\x1b\[[0-?]*[ -/]*[^ -?@-~]/.test(b)) return skip(2)
        return false
      }
      if (this.opts.mouse && !alt) {
        const mouse = sgrMouse(m[1]!, m[3]!)
        if (mouse) { out.push(mouse); return skip(m[0].length) }
      }
      const k = this.fromCsi(m[1]!, m[2]!, m[3]!)
      return k ? emit(k, m[0].length) : skip(m[0].length)
    }
    if (c1 === 'O') {
      if (b.length < 3) return false
      const m = /^\x1bO(\d*(?:;\d+)?)([ -~])/.exec(b)
      if (!m) return skip(3)
      const mods = m[1] ? modifiers(Number(m[1].split(';').pop())) : {}
      const f = m[2]!
      const rxvt = /^[a-d]$/.test(f) ? ({ a: 'up', b: 'down', c: 'right', d: 'left' } as Record<string, string>)[f] : null
      if (rxvt) return emit(key(rxvt, { ctrl: true }), m[0].length)
      const name = LETTER[f]
      if (name) return emit(key(name, mods), m[0].length)
      const pad = SS3_KEYPAD[f]
      return pad ? emit(pad, m[0].length) : skip(m[0].length)
    }
    // Terminal answers (OSC, DCS, APC, PM): to their terminator, and gone.
    if (c1 === ']' || c1 === 'P' || c1 === '_' || c1 === '^') {
      const st = /\x07|\x1b\\/.exec(b.slice(2))
      if (st) return skip(2 + st.index + st[0].length)
      if (b.length > MAX_SEQUENCE) return skip(2)
      return false
    }
    // Alt + something.
    const code = c1.charCodeAt(0)
    if (code < 0x20 || code === 0x7f) {
      const k = control(code, { alt: true })
      return k ? emit(k, 2) : skip(2)
    }
    const [g] = graphemes(b.slice(1))
    return emit(printable(g!, { alt: true }), 1 + g!.length)
  }

  private fromCsi(params: string, intermediate: string, final: string): Key | null {
    if (intermediate || /^[<=>?]/.test(params)) return null              // mouse, private answers
    const p = params.split(';').map((x) => Number(x.split(':')[0]) || 0)
    const mods = p.length > 1 ? modifiers(p[1]!) : {}
    if (final === '~') {
      if (p[0] === 27 && p.length >= 3) return fromCodePoint(p[2]!, modifiers(p[1]!))      // modifyOtherKeys
      const name = TILDE[p[0]!]
      return name ? key(name, mods) : null
    }
    if (final === 'u') return p[0] ? fromCodePoint(p[0], mods) : null                       // kitty
    if (final === 'Z') return key('tab', { ...mods, shift: true })
    if (final === 'a' || final === 'b' || final === 'c' || final === 'd') {                 // rxvt Shift+arrow
      return key(({ a: 'up', b: 'down', c: 'right', d: 'left' } as Record<string, string>)[final]!, { shift: true })
    }
    const name = LETTER[final]
    return name ? key(name, mods) : null
  }
}

/** `key('c', { ctrl: true })`, for code and checks that speak in keys. */
export const makeKey = key
