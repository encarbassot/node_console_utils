// A module's CLI screens, as its author writes them.
//
//   import { defineScreens, column, text, list, statusBar, listKey, exit } from '@muralink/console/contract'
//
//   export default defineScreens({
//     hello: {
//       init: () => ({ cursor: 0 }),
//       update: (s, ev) => ev.type === 'key' && ev.key.name === 'escape' ? exit() : (ev.type === 'key' ? { cursor: listKey(s.cursor, ev.key, 3) } : s),
//       view: (s) => column([text('Hola'), list({ items: ['a', 'b', 'c'], cursor: s.cursor })]),
//     },
//   })
//
// A screen is three pure-ish functions over JSON: no stdout, no stdin, no
// escape sequences. It returns a description of what it wants on screen, the
// host validates it (checkView, the only authority), sanitizes every string
// and paints it into the cells it lends the module. That is why the same screen
// runs in the orchester's CLI process and inside the QuickJS sandbox: this file
// has no Node, no DOM and no Intl requirement.
//
// The terminal engine that paints this is the rest of this package (in Muralink, @muralink/tui). First-party screens use
// these same builders.

// ── Values ────────────────────────────────────────────────────────────────────

/** A name (`red`, `gray`, `brightcyan`…), `#rrggbb`, or a 256-palette index. */
export type Color = string | number

export interface Style {
  fg?: Color
  bg?: Color
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  inverse?: boolean
}

export interface Span extends Style { text: string }

