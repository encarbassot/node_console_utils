import readline from 'readline';
import process from 'process';
import { createAsciiBox, c } from './beautyConsole.js';

class ElioCliAction {
  constructor(label, callback, options = {}) {
    this.label = label || 'Action';
    this.callback = callback;
    this.pause = options.pause !== undefined ? options.pause : true;
    this.pauseMessage = options.pauseMessage || 'Press Enter to continue...';
  }
}

class ElioCliInput {
  constructor(labelOrOptions, ...names) {
    let options = {};
    let inputNames = names;

    if (labelOrOptions && typeof labelOrOptions === 'object' && !Array.isArray(labelOrOptions)) {
      options = labelOrOptions;
    } else if (labelOrOptions !== undefined) {
      inputNames = [labelOrOptions, ...names];
    }

    this.names = inputNames.filter(Boolean).map((n) => String(n));
    this.label = options.label || (this.names.length > 0 ? `Input: ${this.names.join(', ')}` : 'Input');
    this.questions = options.questions || {};
    this.hidden = Array.isArray(options.hidden) ? options.hidden : [];
    this.onSubmit = options.onSubmit;
    this.pause = options.pause !== undefined ? options.pause : true;
    this.pauseMessage = options.pauseMessage || 'Press Enter to continue...';
  }

  toParams() {
    return this.names.map((name) => ({
      name,
      question: this.questions[name],
      hidden: this.hidden.includes(name)
    }));
  }
}

export default class ElioCliMenu {
  // `menus` es un array de items: Action | Input | ElioCliMenu | { label, action?, submenu?, params? }
  constructor(menus = [], { title = 'Menu', makeBucle = false } = {}) {
    const items = Array.isArray(menus) ? [...menus] : [];
    if (makeBucle && !items.some((it) => (it && it.label === 'Exit') || (it instanceof ElioCliAction && it.label === 'Exit'))) {
      items.push(new ElioCliAction('Exit', () => this._cleanupAndExit()));
    }
    this.title = title;
    this.items = items;
    this.stack = [{ title, items }];
    this.selected = 0;
    this.stdin = process.stdin;
  }

  // Inicia el bucle del menú (async). Este método no retorna hasta que el
  // usuario salga de la aplicación.
  async start() {
    if (this.stdin.isTTY) this.stdin.resume();
    readline.emitKeypressEvents(this.stdin);
    if (this.stdin.isTTY) this.stdin.setRawMode(true);
    await this._loop();
  }

  // Permite pedir inputs antes de entrar en el bucle del menú.
  async promptInputs(params = []) {
    if (!Array.isArray(params) || params.length === 0) return {};
    try {
      if (this.stdin.isTTY) this.stdin.setRawMode(false);
    } catch (e) {}

    const answers = await this._askInputs(params);

    if (this.stdin.isTTY) this.stdin.resume();

    return answers;
  }

  // Dibuja el menú actual (tope de stack)
  _draw() {
    const top = this.stack[this.stack.length - 1];
    const lines = top.items.map((it, i) => {
      const label = this._getLabel(it);
      return i === this.selected ? c('cyan', `» ${label}`) : `  ${label}`;
    });
    console.clear();
    console.log(createAsciiBox(lines, { title: top.title, titleColor: 'yellow' }));
    console.log('Use ↑ ↓ arrows, Enter to select, Esc to go back/quit.');
  }

