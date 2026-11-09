// Every kind of byte a terminal sends, cut in every place it can arrive cut.
import assert from 'node:assert/strict'
import type { InputEvent, Key } from '../src/contract.ts'
import { KeyDecoder, type TuiEvent } from '../src/keys.ts'

let failed = 0
function check(name: string, fn: () => void) {
  try { fn(); console.log(`  ok  ${name}`) } catch (err) { failed++; console.log(`  FAIL ${name}\n       ${err instanceof Error ? err.stack : err}`) }
}

const decode = (s: string | Uint8Array): InputEvent[] => {
  const d = new KeyDecoder()
  return [...d.push(s), ...d.flush()] as InputEvent[]
}
const keys = (s: string | Uint8Array): Key[] => decode(s).map((e) => (e as { key: Key }).key)
const one = (s: string | Uint8Array): Key => {
  const k = keys(s)
  assert.equal(k.length, 1, `${JSON.stringify(s)} gave ${JSON.stringify(k)}`)
  return k[0]!
}
const is = (s: string, name: string, mods: Partial<Key> = {}) => {
  const k = one(s)
  assert.equal(k.name, name, JSON.stringify(s))
  for (const [m, v] of Object.entries({ ctrl: false, alt: false, shift: false, meta: false, ...mods })) assert.equal(k[m as keyof Key], v, `${JSON.stringify(s)} ${m}`)
}

check('arrows, in every dialect', () => {
  for (const [s, n] of [['\x1b[A', 'up'], ['\x1b[B', 'down'], ['\x1b[C', 'right'], ['\x1b[D', 'left'], ['\x1bOA', 'up'], ['\x1bOD', 'left']] as const) is(s, n)
})

check('arrows with modifiers', () => {
  is('\x1b[1;2A', 'up', { shift: true })
  is('\x1b[1;3B', 'down', { alt: true })
  is('\x1b[1;5C', 'right', { ctrl: true })
  is('\x1b[1;6D', 'left', { ctrl: true, shift: true })
  is('\x1b[1;9A', 'up', { meta: true })
  is('\x1b[a', 'up', { shift: true })          // rxvt
  is('\x1bOa', 'up', { ctrl: true })           // rxvt
  is('\x1b\x1b[A', 'up', { alt: true })        // ESC prefix
})

check('navigation keys', () => {
  is('\x1b[H', 'home'); is('\x1b[F', 'end'); is('\x1bOH', 'home'); is('\x1bOF', 'end')
  is('\x1b[1~', 'home'); is('\x1b[4~', 'end'); is('\x1b[7~', 'home'); is('\x1b[8~', 'end')
  is('\x1b[2~', 'insert'); is('\x1b[3~', 'delete'); is('\x1b[5~', 'pageup'); is('\x1b[6~', 'pagedown')
  is('\x1b[3;5~', 'delete', { ctrl: true })
  is('\x1b[Z', 'tab', { shift: true })
})

check('function keys: xterm, VT, Linux and Windows consoles', () => {
  for (const [s, n] of [['\x1bOP', 'f1'], ['\x1bOQ', 'f2'], ['\x1bOR', 'f3'], ['\x1bOS', 'f4'], ['\x1b[15~', 'f5'], ['\x1b[17~', 'f6'], ['\x1b[18~', 'f7'], ['\x1b[19~', 'f8'], ['\x1b[20~', 'f9'], ['\x1b[21~', 'f10'], ['\x1b[23~', 'f11'], ['\x1b[24~', 'f12'],
    ['\x1b[11~', 'f1'], ['\x1b[12~', 'f2'], ['\x1b[13~', 'f3'], ['\x1b[14~', 'f4'], ['\x1b[[A', 'f1'], ['\x1b[[B', 'f2'], ['\x1b[[E', 'f5'], ['\x1b[34~', 'f20']] as const) is(s, n)
  is('\x1b[1;2P', 'f1', { shift: true })
  is('\x1b[15;5~', 'f5', { ctrl: true })
})