export interface Key {
  /** `up` `enter` `escape` `f5` `space` `backspace`… or the letter, lowercase. */
  name: string
  /** What the key would type, when it types something. Any Unicode, one grapheme. */
  text?: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export type InputEvent =
  | { type: 'key'; key: Key }
  | { type: 'paste'; text: string }
  | { type: 'resize'; cols: number; rows: number }

export interface Size { cols: number; rows: number }

// ── Nodes ─────────────────────────────────────────────────────────────────────

export interface Layout {
  /** Share of the space left over in the parent. */
  grow?: number
  width?: number
  height?: number
}

export interface TextNode extends Style, Layout {
  t: 'text'
  text: string | Span[]
  /** `wrap` (default) folds at spaces; `truncate` keeps one line per line and ends in …. */
  overflow?: 'wrap' | 'truncate'
}

export interface BoxNode extends Layout {
  t: 'box'
  dir?: 'column' | 'row'
  gap?: number
  padding?: number
  paddingX?: number
  paddingY?: number
  border?: 'none' | 'single' | 'round' | 'double'
  borderColor?: Color
  title?: string
  children: Node[]
}

export interface ListItem { text: string | Span[]; hint?: string }

export interface ListNode extends Layout {
  t: 'list'
  items: ListItem[]
  /** −1 = nothing selected. */
  cursor: number
  focused?: boolean
  color?: Color
}

export interface InputNode extends Layout {
  t: 'input'
  label?: string
  labelWidth?: number
  value: string
  /** Index into `value`. */
  cursor?: number
  placeholder?: string
  secret?: boolean
  focused?: boolean
}

export interface SelectNode extends Layout {
  t: 'select'
  label?: string
  labelWidth?: number
  options: string[]
  index: number
  focused?: boolean
}

/** Animated by the host: a screen does not need ticks for it. */
export interface SpinnerNode extends Layout { t: 'spinner'; label?: string; color?: Color }

export interface StatusBarNode extends Layout {
  t: 'status'
  items: { key: string; label: string }[]
  note?: string
}

export interface SpacerNode extends Layout { t: 'spacer'; size?: number }

/** `value` from 0 to 1; without it, a bar that says «working» and no more (the host animates it). */
export interface ProgressNode extends Layout { t: 'progress'; value?: number; label?: string; color?: Color }

/** Boxes you move between with the arrows. They stack when they do not fit in a row. */
export interface ButtonsNode extends Layout {
  t: 'buttons'
  items: { label: string; hint?: string }[]
  cursor: number
  dir?: 'row' | 'column'
  focused?: boolean
}

/**
 * A QR as modules: `data` is size×size of 0 and 1, by rows. The host paints it with its quiet zone.
 * `big`: a module per row, twice as wide. Takes four times the cells, and survives a terminal with
 * line spacing, where a gap between rows otherwise cuts through two modules.
 */
export interface QrNode extends Layout { t: 'qr'; size: number; data: string; big?: boolean }

export type Node = TextNode | BoxNode | ListNode | InputNode | SelectNode | SpinnerNode | StatusBarNode | SpacerNode | ProgressNode | ButtonsNode | QrNode

// ── Builders ──────────────────────────────────────────────────────────────────

type TextOpts = Omit<TextNode, 't' | 'text'>
type BoxOpts = Omit<BoxNode, 't' | 'children' | 'dir'>

export const text = (value: string | Span[], opts: TextOpts = {}): TextNode => ({ t: 'text', text: value, ...opts })
export const column = (children: (Node | null | undefined | false)[], opts: BoxOpts = {}): BoxNode => ({ t: 'box', dir: 'column', children: children.filter(Boolean) as Node[], ...opts })
export const row = (children: (Node | null | undefined | false)[], opts: BoxOpts = {}): BoxNode => ({ t: 'box', dir: 'row', children: children.filter(Boolean) as Node[], ...opts })
export const list = (opts: Omit<ListNode, 't' | 'items' | 'cursor'> & { items: (string | Span[] | ListItem)[]; cursor?: number }): ListNode => ({
  ...opts,
  t: 'list',
  cursor: opts.cursor ?? -1,
  items: opts.items.map((it) => (typeof it === 'string' || Array.isArray(it) ? { text: it } : it)),
})
export const input = (opts: Omit<InputNode, 't'>): InputNode => ({ t: 'input', ...opts })
export const select = (opts: Omit<SelectNode, 't'>): SelectNode => ({ t: 'select', ...opts })
export const spinner = (label?: string, opts: Omit<SpinnerNode, 't' | 'label'> = {}): SpinnerNode => ({ t: 'spinner', ...(label === undefined ? {} : { label }), ...opts })
export const statusBar = (items: { key: string; label: string }[], opts: Omit<StatusBarNode, 't' | 'items'> = {}): StatusBarNode => ({ t: 'status', items, ...opts })
export const spacer = (size = 1): SpacerNode => ({ t: 'spacer', size })
export const progress = (opts: Omit<ProgressNode, 't'> = {}): ProgressNode => ({ t: 'progress', ...opts })
export const buttons = (opts: Omit<ButtonsNode, 't' | 'items' | 'cursor'> & { items: (string | { label: string; hint?: string })[]; cursor?: number }): ButtonsNode => ({
  ...opts,
  t: 'buttons',
  cursor: opts.cursor ?? 0,
  items: opts.items.map((it) => (typeof it === 'string' ? { label: it } : it)),
})
export const qr = (size: number, data: string, opts: Omit<QrNode, 't' | 'size' | 'data'> = {}): QrNode => ({ t: 'qr', size, data, ...opts })

// ── Keeping a widget's state ──────────────────────────────────────────────────

function clusters(s: string): string[] {
  const Seg = (globalThis as { Intl?: { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(t: string): Iterable<{ segment: string }> } } }).Intl?.Segmenter
  if (Seg) return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
  // No Intl in the sandbox: a code point and its marks / joined parts is near enough to move a caret.
  return s.match(/\P{M}(?:\p{M}|️|‍\P{M})*|\p{M}+/gu) ?? []
}

export interface InputState { value: string; cursor: number }