  // Bucle principal que espera teclas y actúa en consecuencia.
  async _loop() {
    while (true) {
      this._draw();
      const key = await this._readKey();
      const top = this.stack[this.stack.length - 1];
      if (!top) continue;

      if (key.name === 'up') {
        this.selected = (this.selected - 1 + top.items.length) % top.items.length;
        continue;
      }
      if (key.name === 'down') {
        this.selected = (this.selected + 1) % top.items.length;
        continue;
      }

      if (key.name === 'return') {
        const item = top.items[this.selected];
        if (!item) continue;
        await this._handleItem(item);
        continue;
      }

      if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
        if (this.stack.length > 1) {
          this.stack.pop();
          this.selected = 0;
          continue;
        } else {
          this._cleanupAndExit();
          break;
        }
      }
    }
  }

  _getLabel(item) {
    if (item instanceof ElioCliMenu) return item.title || 'Menu';
    if (item instanceof ElioCliAction) return item.label || 'Action';
    if (item instanceof ElioCliInput) return item.label || 'Input';
    return item?.label || 'Item';
  }

  async _handleItem(item) {
    if (item instanceof ElioCliMenu) {
      this.stack.push({ title: item.title || 'Menu', items: item.items || [] });
      this.selected = 0;
      return;
    }

    if (item instanceof ElioCliInput) {
      await this._invokeInput(item);
      return;
    }

    if (item instanceof ElioCliAction) {
      await this._invokeAction({ action: item.callback, pause: item.pause, pauseMessage: item.pauseMessage });
      return;
    }

    if (item.submenu) {
      this.stack.push({ title: item.label, items: item.submenu });
      this.selected = 0;
      return;
    }

    if (typeof item.action === 'function') {
      await this._invokeAction(item);
      return;
    }
  }

  // Lee una única tecla desde stdin en modo raw y la devuelve como objeto `key`.
  _readKey() {
    return new Promise((resolve) => {
      const onKey = (str, key) => {
        this.stdin.removeListener('keypress', onKey);
        resolve(key || { sequence: str });
      };
      this.stdin.on('keypress', onKey);
    });
  }

  // Invoca acciones (pueden ser async). Maneja el modo raw y listeners para permitir
  // que la acción use `prompt()` u otros reads normales.
  async _invokeAction(item) {
    // item: { label, action, params? }
    try {
      if (this.stdin.isTTY) this.stdin.setRawMode(false);
    } catch (e) {}

    let answers = undefined;
    if (Array.isArray(item.params) && item.params.length > 0) {
      answers = await this._askInputs(item.params);
    }

    try {
      // Si la acción acepta parámetros, le pasamos el objeto de respuestas.
      if (answers !== undefined) await item.action(answers);
      else await item.action();
    } catch (err) {
      console.error('Action error:', err);
    }

    if (item.pause !== false) {
      await this._pause(item.pauseMessage);
    }

    // restaurar listener y modo raw
    readline.emitKeypressEvents(this.stdin);
    if (this.stdin.isTTY) this.stdin.resume();
    if (this.stdin.isTTY) this.stdin.setRawMode(true);
  }

  async _invokeInput(inputItem) {
    try {
      if (this.stdin.isTTY) this.stdin.setRawMode(false);
    } catch (e) {}

    const params = inputItem.toParams();
    const answers = await this._askInputs(params);

    if (typeof inputItem.onSubmit === 'function') {
      try {
        await inputItem.onSubmit(answers);
      } catch (err) {
        console.error('Input error:', err);
      }
    }

    if (inputItem.pause !== false) {
      await this._pause(inputItem.pauseMessage);
    }

    readline.emitKeypressEvents(this.stdin);
    if (this.stdin.isTTY) this.stdin.resume();
    if (this.stdin.isTTY) this.stdin.setRawMode(true);
  }

  _pause(message = 'Press Enter to continue...') {
    const rl = readline.createInterface({ input: this.stdin, output: process.stdout });
    return new Promise((resolve) => rl.question(`\n${message}`, () => { rl.close(); resolve(); }));
  }

  // Pregunta secuencialmente los parámetros definidos en `params`.
  // Cada elemento de `params` puede ser: { name, question, hidden }
  _askInputs(params) {
    const rl = readline.createInterface({ input: this.stdin, output: process.stdout });

    // hack para ocultar output cuando hidden=true
    const outputs = [];
    const askOne = (p) => new Promise((resolve) => {
      if (p.hidden) {
        // mute output
        rl.question(p.question || (p.name + ': '), (answer) => {
          console.log('');
          resolve(answer);
        });
        const _write = rl._writeToOutput;
        rl._writeToOutput = function (stringToWrite) {
          if (stringToWrite && stringToWrite.includes('\n')) {
            _write.call(rl, stringToWrite);
          } else {
            _write.call(rl, '*');
          }
        };
      } else {
        rl.question(p.question || (p.name + ': '), (answer) => resolve(answer));
      }
    });

    return new Promise(async (resolve) => {
      const result = {};
      for (const p of params) {
        const val = await askOne(p);
        result[p.name] = val;
      }
      rl.close();
      resolve(result);
    });
  }

  _cleanupAndExit() {
    try { if (this.stdin.isTTY) this.stdin.setRawMode(false); } catch (e) {}
    console.log('\nBye!');
    process.exit(0);
  }
}

ElioCliMenu.Action = ElioCliAction;
ElioCliMenu.Input = ElioCliInput;
