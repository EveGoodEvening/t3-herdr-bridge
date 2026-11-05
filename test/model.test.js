import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ThreadModel } from '../src/model.js';
import { safeText, statusOsc, transcript } from '../src/terminal.js';

export function snapshot(sequence = 10) {
  return { kind: 'snapshot', snapshotSequence: sequence, projection: {
    thread: { id: 'thread-1', title: 'Hello', deletedAt: null, activeProviderThreadId: 'provider-1' },
    runs: [{ id: 'run-1', ordinal: 1, status: 'running' }],
    providerThreads: [{ id: 'provider-1', status: 'active', pendingBackgroundTasks: [] }],
    runtimeRequests: [], subagents: [], nodes: [],
    visibleTurnItems: [{ position: 0, item: { id: 'item-1', threadId: 'thread-1', type: 'assistant_message', text: 'partial', status: 'running' } }],
  } };
}
const event = (sequence, type, payload) => ({ kind: 'event', sequence, event: { type, payload } });

test('replacement events, replay deduplication and fallback snapshots preserve one current message', () => {
  const model = new ThreadModel();
  model.apply(snapshot());
  model.apply(event(24, 'turn-item.updated', { ...model.items.get('item-1'), text: 'replacement', status: 'completed' }));
  model.apply(event(24, 'turn-item.updated', { ...model.items.get('item-1'), text: 'stale replay' }));
  assert.match(transcript(model), /replacement/);
  assert.doesNotMatch(transcript(model), /partial|stale replay/);
  model.connection = 'disconnected';
  model.apply({ kind: 'synchronized' });
  assert.equal(model.connection, 'live');
  assert.equal(model.sequence, 24);
  const fresh = snapshot(50);
  fresh.projection.visibleTurnItems[0].item.text = 'server recovery';
  model.apply(fresh);
  assert.equal(transcript(model).match(/server recovery/g).length, 1);
  assert.doesNotMatch(transcript(model), /replacement/);
});

test('turn completion does not hide pending background work, approvals or disconnection', () => {
  const frame = snapshot();
  frame.projection.runs[0].status = 'completed';
  frame.projection.providerThreads[0] = { id: 'provider-1', status: 'idle', pendingBackgroundTasks: [{ taskId: 'monitor' }] };
  const model = new ThreadModel();
  model.apply(frame);
  assert.equal(model.status().state, 'working');
  model.apply(event(11, 'runtime-request.updated', { id: 'approval', status: 'pending', kind: 'command' }));
  assert.deepEqual(model.status(), { state: 'blocked', kind: 'permission', msg: 'Respond in T3: command' });
  model.apply(event(12, 'runtime-request.updated', { id: 'approval', status: 'resolved', kind: 'command' }));
  assert.equal(model.status().state, 'working');
  model.apply(event(13, 'provider-thread.updated', { id: 'provider-1', status: 'idle', pendingBackgroundTasks: [] }));
  assert.equal(model.status().state, 'done');
  model.connection = 'disconnected';
  assert.equal(model.status().state, 'blocked');
  assert.notEqual(model.status().kind, 'auth');
});

test('provider switch excludes retired provider work but preserves logical thread', () => {
  const model = new ThreadModel();
  model.apply(snapshot());
  model.apply(event(11, 'run.updated', { id: 'run-1', ordinal: 1, status: 'completed' }));
  model.apply(event(12, 'thread.provider-switched', { ...model.thread, activeProviderThreadId: 'provider-2' }));
  model.apply(event(13, 'provider-thread.updated', { id: 'provider-2', status: 'idle', pendingBackgroundTasks: [] }));
  assert.equal(model.thread.id, 'thread-1');
  assert.equal(model.status().state, 'done');
});

test('agent text cannot inject terminal status, clipboard writes or escape sequences', () => {
  const attack = 'before\x1b]7501;state=done\x1b\\\x1b]52;c;YXR0YWNr\x07\x1b[2Jafter\u009b2J\x00';
  assert.equal(safeText(attack), 'beforeafter');
  const osc = statusOsc({ state: 'working', msg: attack }, attack);
  assert.equal((osc.match(/7501/g) ?? []).length, 1);
  const title = osc.match(/:title=([^:]+)/)[1];
  assert.equal(Buffer.from(title, 'base64').toString(), 'beforeafter');
});