/** The next state of a text field for a key or a paste (the same object when it did not concern it). */
export function inputKey(s: InputState, ev: InputEvent, opts: { maxLength?: number } = {}): InputState {
  const at = Math.max(0, Math.min(s.cursor, s.value.length))
  const insert = (t: string): InputState => {
    const clean = sanitizeText(t).replace(/[\t\n]+/g, ' ')
    const room = (opts.maxLength ?? Infinity) - s.value.length
    if (room <= 0 || !clean) return s
    const add = clean.length > room ? clean.slice(0, room) : clean
    return { value: s.value.slice(0, at) + add + s.value.slice(at), cursor: at + add.length }
  }
  if (ev.type === 'paste') return insert(ev.text)
  if (ev.type !== 'key') return s
  const k = ev.key
  const parts = clusters(s.value)
  const offsets = [0]
  for (const p of parts) offsets.push(offsets[offsets.length - 1]! + p.length)
  const prev = () => [...offsets].reverse().find((o) => o < at) ?? 0
  const next = () => offsets.find((o) => o > at) ?? s.value.length
  const wordStart = () => {
    let i = at
    while (i > 0 && s.value[i - 1] === ' ') i--
    while (i > 0 && s.value[i - 1] !== ' ') i--
    return i
  }
  const wordEnd = () => {
    let i = at
    while (i < s.value.length && s.value[i] === ' ') i++
    while (i < s.value.length && s.value[i] !== ' ') i++
    return i
  }
  const move = (cursor: number): InputState => ({ value: s.value, cursor })
  const cut = (from: number, to: number): InputState => ({ value: s.value.slice(0, from) + s.value.slice(to), cursor: from })
  if (k.ctrl) {
    switch (k.name) {
      case 'a': return move(0)
      case 'e': return move(s.value.length)
      case 'b': return move(prev())
      case 'f': return move(next())
      case 'u': return cut(0, at)
      case 'k': return cut(at, s.value.length)
      case 'w': case 'backspace': return cut(wordStart(), at)
      case 'd': return at < s.value.length ? cut(at, next()) : s
      case 'left': return move(wordStart())
      case 'right': return move(wordEnd())
      default: return s
    }
  }
  if (k.alt) {
    if (k.name === 'b' || k.name === 'left') return move(wordStart())
    if (k.name === 'f' || k.name === 'right') return move(wordEnd())
    if (k.name === 'backspace') return cut(wordStart(), at)
    if (k.name === 'd') return cut(at, wordEnd())
    return s
  }
  switch (k.name) {
    case 'left': return move(prev())
    case 'right': return move(next())
    case 'home': return move(0)
    case 'end': return move(s.value.length)
    case 'backspace': return at > 0 ? cut(prev(), at) : s
    case 'delete': return at < s.value.length ? cut(at, next()) : s
  }
  return k.text ? insert(k.text) : s
}

/** The next cursor of a list. −1 («nothing yet») goes to the first item with either arrow. */
export function listKey(cursor: number, key: Key, count: number, page = 10): number {
  if (count <= 0 || key.ctrl || key.alt) return cursor
  const last = count - 1
  switch (key.name) {
    case 'up': return cursor < 0 ? 0 : Math.max(0, cursor - 1)
    case 'down': return Math.min(last, cursor + 1)
    case 'home': return 0
    case 'end': return last
    case 'pageup': return Math.max(0, cursor - page)
    case 'pagedown': return Math.min(last, Math.max(cursor, 0) + page)
    default: return cursor
  }
}

/** The next index of a select: ←/→, and round again at the ends. */
export function selectKey(index: number, key: Key, count: number): number {
  if (count <= 0 || key.ctrl || key.alt) return index
  if (key.name === 'left') return (index - 1 + count) % count
  if (key.name === 'right') return (index + 1) % count
  return index
}

/** The next cursor of some buttons: any arrow or Tab, round at the ends. */
export function buttonsKey(cursor: number, key: Key, count: number): number {
  if (count <= 0 || key.ctrl || key.alt) return cursor
  if (key.name === 'left' || key.name === 'up' || (key.name === 'tab' && key.shift)) return (cursor - 1 + count) % count
  if (key.name === 'right' || key.name === 'down' || key.name === 'tab') return (cursor + 1) % count
  return cursor
}

// ── Screens ───────────────────────────────────────────────────────────────────

export interface ScreenDef<S = unknown, C = unknown> {
  /** First state. May await `ctx`. */
  init?: (ctx: C, args: unknown) => S | Promise<S>
  /** Next state from an event, or `exit()`. Omitted: Esc leaves. */
  update?: (state: S, event: InputEvent | { type: 'refresh' }, ctx: C) => S | ScreenExit | Promise<S | ScreenExit>
  view: (state: S, size: Size) => Node
  /** Ask for a `refresh` event this often while on screen (the host keeps it ≥ 250 ms). */
  refreshMs?: number
}

const EXIT = '__muralink_cli_exit'
export interface ScreenExit { [EXIT]: true }
export const exit = (): ScreenExit => ({ [EXIT]: true })

