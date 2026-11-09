// Questions in the flow of the terminal: what was answered stays above, as a line,
// and the rest of the output goes on below. One primitive, `screen`, and the usual
// questions on top of it. Wizards and shell scripts are made of these.
//
// Everything is drawn on /dev/tty when asked (ttyIO), so a script can capture the
// answer with x=$(…) and still show the question.

import { openSync, writeSync } from 'node:fs'
import tty from 'node:tty'
import type { InputEvent, Node, Size, Span } from './contract.ts'
import { buttons, buttonsKey, column, input, inputKey, list, listKey, spacer, statusBar, text } from './contract.ts'
import { InlineRegion } from './inline.ts'
import { Terminal, processIO, type InStream, type OutStream, type TermIO } from './terminal.ts'
import { SPINNER_MS, measure, paintNode } from './view.ts'

/** The terminal itself, whatever stdin and stdout are piped to. null = there is none. */
export function ttyIO(): TermIO | null {
  if (process.platform === 'win32') return process.stdin.isTTY && process.stderr.isTTY ? { ...processIO(), stdout: process.stderr as unknown as OutStream, writeNow: (s) => { process.stderr.write(s) } } : null
  try {
    const fd = openSync('/dev/tty', 'r+')
    return {
      ...processIO(),
      stdin: new tty.ReadStream(fd) as unknown as InStream,
      stdout: new tty.WriteStream(openSync('/dev/tty', 'r+')) as unknown as OutStream,
      writeNow: (s) => { try { writeSync(fd, s) } catch { /* the terminal went away */ } },
    }
  } catch {
    return null
  }
}

export interface PromptScreen<T> {
  view(size: Size, now: number): Node
  /** `finish` ends the screen with that answer. Ctrl+C always ends it with null. */
  onEvent?(ev: InputEvent, finish: (value: T) => void): void
  /** Called once on showing it; may finish by itself, and returns what to undo on leaving. */
  onShow?(finish: (value: T) => void, redraw: () => void): (() => void) | void
  /** What stays in the scrollback for this answer. Nothing: the screen leaves no trace. */
  summary?(value: T | null): Node | null
}

const CANCEL = (): Node => text('Cancelado.', { dim: true })

export class Prompts {
  private readonly term: Terminal
  private readonly region: InlineRegion
  private current: { event: (ev: InputEvent) => void; paint: () => void } | null = null
  private started = false
  private resized = false

  constructor(io: TermIO = processIO()) {
    this.term = new Terminal(io, {
      onEvent: (ev) => {
        if (ev.type === 'resize') { this.resized = true; this.region.resized(ev.cols); return }
        if (ev.type === 'key' || ev.type === 'paste') this.current?.event(ev)
      },
      onInvalidate: () => {
        if (this.resized) this.resized = false
        else this.region.reset()
        this.current?.paint()
      },
    }, { inline: true })
    this.region = new InlineRegion(this.term)
  }

  get size(): Size { return this.term.size }

  private start(): void {
    if (this.started) return
    this.started = true
    this.term.start()
  }

  /** Back to how the terminal was. Safe to call twice. */
  stop(): void {
    this.current = null
    this.started = false
    this.term.stop()
  }

  /** A line (or any node) above whatever comes next. */
  note(node: Node): void {
    this.start()
    this.region.drawNode(node)
    this.region.commit()
  }

