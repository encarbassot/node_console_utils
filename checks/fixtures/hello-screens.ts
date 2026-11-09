// A list, a text field, a status bar. Esc leaves; Ctrl+C is the host's.
import { column, defineScreens, exit, input, inputKey, list, listKey, spacer, statusBar, text } from '../../src/contract.ts'

export default defineScreens<unknown>({
  notes: {
    init: () => ({ notes: ['Primera nota'], cursor: 0, field: { value: '', cursor: 0 } }),
    update: (s, ev) => {
      if (ev.type === 'paste') return { ...s, field: inputKey(s.field, ev) }
      if (ev.type !== 'key') return s
      if (ev.key.name === 'escape') return exit()
      if (ev.key.name === 'enter' && s.field.value.trim()) {
        return { ...s, notes: [...s.notes, s.field.value.trim()], field: { value: '', cursor: 0 } }
      }
      const cursor = listKey(s.cursor, ev.key, s.notes.length)
      return { ...s, cursor, field: inputKey(s.field, ev) }
    },
    view: (s, size) => column([
      text(`${s.notes.length} notas · ${size.cols}×${size.rows}`, { bold: true }),
      spacer(),
      list({ items: s.notes, cursor: s.cursor, grow: 1 }),
      input({ label: 'Nueva:', value: s.field.value, cursor: s.field.cursor, placeholder: 'escribe y pulsa ↵', focused: true }),
      statusBar([{ key: '↑↓', label: 'mover' }, { key: '↵', label: 'añadir' }, { key: 'Esc', label: 'volver' }]),
    ], { paddingX: 1 }),
  },
})