/** What the host sends for each step. `state` is what the last step returned. */
export interface StepMsg {
  screen: string
  event: InputEvent | { type: 'open'; args?: unknown } | { type: 'refresh' }
  state: unknown
  size: Size
}

export interface Step { state: unknown; view: Node | null; exit?: boolean; refreshMs?: number }

export interface ScreenModule<C = unknown> {
  screens: string[]
  step(msg: StepMsg, ctx: C): Promise<Step>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function defineScreens<C = any>(defs: Record<string, ScreenDef<any, C>>): ScreenModule<C> {
  return {
    screens: Object.keys(defs),
    async step(msg, ctx) {
      const def = Object.prototype.hasOwnProperty.call(defs, msg.screen) ? defs[msg.screen] : undefined
      if (!def) throw new Error(`unknown screen «${msg.screen}»`)
      let state = msg.state
      if (msg.event.type === 'open') {
        state = def.init ? await def.init(ctx, msg.event.args) : null
      } else if (def.update) {
        const r: unknown = await def.update(state, msg.event, ctx)
        if (r && typeof r === 'object' && EXIT in r) return { state: null, view: null, exit: true }
        state = r
      } else if (msg.event.type === 'key' && msg.event.key.name === 'escape') {
        return { state: null, view: null, exit: true }
      }
      return { state, view: def.view(state, msg.size), ...(def.refreshMs ? { refreshMs: def.refreshMs } : {}) }
    },
  }
}

/**
 * The same screens as one action of a sandboxed module:
 *   defineModule({ actions: { cli: screenAction(screens) } })
 * Each step is one ordinary action call, with everything `ctx` brings and limits.
 */
export function screenAction<C>(mod: ScreenModule<C>) {
  return (ctx: C, params: Record<string, string | number | boolean | undefined>): Promise<Step> =>
    mod.step(JSON.parse(String(params['msg'])) as StepMsg, ctx)
}

// ── The boundary ──────────────────────────────────────────────────────────────

const STRIP = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩﻿￹-￻]/g
const LONE_SURROGATE = /\p{Cs}/gu

/**
 * What a string may carry to a terminal: printable text, tabs and newlines. No
 * C0/C1 controls (so no escape sequence, ever) and no bidi overrides (so the
 * text cannot read differently from what it is).
 */
export function sanitizeText(s: string): string {
  return s.replace(STRIP, '').replace(LONE_SURROGATE, '�')
}

export const VIEW_LIMITS = { depth: 32, nodes: 5000, textChars: 256 * 1024, stateChars: 256 * 1024 }

export class CliViewError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CliViewError'
  }
}

const NAMED = new Set(['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'gray', 'grey',
  'brightblack', 'brightred', 'brightgreen', 'brightyellow', 'brightblue', 'brightmagenta', 'brightcyan', 'brightwhite'])