check('Ctrl: letters, the odd ones, and Enter stays Enter', () => {
  is('\x03', 'c', { ctrl: true }); is('\x01', 'a', { ctrl: true }); is('\x1a', 'z', { ctrl: true })
  is('\x00', 'space', { ctrl: true }); is('\x1c', '\\', { ctrl: true }); is('\x1f', '_', { ctrl: true })
  is('\r', 'enter'); is('\n', 'enter'); is('\t', 'tab'); is('\x7f', 'backspace')
  is('\b', 'backspace', { ctrl: true })
})

check('Alt: ESC prefix on a char, a control and UTF-8', () => {
  is('\x1ba', 'a', { alt: true })
  is('\x1bA', 'a', { alt: true, shift: true })
  is('\x1b\r', 'enter', { alt: true })
  is('\x1b\x7f', 'backspace', { alt: true })
  is('\x1bñ', 'ñ', { alt: true })
  is('\x1b\x03', 'c', { alt: true, ctrl: true })
  assert.equal(one('\x1ba').text, undefined)
})

check('kitty and modifyOtherKeys', () => {
  is('\x1b[97;5u', 'a', { ctrl: true })
  is('\x1b[13;2u', 'enter', { shift: true })
  is('\x1b[27;5;13~', 'enter', { ctrl: true })
  is('\x1b[27u', 'escape')
})

check('text: printable keys carry what they type', () => {
  assert.deepEqual(keys('aB ').map((k) => [k.name, k.text, k.shift]), [['a', 'a', false], ['b', 'B', true], ['space', ' ', false]])
  assert.deepEqual(keys('ñ日😀').map((k) => k.text), ['ñ', '日', '😀'])
  assert.deepEqual(keys('👨‍👩‍👧é🇪🇸').map((k) => k.text), ['👨‍👩‍👧', 'é', '🇪🇸'])
})

check('UTF-8 cut at every byte', () => {
  const bytes = Buffer.from('a€😀ñ')
  for (let cut = 0; cut <= bytes.length; cut++) {
    const d = new KeyDecoder()
    const evs = [...d.push(bytes.subarray(0, cut)), ...d.push(bytes.subarray(cut))]
    assert.deepEqual(evs.map((e) => (e as { key: Key }).key.text), ['a', '€', '😀', 'ñ'], `cut ${cut}`)
  }
  assert.equal(one(Buffer.from([0xff])).text, '�')
})

check('sequences cut at every byte', () => {
  for (const seq of ['\x1b[A', '\x1b[1;5C', '\x1bOP', '\x1b[15~', '\x1b[[A', '\x1b[97;5u']) {
    const whole = keys(seq)
    for (let cut = 1; cut < seq.length; cut++) {
      const d = new KeyDecoder()
      const evs = [...d.push(seq.slice(0, cut)), ...d.push(seq.slice(cut))]
      assert.deepEqual(evs.map((e) => (e as { key: Key }).key), whole, `${JSON.stringify(seq)} cut ${cut}`)
    }
  }
})

check('Escape: pending until flush, and not when more comes', () => {
  const d = new KeyDecoder()
  assert.deepEqual(d.push('\x1b'), [])
  assert.equal(d.pending, true)
  assert.equal((d.flush()[0] as { key: Key }).key.name, 'escape')
  assert.equal(d.pending, false)
  assert.equal(new KeyDecoder().flush().length, 0)
  assert.equal(keys('\x1b\x1b').length, 2)
  // A second press while the first is pending, then a letter.
  assert.deepEqual(keys('\x1b\x1bx').map((k) => [k.name, k.alt]), [['escape', false], ['x', true]])
})

check('`ESC [` that never finishes is Alt+[', () => {
  is('\x1b[', '[', { alt: true })
  is('\x1bO', 'o', { alt: true, shift: true })
})

