import { emitKeypressEvents } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import wrapAnsi from 'wrap-ansi';
import { itemText } from './model.js';

// Treat all conversation/tool text as untrusted terminal content, including OSC.
export function safeText(value) {
  return stripVTControlCharacters(String(value ?? '')).replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').replace(/\t/g, '    ');
}
export function statusOsc(status, title) {
  const b64 = text => Buffer.from(safeText(text)).toString('base64');
  return `\x1b]7501;state=${status.state}${status.kind ? `:kind=${status.kind}` : ''}:app=t3-herdr:title=${b64(title)}:msg=${b64(status.msg)}\x1b\\`;
}
export function transcript(model) {
  return model.rows.map(id => {
    const item = model.items.get(id);
    return `[${safeText(item.type)} / ${safeText(item.status)}] ${safeText(item.title ?? '')}\n${safeText(itemText(item))}\n`;
  }).join('\n');
}

export class TerminalView {
  constructor(model, stop, output = process.stdout, input = process.stdin) {
    this.model = model;
    this.stop = stop;
    this.output = output;
    this.input = input;
    this.offset = 0;
    this.cache = new Map();
    this.lastStatus = '';
    this.dirty = true;
    this.tty = !!output.isTTY;
    this.key = (_str, key = {}) => {
      const page = Math.max(1, (output.rows ?? 24) - 5);
      if (key.name === 'q' || (key.ctrl && key.name === 'c')) return stop();
      if (key.name === 'up') this.offset++;
      if (key.name === 'down') this.offset = Math.max(0, this.offset - 1);
      if (key.name === 'pageup') this.offset += page;
      if (key.name === 'pagedown') this.offset = Math.max(0, this.offset - page);
      if (key.name === 'end' || key.name === 'g') this.offset = 0;
      if (key.name === 'home') this.offset = Number.MAX_SAFE_INTEGER;
      this.invalidate();
    };
    this.resize = () => this.invalidate();
    if (this.tty) output.write('\x1b[?1049h\x1b[?25l');
    if (input.isTTY) {
      this.wasRaw = !!input.isRaw;
      emitKeypressEvents(input);
      input.setRawMode(true);
      input.on('keypress', this.key);
      input.resume();
    }
    output.on('resize', this.resize);
    this.timer = setInterval(() => { if (this.dirty && !output.writableNeedDrain) this.render(); }, 100);
  }
  invalidate() { this.dirty = true; }
  render() {
    this.dirty = false;
    const { model, output } = this;
    const status = model.status();
    const title = model.thread?.title ?? 'T3 read-only viewer';
    const osc = statusOsc(status, title);
    if (osc !== this.lastStatus) { output.write(osc); this.lastStatus = osc; }
    if (!this.tty) {
      // Non-TTY output is a stream of complete, replaceable views, not text deltas.
      output.write(JSON.stringify({ environmentId: this.environmentId, threadId: model.thread?.id,
        sequence: model.sequence, connection: model.connection, status, title, transcript: transcript(model) }) + '\n');
      return;
    }
    const width = Math.max(1, (output.columns ?? 80) - 1);
    const height = Math.max(1, (output.rows ?? 24) - 4);
    const wrap = text => wrapAnsi(safeText(text), width, { hard: true, trim: false, wordWrap: false }).split('\n');
    const lines = [];
    const ids = new Set(model.rows);
    for (const id of this.cache.keys()) if (!ids.has(id)) this.cache.delete(id);
    for (const id of model.rows) {
      const item = model.items.get(id);
      let cached = this.cache.get(id);
      if (cached?.item !== item || cached.width !== width) {
        cached = { item, width, lines: wrap(`[${item.type} / ${item.status}] ${item.title ?? ''}\n${itemText(item)}\n`) };
        this.cache.set(id, cached);
      }
      for (const line of cached.lines) lines.push(line);
    }
    // Preserve the viewport while live content grows below a scrolled reader.
    if (this.offset > 0 && this.previousLength !== undefined) {
      this.offset = Math.max(0, this.offset + lines.length - this.previousLength);
    }
    this.previousLength = lines.length;
    this.offset = Math.min(this.offset, Math.max(0, lines.length - height));
    const end = lines.length - this.offset;
    const body = lines.slice(Math.max(0, end - height), end);
    while (body.length < height) body.push('');
    const header = wrap(`T3 · ${title}`)[0];
    const state = wrap(`${model.connection} | ${status.state} | ${status.msg}`)[0];
    const footer = wrap(`READ ONLY · ↑/↓ PgUp/PgDn Home/End · g: live · q: close viewer · ${this.offset ? 'scrolling' : 'following'}`)[0];
    output.write('\x1b[H' + [header, state, '', ...body, footer].map(line => `${line}\x1b[K`).join('\r\n') + '\x1b[J');
  }
  close(error) {
    clearInterval(this.timer);
    this.output.off('resize', this.resize);
    if (this.input.isTTY) {
      this.input.off('keypress', this.key);
      this.input.setRawMode(this.wasRaw);
      this.input.pause();
    }
    if (this.tty) this.output.write('\x1b[?25h\x1b[?1049l');
    this.output.write(statusOsc({ state: error ? 'error' : 'clear', msg: error ? 'Viewer stopped with an error' : '' }, 'T3 viewer'));
  }
}