export function isColor(c: unknown): c is Color {
  if (typeof c === 'number') return Number.isInteger(c) && c >= 0 && c <= 255
  return typeof c === 'string' && (NAMED.has(c) || /^#[0-9a-fA-F]{6}$/.test(c))
}

/**
 * The only authority on what a view may be. Rebuilds the tree from known fields:
 * an unknown type throws, an unknown field is dropped, every string comes out
 * sanitized and every number in range. Anything the host paints passed here.
 */
export function checkView(input: unknown): Node {
  let nodes = 0
  let chars = 0
  const str = (v: unknown): string => {
    const s = sanitizeText(typeof v === 'string' ? v : String(v ?? ''))
    chars += s.length
    if (chars > VIEW_LIMITS.textChars) throw new CliViewError('view has too much text')
    return s
  }
  const num = (v: unknown, max = 4096): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : undefined)
  const put = <T extends object, K extends string>(o: T, k: K, v: unknown): void => { if (v !== undefined) (o as Record<string, unknown>)[k] = v }
  const style = (o: Record<string, unknown>): Style => {
    const out: Style = {}
    if (isColor(o['fg'])) out.fg = o['fg']
    if (isColor(o['bg'])) out.bg = o['bg']
    for (const k of ['bold', 'dim', 'italic', 'underline', 'inverse'] as const) if (o[k] === true) out[k] = true
    return out
  }
  const layout = (o: Record<string, unknown>): Layout => {
    const out: Layout = {}
    put(out, 'grow', num(o['grow'], 100))
    put(out, 'width', num(o['width']))
    put(out, 'height', num(o['height']))
    return out
  }
  const content = (v: unknown): string | Span[] => {
    if (!Array.isArray(v)) return str(v)
    return v.map((sp): Span => (typeof sp === 'string' ? { text: str(sp) } : { ...style(sp as Record<string, unknown>), text: str((sp as Span).text) }))
  }
  const walk = (raw: unknown, depth: number): Node => {
    if (!raw || typeof raw !== 'object') throw new CliViewError('a view node must be an object')
    if (depth > VIEW_LIMITS.depth) throw new CliViewError('view is nested too deep')
    if (++nodes > VIEW_LIMITS.nodes) throw new CliViewError('view has too many nodes')
    const o = raw as Record<string, unknown>
    const base = layout(o)
    switch (o['t']) {
      case 'text': {
        const n: TextNode = { t: 'text', text: content(o['text']), ...base, ...style(o) }
        if (o['overflow'] === 'truncate') n.overflow = 'truncate'
        return n
      }
      case 'box': {
        const kids = o['children']
        if (!Array.isArray(kids)) throw new CliViewError('a box needs children')
        const n: BoxNode = { t: 'box', dir: o['dir'] === 'row' ? 'row' : 'column', children: kids.map((c) => walk(c, depth + 1)), ...base }
        for (const k of ['gap', 'padding', 'paddingX', 'paddingY'] as const) put(n, k, num(o[k], 64))
        if (o['border'] === 'single' || o['border'] === 'round' || o['border'] === 'double') n.border = o['border']
        if (isColor(o['borderColor'])) n.borderColor = o['borderColor']
        if (o['title'] !== undefined) n.title = str(o['title'])
        return n
      }
      case 'list': {
        if (!Array.isArray(o['items'])) throw new CliViewError('a list needs items')
        nodes += o['items'].length
        if (nodes > VIEW_LIMITS.nodes) throw new CliViewError('view has too many nodes')
        const n: ListNode = {
          t: 'list',
          items: o['items'].map((it): ListItem => {
            const r = (it ?? {}) as Record<string, unknown>
            return { text: content(r['text']), ...(r['hint'] === undefined ? {} : { hint: str(r['hint']) }) }
          }),
          cursor: typeof o['cursor'] === 'number' && Number.isInteger(o['cursor']) ? o['cursor'] : -1,
          ...base,
        }
        if (o['focused'] === false) n.focused = false
        if (isColor(o['color'])) n.color = o['color']
        return n
      }
      case 'input': {
        const n: InputNode = { t: 'input', value: str(o['value']), ...base }
        if (o['label'] !== undefined) n.label = str(o['label'])
        put(n, 'labelWidth', num(o['labelWidth'], 256))
        put(n, 'cursor', num(o['cursor'], 1 << 24))
        if (o['placeholder'] !== undefined) n.placeholder = str(o['placeholder'])
        if (o['secret'] === true) n.secret = true
        if (o['focused'] === true) n.focused = true
        return n
      }
      case 'select': {
        if (!Array.isArray(o['options'])) throw new CliViewError('a select needs options')
        const n: SelectNode = { t: 'select', options: o['options'].map(str), index: num(o['index'], 1 << 16) ?? 0, ...base }
        if (o['label'] !== undefined) n.label = str(o['label'])
        put(n, 'labelWidth', num(o['labelWidth'], 256))
        if (o['focused'] === true) n.focused = true
        return n
      }
      case 'spinner': {
        const n: SpinnerNode = { t: 'spinner', ...base }
        if (o['label'] !== undefined) n.label = str(o['label'])
        if (isColor(o['color'])) n.color = o['color']
        return n
      }
      case 'status': {
        if (!Array.isArray(o['items'])) throw new CliViewError('a status bar needs items')
        const n: StatusBarNode = { t: 'status', items: o['items'].map((i) => ({ key: str((i as { key?: unknown })?.key), label: str((i as { label?: unknown })?.label) })), ...base }
        if (o['note'] !== undefined) n.note = str(o['note'])
        return n
      }
      case 'progress': {
        const n: ProgressNode = { t: 'progress', ...base }
        if (typeof o['value'] === 'number' && Number.isFinite(o['value'])) n.value = Math.max(0, Math.min(1, o['value']))
        if (o['label'] !== undefined) n.label = str(o['label'])
        if (isColor(o['color'])) n.color = o['color']
        return n
      }
      case 'buttons': {
        if (!Array.isArray(o['items'])) throw new CliViewError('buttons need items')
        nodes += o['items'].length
        if (nodes > VIEW_LIMITS.nodes) throw new CliViewError('view has too many nodes')
        const n: ButtonsNode = {
          t: 'buttons',
          items: o['items'].map((i) => {
            const r = (i ?? {}) as Record<string, unknown>
            return { label: str(r['label']), ...(r['hint'] === undefined ? {} : { hint: str(r['hint']) }) }
          }),
          cursor: num(o['cursor'], 1 << 16) ?? 0,
          ...base,
        }
        if (o['dir'] === 'column') n.dir = 'column'
        if (o['focused'] === false) n.focused = false
        return n
      }
      case 'qr': {
        const size = num(o['size'], 177) ?? 0
        const data = typeof o['data'] === 'string' ? o['data'] : ''
        if (size < 1 || data.length !== size * size || /[^01]/.test(data)) throw new CliViewError('a QR needs size×size modules of 0 and 1')
        return { t: 'qr', size, data, ...(o['big'] === true ? { big: true } : {}), ...base }
      }
      case 'spacer': {
        const n: SpacerNode = { t: 'spacer', ...base }
        put(n, 'size', num(o['size'], 4096))
        return n
      }
      default:
        throw new CliViewError(`unknown view node «${String(o['t'])}»`)
    }
  }
  return walk(input, 0)
}