check('bracketed paste: one event, with no keys inside, in pieces', () => {
  const evs = decode('x\x1b[200~línea\x1b[A\r\n2\rfin\x1b[201~y')
  assert.equal(evs.length, 3)
  assert.equal((evs[0] as { key: Key }).key.text, 'x')
  assert.deepEqual(evs[1], { type: 'paste', text: 'línea\x1b[A\n2\nfin' })
  assert.equal((evs[2] as { key: Key }).key.text, 'y')
  const whole = '\x1b[200~abc😀def\x1b[201~'
  for (let cut = 1; cut < whole.length; cut++) {
    const d = new KeyDecoder()
    const got = [...d.push(whole.slice(0, cut)), ...d.push(whole.slice(cut))]
    assert.deepEqual(got, [{ type: 'paste', text: 'abc😀def' }], `cut ${cut}`)
  }
  const d = new KeyDecoder()
  const out: TuiEvent[] = [...d.push('\x1b[200~')]
  for (let i = 0; i < 50; i++) out.push(...d.push('0123456789'))
  out.push(...d.push('\x1b[201~'))
  assert.equal((out[0] as { text: string }).text.length, 500)
})

check('what we do not know is swallowed whole, never typed', () => {
  assert.equal(keys('\x1b[<0;10;20M').length, 0)              // SGR mouse
  assert.equal(keys('\x1b[?1;2c').length, 0)                  // device attributes
  assert.equal(keys('\x1b[I').length, 0)                      // focus
  assert.equal(keys('\x1b[999~').length, 0)
  assert.equal(keys('\x1b]11;rgb:0/0/0\x07').length, 0)       // OSC answer
  assert.equal(keys('\x1b]11;rgb:0/0/0\x1b\\').length, 0)
  assert.equal(keys('\x1bPabc\x1b\\').length, 0)              // DCS
  assert.deepEqual(keys('\x1b[<0;1;1Mz').map((k) => k.text), ['z'])
  assert.equal(keys('\u0085').length, 0)                      // C1
})

check('a stream of everything never throws and always drains', () => {
  let seed = 7
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  const d = new KeyDecoder()
  for (let i = 0; i < 3000; i++) {
    const chunk = new Uint8Array(1 + rnd(16)).map(() => (rnd(3) === 0 ? 0x1b : rnd(256)))
    d.push(chunk)
    if (rnd(4) === 0) d.flush()
  }
  d.push('\x1b[201~')                                         // out of a paste, if one opened
  d.flush()
  assert.equal(d.pending, false)
  const k = d.push('z')
  assert.equal((k[k.length - 1] as { key: Key }).key.text, 'z')
})

check('mouse: swallowed unless asked for', () => {
  assert.deepEqual(decode('\x1b[<0;5;7M'), [])
})

check('mouse: SGR, cut anywhere, with buttons, wheel, moves and modifiers', () => {
  const d = new KeyDecoder({ mouse: true })
  const seq = '\x1b[<0;5;7M\x1b[<0;5;7m\x1b[<2;1;1M\x1b[<64;2;3M\x1b[<65;2;3M\x1b[<35;9;9M\x1b[<20;1;1M'
  const out = [...seq].flatMap((c) => d.push(c))
  assert.deepEqual(out.map((e) => e.type === 'mouse' && [e.action, e.button, e.x, e.y]), [
    ['down', 0, 4, 6], ['up', 0, 4, 6], ['down', 2, 0, 0], ['wheel', -1, 1, 2], ['wheel', 1, 1, 2], ['move', 3, 8, 8], ['down', 0, 0, 0],
  ])
  const last = out[out.length - 1]!
  assert.ok(last.type === 'mouse' && last.shift && last.ctrl && !last.alt)
  assert.deepEqual(d.push('a').map((e) => e.type), ['key'], 'keys still work after')
})

if (failed) { console.log(`\n${failed} failed`); process.exit(1) }
console.log('\nkeys ok')
