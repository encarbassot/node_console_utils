// Hosting a module's screen: the boundary between its code and the terminal.
//
// A module gets the rows between our two bars, the events while it is on top,
// and nothing else:
//
//  - The bars are the host's and name the module, so it cannot pose as the
//    orchester asking for something.
//  - Ctrl+C never reaches it: it always leaves, whatever the module is doing.
//  - Its answers pass checkView (no raw bytes, no escape sequences, no unknown
//    nodes) and are painted clipped to its rows.
//  - One step at a time, a bounded queue, bounded state and a visible «no
//    responde» when it hangs. A step that throws ends the screen, in words.
//
// The driver is how a step runs: in this process for a first-party module,
// through the sandbox for an external one. This file cannot tell the difference.

import { CliViewError, VIEW_LIMITS, checkView, column, sanitizeText, spinner, statusBar, text, type Node, type Size, type Step, type StepMsg } from './contract.ts'
import type { TuiEvent } from './keys.ts'
import type { App, Screen } from './app.ts'

export interface ScreenDriver {
  step(msg: StepMsg): Promise<Step>
}

/** The driver of a sandboxed module: each step is its `cli` action, one ordinary sandbox call. */
export function actionDriver(call: (params: { msg: string }) => Promise<unknown>): ScreenDriver {
  return { step: async (msg) => (await call({ msg: JSON.stringify(msg) })) as Step }
}

export interface ModuleScreenOptions {
  moduleId: string
  moduleName?: string
  screen: string
  title?: string
  driver: ScreenDriver
  args?: unknown
  /** Back to whatever opened it. */
  onClose: () => void
  /** Show «no responde» after this long. Default 3 s. */
  slowMs?: number
}

const MAX_QUEUE = 64
const MAX_PASTE = 64 * 1024
const MIN_REFRESH_MS = 250

export class ModuleScreen implements Screen {
  private state: unknown = null
  private content: Node | null = null
  private failure: string | null = null
  private busy = false
  private slow = false
  private closed = false
  private queue: StepMsg['event'][] = []
  private refreshTimer: ReturnType<typeof setTimeout> | null = null
  private slowTimer: ReturnType<typeof setTimeout> | null = null
  private opened = false
  private visible = false
  private lastRefresh = 0

  constructor(private readonly app: App<unknown>, private readonly o: ModuleScreenOptions) {}

  onShow(): void {
    this.visible = true
    if (!this.opened) {
      this.opened = true
      this.enqueue({ type: 'open', ...(this.o.args === undefined ? {} : { args: this.o.args }) })
    } else {
      this.scheduleRefresh()
    }
  }

  onHide(): void {
    this.visible = false
    if (this.refreshTimer) { clearTimeout(this.refreshTimer); this.refreshTimer = null }
    if (this.slowTimer) { clearTimeout(this.slowTimer); this.slowTimer = null }
  }

  /** Always the host's, never the module's. */
  onInterrupt(): void {
    this.close()
  }

  onEvent(ev: TuiEvent): void {
    if (this.closed || ev.type === 'mouse' || ev.type === 'click') return
    if (this.failure) {
      if (ev.type === 'key' && (ev.key.name === 'escape' || ev.key.name === 'enter')) this.close()
      return
    }
    if (ev.type === 'paste') this.enqueue({ type: 'paste', text: ev.text.slice(0, MAX_PASTE) })
    else this.enqueue(ev)
  }

  view(): Node {
    const title = sanitizeText(this.o.title ?? this.o.screen)
    const who = sanitizeText(this.o.moduleName ?? this.o.moduleId)
    const bar = text(` módulo «${who}» · ${title} `, { inverse: true, overflow: 'truncate' })
    const foot = statusBar([{ key: 'Ctrl+C', label: 'salir del módulo' }], this.slow ? { note: 'el módulo no responde…' } : {})
    const body: Node = this.failure
      ? column([
          text(`El módulo ha fallado: ${this.failure}`, { fg: 'red' }),
          text('Esc para volver.', { dim: true }),
        ], { padding: 1, grow: 1 })
      : this.content
        ? column([this.content], { grow: 1 })
        : column([spinner('Abriendo…', { color: 'cyan' })], { padding: 1, grow: 1 })
    return column([bar, body, foot])
  }

  private close(): void {
    if (this.closed) return
    this.closed = true
    this.queue = []
    this.onHide()
    this.o.onClose()
  }

  private enqueue(event: StepMsg['event']): void {
    if (this.closed || this.failure) return
    if (this.queue.length >= MAX_QUEUE) this.queue.shift()
    this.queue.push(event)
    void this.pump()
  }

  private async pump(): Promise<void> {
    if (this.busy) return
    this.busy = true
    while (this.queue.length && !this.closed && !this.failure) {
      const event = this.queue.shift()!
      this.slowTimer = setTimeout(() => { this.slow = true; this.app.invalidate() }, this.o.slowMs ?? 3000)
      try {
        const step = await this.o.driver.step({ screen: this.o.screen, event, state: this.state, size: this.regionSize() })
        if (this.closed) break
        this.accept(step)
      } catch (err) {
        if (this.closed) break
        this.failure = sanitizeText(err instanceof Error ? err.message : String(err)).slice(0, 500)
      } finally {
        if (this.slowTimer) { clearTimeout(this.slowTimer); this.slowTimer = null }
        this.slow = false
      }
      this.app.invalidate()
    }
    this.busy = false
  }

  /** The module's rows: the screen minus our two bars. */
  private regionSize(): Size {
    const { cols, rows } = this.app.size
    return { cols, rows: Math.max(1, rows - 2) }
  }

  private accept(step: Step): void {
    if (!step || typeof step !== 'object') throw new CliViewError('a step must return an object')
    if (step.exit === true) { this.close(); return }
    const json = JSON.stringify(step.state ?? null)
    if (json.length > VIEW_LIMITS.stateChars) throw new CliViewError('screen state is too large')
    // Through JSON even in process: a screen's state is data, in every driver.
    this.state = JSON.parse(json) as unknown
    const view = checkView(step.view)
    view.grow = view.grow ?? 1
    this.content = view
    this.lastRefresh = typeof step.refreshMs === 'number' && step.refreshMs > 0 ? Math.max(step.refreshMs, MIN_REFRESH_MS) : 0
    this.scheduleRefresh()
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer) { clearTimeout(this.refreshTimer); this.refreshTimer = null }
    if (!this.lastRefresh || !this.visible) return
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null
      this.enqueue({ type: 'refresh' })
    }, this.lastRefresh)
  }
}