// ── Long work: steps ─────────────────────────────────────────────────────────
//
// How anything long says what it is doing, the same everywhere: a deploy script, a package's install.sh, a
// module's adapter. One line each, printed or kept in a log. The terminal draws them with its step view and the
// desktop with its wizard; with neither, they are still readable.
//
//   ▸ a step     ✗ what failed     ✓ how it ended     anything else: what it is doing now

export type StepLine =
  | { kind: 'step' | 'fail' | 'done' | 'detail'; text: string }

/** What one line of output means. Nothing here is a failure of the parser: an unknown line is a detail. */
export function parseStepLine(raw: string): StepLine | null {
  const line = raw.trimEnd()
  const t = line.trimStart()
  if (!t) return null
  if (t.startsWith('▸')) return { kind: 'step', text: t.replace(/^▸\s*/, '') }
  if (t.startsWith('✗')) return { kind: 'fail', text: t.replace(/^✗\s*/, '') }
  // Indented «✓» is a check inside a step (a detail); at the margin, the result of the whole run.
  if (line.startsWith('✓')) return { kind: 'done', text: t.replace(/^✓\s*/, '') }
  return { kind: 'detail', text: t }
}

/** What a long process is given to say how it goes. It knows nothing about who draws it. */
export interface StepReporter {
  step(label: string): void
  detail(text: string): void
  fail(text: string): void
  done(text: string): void
}

/** Pass along lines someone else wrote (a script's output, a log being followed). */
export function reportLines(r: StepReporter, text: string): void {
  for (const raw of text.split(/[\r\n]+/)) {
    const line = parseStepLine(raw)
    if (line?.kind === 'step') r.step(line.text)
    else if (line?.kind === 'fail') r.fail(line.text)
    else if (line?.kind === 'done') r.done(line.text)
    else if (line) r.detail(line.text)
  }
}

/** A reporter that writes the lines: for an adapter or a server part, whose output a host reads. */
export function lineReporter(write: (line: string) => void): StepReporter {
  const one = (s: string) => s.replace(/[\r\n]+/g, ' ')
  return {
    step: (l) => write(`▸ ${one(l)}`),
    detail: (t) => write(`  ${one(t)}`),
    fail: (t) => write(`✗ ${one(t)}`),
    done: (t) => write(`✓ ${one(t)}`),
  }
}
