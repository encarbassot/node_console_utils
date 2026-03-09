import readline from 'readline';
import process from 'process';
import { createAsciiBox, c } from './beautyConsole.js';

/**
 * Standalone single-option selector.
 *
 * Usage:
 *   const select = new ElioCliSelect(options, { title, defaultValue });
 *   const chosen = await select.prompt(); // returns { label, value } or null if cancelled
 *
 * options: Array of { label: string, value: any }
 */
export default class ElioCliSelect {
  constructor(options = [], { title = 'Selecciona una opción', defaultValue = null } = {}) {
    this.options = options;
    this.title = title;
    this.selected = Math.max(0, options.findIndex((o) => o.value === defaultValue));
    this.stdin = process.stdin;
  }

  _draw() {
    const lines = this.options.map((opt, i) =>
      i === this.selected
        ? c('cyan', `» ${opt.label}`)
        : `  ${opt.label}`
    );
    console.clear();
    console.log(createAsciiBox(lines, { title: this.title, titleColor: 'yellow' }));
    console.log('Use ↑ ↓ arrows, Enter to confirm, Esc to cancel.');
  }

  _readKey() {
    return new Promise((resolve) => {
      const onKey = (str, key) => {
        this.stdin.removeListener('keypress', onKey);
        resolve(key || { sequence: str });
      };
      this.stdin.on('keypress', onKey);
    });
  }

  async prompt() {
    readline.emitKeypressEvents(this.stdin);
    if (this.stdin.isTTY) {
      this.stdin.resume();
      this.stdin.setRawMode(true);
    }

    let result = null;

    while (true) {
      this._draw();
      const key = await this._readKey();

      if (key.name === 'up') {
        this.selected = (this.selected - 1 + this.options.length) % this.options.length;
      } else if (key.name === 'down') {
        this.selected = (this.selected + 1) % this.options.length;
      } else if (key.name === 'return') {
        result = this.options[this.selected];
        break;
      } else if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
        result = null;
        break;
      }
    }

    if (this.stdin.isTTY) this.stdin.setRawMode(false);
    console.clear();
    return result;
  }
}
