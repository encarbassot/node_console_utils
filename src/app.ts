// A stack of screens on a Terminal: events go to the top one, and any change
// repaints the difference, at most once per turn of the event loop.

import type { Node, Size } from './contract.ts'
import { ScreenBuffer, StylePool, renderDiff, type Cursor, type Rect } from './buffer.ts'
import type { TuiEvent } from './keys.ts'
import { Terminal, processIO, type TermIO } from './terminal.ts'
import { SPINNER_MS, paintNode, type PaintCtx } from './view.ts'

export interface Screen {
  view(size: Size): Node
  onEvent?(ev: TuiEvent): void
  /** Ctrl+C. Default: leave the app. */
  onInterrupt?(): void
  /** Now on top (pushed, or the one above it left). */
  onShow?(): void
  onHide?(): void
}

export interface AppOptions {
  io?: TermIO
  now?: () => number
  /** Report the mouse: a screen gets `mouse` events and, on what it marked with `clickable`, `click`. */
  mouse?: 'click' | 'hover'
}

export class App<R = void> {
  readonly term: Terminal
  private stack: Screen[] = []
  private pool: StylePool
  private prev: ScreenBuffer | null = null
  private prevCursor: Cursor | null = null
  private scheduled = false
  private animTimer: ReturnType<typeof setTimeout> | null = null
  private done: ((value: R) => void) | null = null
  private failed: ((err: unknown) => void) | null = null
  private lending = false
  private readonly now: () => number
  private hits: { id: string; rect: Rect }[] = []
  private pressed: string | undefined
  /** The `clickable` under the pointer. Needs `mouse: 'hover'`. */
  hover: string | undefined

  constructor(opts: AppOptions = {}) {
    this.now = opts.now ?? Date.now
    this.term = new Terminal(opts.io ?? processIO(), {
      onEvent: (ev) => this.onEvent(ev),
      onInvalidate: () => { this.prev = null; this.prevCursor = null; this.invalidate() },
      onFatal: () => this.clearTimers(),
    }, opts.mouse ? { mouse: opts.mouse } : {})
    this.pool = new StylePool(this.term.colorMode)
  }

  get size(): Size { return this.term.size }
  get top(): Screen | undefined { return this.stack[this.stack.length - 1] }

  run(first: Screen): Promise<R> {
    this.term.start()
    this.push(first)
    return new Promise<R>((resolve, reject) => { this.done = resolve; this.failed = reject })
  }

  push(s: Screen): void {
    this.top?.onHide?.()
    this.stack.push(s)
    s.onShow?.()
    this.invalidate()
  }

  pop(): void {
    this.stack.pop()?.onHide?.()
    this.top?.onShow?.()
    this.invalidate()
  }

  /** Leave, with the terminal back as it was. */
  exit(value: R): void {
    this.clearTimers()
    for (const s of this.stack.splice(0).reverse()) s.onHide?.()
    this.term.stop()
    this.done?.(value)
  }

  /** Lend the terminal (for a screen still in Ink), and repaint when it comes back. */
  async lend<T>(fn: () => Promise<T>): Promise<T> {
    this.clearTimers()
    this.lending = true
    try {
      return await this.term.lend(fn)
    } finally {
      this.lending = false
      this.invalidate()
    }
  }

  /** Something changed: repaint soon. */
  invalidate(): void {
    if (this.scheduled) return
    this.scheduled = true
    setImmediate(() => {
      this.scheduled = false
      this.paint()
    })
  }

  private clearTimers(): void {
    if (this.animTimer) { clearTimeout(this.animTimer); this.animTimer = null }
  }

  private hitAt(x: number, y: number): string | undefined {
    // Painted last = on top.
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const { id, rect: r } = this.hits[i]!
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return id
    }
    return undefined
  }

  private onEvent(ev: TuiEvent): void {
    const top = this.top
    if (!top) return
    try {
      if (ev.type === 'mouse') {
        const hit = this.hitAt(ev.x, ev.y)
        this.hover = hit
        top.onEvent?.(hit ? { ...ev, hit } : ev)
        if (ev.action === 'down' && ev.button === 0) this.pressed = hit
        if (ev.action === 'up' && ev.button === 0) {
          if (hit && hit === this.pressed && this.top === top) top.onEvent?.({ type: 'click', hit, x: ev.x, y: ev.y })
          this.pressed = undefined
        }
      } else if (ev.type === 'key' && ev.key.ctrl && ev.key.name === 'c') {
        if (top.onInterrupt) top.onInterrupt()
        else this.exit(undefined as R)
      } else {
        top.onEvent?.(ev)
      }
    } catch (err) {
      this.fail(err)
    }
    this.invalidate()
  }

  private fail(err: unknown): void {
    this.clearTimers()
    this.term.stop()
    this.failed?.(err)
  }

  /** The current frame as a buffer. Exposed for the checks. */
  paint(): void {
    if (!this.term.isActive || this.lending) return
    const top = this.top
    if (!top) return
    const { cols, rows } = this.term.size
    const buf = new ScreenBuffer(cols, rows)
    const ctx: PaintCtx = { buf, pool: this.pool, now: this.now(), cursor: null, animated: false, hits: [] }
    try {
      paintNode(top.view({ cols, rows }), { x: 0, y: 0, w: cols, h: rows }, ctx)
    } catch (err) {
      this.fail(err)
      return
    }
    this.hits = ctx.hits!
    const body = renderDiff(this.prev, buf, this.pool)
    const moved = (ctx.cursor?.x !== this.prevCursor?.x) || (ctx.cursor?.y !== this.prevCursor?.y)
    if (body || moved) {
      // Synchronized output: a terminal that knows it shows the frame at once; the others ignore it.
      const hide = this.prevCursor ? '\x1b[?25l' : ''
      const show = ctx.cursor ? `\x1b[${ctx.cursor.y + 1};${ctx.cursor.x + 1}H\x1b[?25h` : ''
      this.term.write(`\x1b[?2026h${hide}${body}${show}\x1b[?2026l`)
    }
    this.prev = buf
    this.prevCursor = ctx.cursor
    this.clearTimers()
    if (ctx.animated) this.animTimer = setTimeout(() => this.invalidate(), SPINNER_MS)
  }
}
