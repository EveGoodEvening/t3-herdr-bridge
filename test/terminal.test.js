import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { ThreadModel } from '../src/model.js';
import { TerminalView } from '../src/terminal.js';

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
