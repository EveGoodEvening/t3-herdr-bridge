import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { ThreadModel } from '../src/model.js';
import { TerminalView, safeText, statusOsc } from '../src/terminal.js';
import { stripVTControlCharacters as strip } from 'node:util';
import stringWidth from 'string-width';
import { transcript } from '../src/terminal.js';

function fixture(items, columns = 80, rows = 24, tty = true) {
  const model = new ThreadModel();
  const snapshot = items => model.apply({ kind: 'snapshot', snapshotSequence: (model.sequence ?? 0) + 1,
    projection: { thread: { id: 't', title: 'Fixture' }, runs: [], visibleTurnItems: items.map(item => ({ item })) } });
  snapshot(items);
  const output = new PassThrough();
  Object.assign(output, { isTTY: tty, columns, rows });
  let paint = '';
  output.on('data', chunk => { paint += chunk; });
  const view = new TerminalView(model, () => {}, output, new PassThrough());
  const render = () => { paint = ''; view.render(); return paint; };
  const update = (type, payload) => model.apply({ kind: 'event', sequence: model.sequence + 1, event: { type, payload } });
  return { model, output, view, render, update, snapshot };
}
const message = (id, text, type = 'assistant_message') => ({ id, messageId: `msg-${id}`, threadId: 't', type, status: 'completed', text });
const screen = paint => strip(paint).split('\r\n');

test('reading history stays anchored while streamed content is appended below it', () => {
  const model = new ThreadModel();
  model.apply({ kind: 'snapshot', snapshotSequence: 1, projection: {
    thread: { id: 't', title: 'Scroll', deletedAt: null }, runs: [],
    visibleTurnItems: [{ item: { id: 'a', threadId: 't', type: 'assistant_message', status: 'completed', text: Array.from({ length: 30 }, (_, i) => `history-line-${i}`).join('\n') } }],
  } });
  const output = new PassThrough();
  output.isTTY = true;
  output.columns = 80;
  output.rows = 12;
  let paint = '';
  output.on('data', chunk => { paint += chunk.toString(); });
  const view = new TerminalView(model, () => {}, output, new PassThrough());
  try {
    view.render();
    view.key('', { name: 'home' });
    paint = '';
    view.render();
    assert.match(paint, /history-line-0/);
    model.apply({ kind: 'event', sequence: 2, event: { type: 'turn-item.updated', payload: {
      id: 'b', threadId: 't', type: 'assistant_message', status: 'running', text: 'new content\nmore streaming content',
    } } });
    paint = '';
    view.render();
    assert.match(paint, /history-line-0/);
    assert.doesNotMatch(paint, /new content/);
    view.key('', { name: 'end' });
    paint = '';
    view.render();
    assert.match(paint, /more streaming content/);
  } finally { view.close(); }
});

test('persistent grapheme anchor survives repeated reflow and unrelated replacements', () => {
  const long = 'abcdefghijABCDEFGHIJ0123456789klmnopqrstKLMNOPQRSTuvwxyz';
  const f = fixture([message('a', long, 'command_execution'), message('b', 'below\n'.repeat(20))], 11, 1);
  try {
    f.render();
    f.view.key('', { name: 'home' }); f.render();
    // Header spans four rows at effective width 10; select offset 20 in body.
    for (let i = 0; i < 6; i++) { f.view.key('', { name: 'down' }); f.render(); }
    assert.equal(screen(f.render())[0], '0123456789');
    for (let i = 0; i < 4; i++) {
      f.output.columns = 16;
      assert.ok(screen(f.render())[0].includes('0123456789'));
      f.update('message.updated', { id: 'msg-b', text: `**below ${i}**\n\`\`\`\n growing`, streaming: true });
      assert.ok(screen(f.render())[0].includes('0123456789'));
      f.output.columns = 11;
      assert.equal(screen(f.render())[0], '0123456789');
    }
    f.output.rows = 3;
    assert.equal(screen(f.render())[1], '0123456789');
    for (const name of ['end', 'g']) {
      f.view.key('', { name }); assert.match(strip(f.render()), /growing/);
      f.view.key('', { name: 'home' }); f.render();
    }
  } finally { f.view.close(); }
});

