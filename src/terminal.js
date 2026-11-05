import { emitKeypressEvents } from 'node:readline';
import { itemText } from './model.js';
import { safeText, presentItem, layoutItem, chrome, lineText } from './render.js';

export { safeText } from './render.js';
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
    this.anchor = null;
    this.scroll = 0;
    this.cache = new Map();
    this.lastStatus = '';
    this.dirty = true;
    this.tty = !!output.isTTY;
    this.key = (_str, key = {}) => {
      const page = Math.max(1, (output.rows ?? 24) - 5);
      if (key.name === 'q' || (key.ctrl && key.name === 'c')) return stop();
      if (key.name === 'up') this.scroll--;
      if (key.name === 'down') this.scroll++;
      if (key.name === 'pageup') this.scroll -= page;
      if (key.name === 'pagedown') this.scroll += page;
      if (key.name === 'end' || key.name === 'g') { this.anchor = null; this.scroll = 0; }
      if (key.name === 'home') this.scroll = -Infinity;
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
    const rows = Math.max(0, output.rows ?? 24);
    const overhead = rows >= 5 ? 4 : rows >= 3 ? 2 : rows === 2 ? 1 : 0;
    const height = Math.max(0, rows - overhead);
    const lines = [];
    const ids = new Set(model.rows);
    for (const id of this.cache.keys()) if (!ids.has(id)) this.cache.delete(id);
    for (const id of model.rows) {
      const item = model.items.get(id);
      let cached = this.cache.get(id);
      if (cached?.item !== item) {
        const logical = presentItem(item);
        if (this.anchor?.id === id && cached) {
          const oldText = lineText(cached.logical[this.anchor.logical]);
          let nearest = -1;
          for (let i = 0; i < logical.length; i++) {
            if (lineText(logical[i]) === oldText &&
                (nearest < 0 || Math.abs(i - this.anchor.logical) < Math.abs(nearest - this.anchor.logical))) nearest = i;
          }
          this.anchor.logical = nearest < 0 ? Math.min(this.anchor.logical, logical.length - 1) : nearest;
          // Rebase only selected-content rewrites, never unrelated updates/reflow.
          if (nearest < 0) {
            const count = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' })
              .segment(lineText(logical[this.anchor.logical]))).length;
            this.anchor.offset = Math.min(this.anchor.offset, Math.max(0, count - 1));
          }
        }
        cached = { item, logical };
        this.cache.set(id, cached);
      }
      if (cached.width !== width) {
        cached.width = width;
        cached.lines = layoutItem(cached.logical, width);
      }
      for (const line of cached.lines) lines.push({ ...line, id });
    }
    const lastTop = Math.max(0, lines.length - height);
    let top = lastTop;
    if (this.anchor) {
      const { id, logical, offset, sub = 0 } = this.anchor;
      const candidates = [];
      for (let i = 0; i < lines.length; i++) if (lines[i].id === id && lines[i].logical === logical) candidates.push(i);
      top = candidates.find(i => lines[i].start <= offset && lines[i].end > offset &&
        (lines[i].start !== offset || lines[i].subStart <= sub) &&
        (lines[i].end - 1 !== offset || lines[i].subEnd > sub)) ??
        candidates.at(-1) ?? Math.min(this.top ?? 0, lastTop);
      if (!ids.has(id) && lines[top]) this.anchor = { id: lines[top].id, logical: lines[top].logical, offset: lines[top].start, sub: lines[top].subStart };
    }
    top = Math.max(0, Math.min(lastTop, top));
    if (this.scroll) {
      top = Math.max(0, Math.min(lastTop, top + this.scroll));
      this.anchor = top === lastTop ? null : lines[top] ?
        { id: lines[top].id, logical: lines[top].logical, offset: lines[top].start, sub: lines[top].subStart } : null;
      this.scroll = 0;
    }
    this.top = top;
    this.offset = lastTop - top;
    const body = lines.slice(top, top + height).map(line => line.text);
    while (body.length < height) body.push('\x1b[0m');
    const header = chrome(`T3 · ${title}`, width);
    const state = chrome(`${model.connection} | ${status.state} | ${status.msg}`, width);
    const footer = chrome(`READ ONLY · ↑/↓ PgUp/PgDn Home/End · g: live · q: close viewer · ${this.anchor ? 'scrolling' : 'following'}`, width);
    const frame = rows >= 5 ? [header, state, '\x1b[0m', ...body, footer] :
      rows >= 3 ? [header, ...body, footer] : rows === 2 ? [...body, footer] : body;
    // A physical one-column PTY has no spare last column. Disable autowrap
    // during the frame so its last cell cannot scroll the whole screen away.
    const singleColumn = output.columns === 1;
    output.write((singleColumn ? '\x1b[?7l' : '') + '\x1b[0m\x1b[H' +
      frame.map(line => `\x1b[0m\x1b[K${line}\x1b[0m`).join('\r\n') + (singleColumn ? '\x1b[?7h' : ''));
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
