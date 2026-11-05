import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { WebSocketServer } from 'ws';
import { subscribe, FatalError } from '../src/transport.js';
import { ThreadModel } from '../src/model.js';
import { transcript } from '../src/terminal.js';

async function harness(t, status = 200) {
  const dir = await mkdtemp(`${tmpdir()}/t3-herdr-test-`);
  const tokenFile = `${dir}/token`;
  await writeFile(tokenFile, 'read-only-test-token', { mode: 0o600 });
  const server = createServer((req, res) => {
    assert.equal(req.url, '/api/auth/websocket-ticket/rpc');
    assert.equal(req.headers.authorization, ['Bearer', 'read-only-test-token'].join(' '));
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ticket: 'one-use-test-ticket' }));
  });
  const wss = new WebSocketServer({ server });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    for (const socket of wss.clients) socket.terminate();
    await new Promise(resolve => wss.close(resolve));
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  return { config: { origin: `http://127.0.0.1:${server.address().port}`, tokenFile }, wss };
}

test('live replacement survives disconnect and empty replay without duplicate messages', { timeout: 10000 }, async t => {
  const { config, wss } = await harness(t);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const model = new ThreadModel();
  const requests = [];
  let disconnects = 0;
  let sockets = 0;
  wss.on('connection', socket => {
    const n = ++sockets;
    let acknowledgements = 0;
    const chunk = value => socket.send(JSON.stringify({ _tag: 'Chunk', requestId: '1', values: [value] }));
    socket.on('message', raw => {
      const message = JSON.parse(String(raw));
      if (message._tag === 'Request') {
        requests.push(message);
        if (n === 1) chunk({ kind: 'snapshot', snapshotSequence: 10, projection: {
          thread: { id: 't', title: 'Streaming', deletedAt: null }, runs: [],
          visibleTurnItems: [{ item: { id: 'm', threadId: 't', type: 'assistant_message', text: 'first partial' } }],
        } });
        else chunk({ kind: 'synchronized' });
      } else if (message._tag === 'Ack') {
        acknowledgements++;
        if (n === 1 && acknowledgements === 1) chunk({ kind: 'event', sequence: 20,
          event: { type: 'turn-item.updated', payload: { id: 'm', threadId: 't', type: 'assistant_message', text: 'final streamed replacement' } } });
        else if (n === 1) socket.close();
        else chunk({ kind: 'event', sequence: 30, event: { type: 'run.updated', payload: { id: 'run', ordinal: 1, status: 'completed' } } });
      }
    });
  });
  await subscribe(config, {
    tag: 'orchestration.subscribeThread', input: () => ({ threadId: 't', requestCompletionMarker: true, ...(model.sequence === undefined ? {} : { afterSequence: model.sequence }) }),
    signal: controller.signal,
    onConnection: () => { disconnects++; model.connection = 'disconnected'; },
    onItem: item => {
      model.apply(item);
      if (item.kind === 'synchronized') assert.equal(model.connection, 'live');
      if (model.sequence === 30) controller.abort();
    },
  });
  assert.equal(disconnects, 1);
  assert.equal(requests[1].payload.afterSequence, 20);
  assert.equal(model.status().state, 'done');
  assert.doesNotMatch(transcript(model), /first partial/);
  assert.equal(transcript(model).match(/final streamed replacement/g).length, 1);
});

test('revoked credentials fail explicitly instead of retrying or falling back to broader credentials', async t => {
  const { config } = await harness(t, 403);
  await assert.rejects(subscribe(config, { tag: 'orchestration.subscribeThread', input: () => ({ threadId: 't' }), onItem() {}, signal: new AbortController().signal }),
    error => error instanceof FatalError && /403/.test(error.message));
});