test('every character of an impossible-width escape remains scrollable across paints', () => {
  const f = fixture([message('a', '中\nend', 'literal')], 2, 1);
  try {
    f.view.key('', { name: 'home' });
    let first = screen(f.render())[0];
    for (let i = 0; i < 60 && first !== '\\'; i++) {
      f.view.key('', { name: 'down' }); first = screen(f.render())[0];
    }
    assert.equal(first, '\\');
    for (const char of 'u{4e2d}') {
      f.view.key('', { name: 'down' });
      assert.equal(screen(f.render())[0], char);
      assert.equal(screen(f.render())[0], char);
    }
  } finally { f.view.close(); }
});

test('selected line survives in-item insertion and removed history clamps to surviving content', () => {
  const f = fixture([message('a', 'before\nselected-history\nafter', 'future_literal'), message('b', 'tail\n'.repeat(15))], 80, 1);
  try {
    f.view.key('', { name: 'home' }); f.render();
    f.view.key('', { name: 'down' }); f.render();
    f.view.key('', { name: 'down' });
    assert.equal(screen(f.render())[0], 'selected-history');
    f.update('message.updated', { id: 'msg-a', text: 'inserted\nbefore\nselected-history\nafter', streaming: true });
    assert.equal(screen(f.render())[0], 'selected-history');
    f.snapshot([message('b', 'survivor\n'.repeat(15))]);
    const replaced = strip(f.render());
    assert.match(replaced, /survivor/);
    assert.doesNotMatch(replaced, /selected-history|before/);
  } finally { f.view.close(); }
});