  screen<T>(s: PromptScreen<T>): Promise<T | null> {
    this.start()
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null
      let undo: (() => void) | void = undefined
      let done = false
      const paint = () => {
        if (done) return
        if (timer) { clearTimeout(timer); timer = null }
        const size = this.term.size
        const now = Date.now()
        const node = s.view(size, now)
        const h = measure(node, size.cols).h
        let animated = false
        this.region.draw(h, (ctx) => {
          ctx.now = now
          paintNode(node, { x: 0, y: 0, w: size.cols, h: Math.max(h, 1) }, ctx)
          animated = ctx.animated
        })
        if (animated) timer = setTimeout(paint, SPINNER_MS)
      }
      const finish = (value: T | null) => {
        if (done) return
        done = true
        if (timer) clearTimeout(timer)
        if (undo) undo()
        this.current = null
        const after = s.summary ? s.summary(value) : null
        if (after) {
          this.region.clear()
          this.region.drawNode(after)
          this.region.commit()
        } else {
          this.region.clear()
        }
        resolve(value)
      }
      this.current = {
        paint,
        event: (ev) => {
          if (ev.type === 'key' && ev.key.ctrl && ev.key.name === 'c') { finish(null); return }
          s.onEvent?.(ev, finish)
          paint()
        },
      }
      undo = s.onShow?.(finish, paint)
      paint()
    })
  }

  /** A text. null = cancelled (Esc, Ctrl+C). */
  input(o: { label: string; value?: string; placeholder?: string; secret?: boolean; hint?: string; check?: (v: string) => string | null; empty?: boolean }): Promise<string | null> {
    const st = { value: o.value ?? '', cursor: (o.value ?? '').length }
    let problem: string | null = null
    return this.screen<string>({
      view: () => column([
        input({ label: o.label, value: st.value, cursor: st.cursor, focused: true, ...(o.placeholder ? { placeholder: o.placeholder } : {}), ...(o.secret ? { secret: true } : {}) }),
        problem ? text(problem, { fg: 'red' }) : o.hint ? text(o.hint, { dim: true }) : null,
      ]),
      onEvent: (ev, finish) => {
        if (ev.type === 'key' && ev.key.name === 'escape') { finish(null as unknown as string); return }
        if (ev.type === 'key' && ev.key.name === 'enter') {
          const v = st.value.trim()
          problem = !v && !o.empty ? 'Escribe algo, o Esc para cancelar.' : o.check ? o.check(v) : null
          if (!problem) finish(v)
          return
        }
        const next = inputKey(st, ev)
        if (next !== st) problem = null
        st.value = next.value
        st.cursor = next.cursor
      },
      summary: (v) => (v === null ? CANCEL() : text([{ text: '✓ ', fg: 'green' }, { text: `${o.label} `, dim: true }, { text: o.secret ? '•'.repeat(Math.min(v.length, 12)) : v }], { overflow: 'truncate' })),
    })
  }

  /** One of these, in boxes or as a list. The index, or null. */
  choose(o: { title?: string; items: (string | { label: string; hint?: string })[]; cursor?: number; list?: boolean; keepAnswer?: boolean }): Promise<number | null> {
    const items = o.items.map((i) => (typeof i === 'string' ? { label: i } : i))
    let cursor = o.cursor ?? 0
    return this.screen<number>({
      view: (size) => column([
        o.title ? text(o.title, { bold: true }) : null,
        o.list
          ? list({ items: items.map((i) => ({ text: i.label, ...(i.hint ? { hint: i.hint } : {}) })), cursor, height: Math.min(items.length, Math.max(1, size.rows - 4)) })
          : buttons({ items, cursor }),
        statusBar([{ key: '←→', label: 'elegir' }, { key: '↵', label: 'aceptar' }, { key: 'Esc', label: 'cancelar' }]),
      ]),
      onEvent: (ev, finish) => {
        if (ev.type !== 'key') return
        if (ev.key.name === 'escape') { finish(null as unknown as number); return }
        if (ev.key.name === 'enter') { finish(cursor); return }
        cursor = o.list ? listKey(cursor, ev.key, items.length) : buttonsKey(cursor, ev.key, items.length)
      },
      summary: (v) => {
        if (o.keepAnswer === false) return null
        if (v === null) return CANCEL()
        const answer: Span[] = [{ text: '✓ ', fg: 'green' }]
        if (o.title) answer.push({ text: `${o.title} `, dim: true })
        answer.push({ text: items[v]!.label })
        return text(answer, { overflow: 'truncate' })
      },
    })
  }

  /** Yes or no. null = cancelled. */
  async confirm(question: string, opts: { yes?: string; no?: string; defaultNo?: boolean } = {}): Promise<boolean | null> {
    const i = await this.choose({ title: question, items: [opts.yes ?? 'Sí', opts.no ?? 'No'], cursor: opts.defaultNo ? 1 : 0 })
    return i === null ? null : i === 0
  }
}

export const blank = (): Node => spacer(1)