test('streaming replacements are item-local and fresh snapshots discard stale rendering', () => {
  const f = fixture([message('a', '**unfinished'), message('b', '# Independent')]);
  try {
    assert.match(strip(f.render()), /\*\*unfinished/);
    f.update('message.updated', { id: 'msg-a', text: '**finished**\n\n[link](https://example.test)\n\n```js\n  partial\n\n', streaming: true });
    const partial = strip(f.render());
    assert.match(partial, /finished/); assert.doesNotMatch(partial, /unfinished|\*\*finished\*\*/);
    assert.match(partial, /\|   partial/); assert.match(partial, /# Independent/);
    f.update('message.updated', { id: 'msg-a', text: '**done**\n\n```js\n  final\n\n```\n\nnormal', streaming: false });
    const complete = strip(f.render());
    assert.match(complete, /\|   final/); assert.match(complete, /normal/); assert.doesNotMatch(complete, /partial/);
    f.snapshot([message('c', 'replacement')]);
    const fresh = strip(f.render());
    assert.match(fresh, /replacement/); assert.doesNotMatch(fresh, /Independent|final|normal/);
    assert.equal(f.view.cache.size, 1);
  } finally { f.view.close(); }
});

test('tiny frames bound every row and recover content after widening', () => {
  const f = fixture([message('a', '```\n    中👩‍💻\n\nend\n```')]);
  try {
    for (const columns of [1, 2, 3, 20, 40, 80]) for (const rows of [1, 2, 3, 4]) {
      Object.assign(f.output, { columns, rows });
      f.view.key('', { name: 'home' });
      const lines = screen(f.render());
      assert.equal(lines.length, rows);
      assert.ok(lines.every(line => stringWidth(line) <= Math.max(1, columns - 1)));
    }
    Object.assign(f.output, { columns: 80, rows: 24 });
    f.view.key('', { name: 'end' });
    assert.match(strip(f.render()), /    中👩‍💻/);
  } finally { f.view.close(); }
});

test('UTF-8 frames bound surrogate-heavy body and metadata while plain/status stay unchanged', () => {
  const text = '\ud800'.repeat(40) + 'A😀e\u0301B' + '\udc00'.repeat(40);
  const title = 'Title\ud800😀\udc00';
  const f = fixture([{ ...message('a', text, 'literal'), title }]);
  try {
    f.model.thread.title = title;
    f.model.connection = 'offline\udc00';
    f.model.detail = 'Detail\ud800😀';
    for (const columns of [1, 2, 6, 13, 80]) for (const rows of [1, 2, 3, 4, 5, 12]) {
      Object.assign(f.output, { columns, rows });
      const lines = screen(f.render()); // PassThrough captures serialized UTF-8, not original JS strings.
      assert.equal(lines.length, rows);
      assert.ok(lines.every(line => stringWidth(line) <= Math.max(1, columns - 1)));
      assert.doesNotMatch(lines.join(''), /\ufffd/);
    }
    Object.assign(f.output, { columns: 200, rows: 24 });
    const lines = screen(f.render());
    assert.equal(lines[0], 'T3 · Title\\u{d800}😀\\u{dc00}');
    assert.equal(lines[1], 'offline\\u{dc00} | blocked | offline\\u{dc00}: Detail\\u{d800}😀');
    assert.match(lines.at(-1), /^READ ONLY/);
    assert.match(lines.join('\n'), /A😀éB/);
    assert.equal(safeText(text), text);
    assert.ok(transcript(f.model).includes(text));
    const osc = statusOsc(f.model.status(), title);
    assert.equal(Buffer.from(/title=([^:]+)/.exec(osc)[1], 'base64').toString(),
      Buffer.from(title).toString());
    f.view.tty = false;
    assert.equal(JSON.parse(strip(f.render()).trim()).title, title);
    assert.ok(JSON.parse(strip(f.render()).trim()).transcript.includes(text));
  } finally { f.view.close(); }
});

test('formatted token fields cannot inject controls or impersonate status', () => {
  const raw = '\x1b]7501;state=error\x07\x1b]52;c;clipboard\x07\x1b[2J\u009b31m';
  const entity = '&#27;]52;c;entity&#7;&#x1b;[2J&#x9b;';
  const source = `# ${raw}${entity}\n\n**${entity}** [${entity}](https://a/${entity} \"${entity}\")\n\n![${entity}](https://a/${entity})\n\n<b>${raw}${entity}</b>\n\n\`\`\`${raw}${entity}\n${raw}${entity}\n\`\`\``;
  const f = fixture([message('a', source), { ...message('b', raw, 'dynamic_tool'), title: raw }], 500, 40);
  try {
    const paint = f.render();
    const oscs = paint.match(/\x1b\]7501;[^\x1b]*\x1b\\/g);
    assert.equal(oscs.length, 1);
    assert.match(oscs[0], /state=idle:app=t3-herdr:title=/);
    const remainder = paint.replaceAll(oscs[0], '').replace(/\x1b\[(?:0|1|2|3|4|33|1;36)m/g, '')
      .replace(/\x1b\[(?:H|K|J)/g, '');
    assert.doesNotMatch(remainder, /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/);
    assert.doesNotMatch(paint, /\x1b\](?:52|8);/);
    assert.equal(Buffer.from(/title=([^:]+)/.exec(oscs[0])[1], 'base64').toString(), 'Fixture');
  } finally { f.view.close(); }
});

test('plain transcript and non-TTY replacement views retain raw Markdown without styling', () => {
  const f = fixture([message('a', '# raw **markup**\n```js\n  x\n```')], 80, 24, false);
  try {
    assert.match(transcript(f.model), /# raw \*\*markup\*\*/);
    const first = JSON.parse(strip(f.render()).trim());
    assert.equal(first.transcript, transcript(f.model));
    f.update('message.updated', { id: 'msg-a', text: '**replacement**', streaming: false });
    const next = JSON.parse(strip(f.render()).trim());
    assert.equal(next.transcript, transcript(f.model));
    assert.match(next.transcript, /\*\*replacement\*\*/);
    assert.doesNotMatch(next.transcript, /raw|\x1b/);
  } finally { f.view.close(); }
});
