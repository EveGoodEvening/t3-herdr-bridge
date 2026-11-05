import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const exec = promisify(execFile);
export class FatalError extends Error {}

export async function executable(name) {
  const candidates = name.includes('/') ? [resolve(name)] : (process.env.PATH ?? '').split(delimiter).map(dir => resolve(dir, name));
  for (const path of candidates) {
    try { await access(path, constants.X_OK); return path; } catch {}
  }
  throw new FatalError(`Executable not found: ${name}`);
}

export async function connectionOptions(options) {
  const baseDir = resolve(options['base-dir'] ?? process.env.T3CODE_HOME ?? `${homedir()}/.t3`);
  const origin = options.url ?? JSON.parse(await readFile(`${baseDir}/userdata/server-runtime.json`, 'utf8')).origin;
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new FatalError('--url must be an HTTP(S) origin without credentials, query or path');
  }
  if (url.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new FatalError('Remote credentials require HTTPS; use an SSH tunnel for plain HTTP');
  }
  if (options.url && !options['token-file']) throw new FatalError('--url requires --token-file');
  return { origin: url.origin, baseDir, tokenFile: options['token-file'] && resolve(options['token-file']),
    t3: options['token-file'] ? undefined : await executable(options['t3-bin'] ?? 't3') };
}

export async function credentials(config) {
  if (config.tokenFile) return { token: (await readFile(config.tokenFile, 'utf8')).trim(), close: async () => {} };
  const { stdout } = await exec(config.t3, ['auth', 'session', 'issue', '--base-dir', config.baseDir,
    '--scope', 'orchestration:read', '--ttl', '24h', '--label', 't3-herdr read-only viewer', '--json']);
  const issued = JSON.parse(stdout);
  if (!issued.token || !issued.sessionId) throw new FatalError('Unexpected t3 auth output; update the bridge/T3 together');
  return { token: issued.token, close: async () => {
    await exec(config.t3, ['auth', 'session', 'revoke', '--base-dir', config.baseDir, issued.sessionId]);
  } };
}

async function jsonRequest(config, path, token, signal, method = 'GET') {
  const response = await fetch(new URL(path, config.origin), {
    method, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'x-t3-orchestration-protocol': '2' },
  });
  if ([401, 403, 404, 426].includes(response.status)) throw new FatalError(`T3 ${path}: HTTP ${response.status}`);
  if (!response.ok) throw new Error(`T3 ${path}: HTTP ${response.status}`);
  return response.json();
}

export async function discover(config, signal) {
  const info = await jsonRequest(config, '/.well-known/t3/environment', null, signal);
  if (info.orchestrationProtocolVersion !== 2 || typeof info.environmentId !== 'string') {
    throw new FatalError('This bridge requires T3 orchestration protocol 2');
  }
  return info;
}

// Only these read RPCs may ever leave this process. No dispatch or provider calls.
const allowed = new Set(['orchestration.subscribeThread', 'orchestration.subscribeShell']);
export async function subscribe(config, { tag, input, onItem, onConnection, signal }) {
  if (!allowed.has(tag)) throw new FatalError(`Read-only RPC not allowed: ${tag}`);
  let attempt = 0;
  while (!signal.aborted) {
    let auth;
    try {
      auth = await credentials(config);
      await socketSession(config, auth.token, tag, input(), onItem, () => { attempt = 0; }, signal);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof FatalError) throw error;
      onConnection?.('disconnected', error.message);
    } finally {
      if (auth) await auth.close();
    }
    if (signal.aborted) return;
    const ms = Math.min(30000, 500 * 2 ** Math.min(attempt++, 6));
    await delay(ms, undefined, { signal }).catch(() => {});
  }
}

async function socketSession(config, token, tag, payload, onItem, onLive, signal) {
  const ticket = await jsonRequest(config, '/api/auth/websocket-ticket/rpc', token, signal, 'POST');
  const url = new URL('/ws', config.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('wsTicket', ticket.ticket);
  url.searchParams.set('orchestrationProtocol', '2');
  // Do not opt into compact IDs/bodies/frame splitting; decode full protocol-2 records.
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let settled = false;
    let lastReceived = Date.now();
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearInterval(heartbeat);
      clearTimeout(openTimeout);
      signal.removeEventListener('abort', abort);
      socket.close();
      error ? reject(error) : resolve();
    };
    const abort = () => finish();
    const openTimeout = setTimeout(() => finish(new Error('T3 WebSocket open timed out')), 15000);
    const heartbeat = setInterval(() => {
      if (Date.now() - lastReceived > 45000) return finish(new Error('T3 WebSocket heartbeat timed out'));
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ _tag: 'Ping' }));
    }, 10000);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) return finish();
    socket.addEventListener('open', () => {
      clearTimeout(openTimeout);
      socket.send(JSON.stringify({ _tag: 'Request', id: '1', tag, payload, headers: [] }));
    });
    socket.addEventListener('message', ({ data }) => {
      if (settled) return;
      lastReceived = Date.now();
      try {
        const decoded = JSON.parse(String(data));
        for (const frame of Array.isArray(decoded) ? decoded : [decoded]) {
          if (frame._tag === 'Ping') socket.send(JSON.stringify({ _tag: 'Pong' }));
          else if (frame._tag === 'Chunk' && frame.requestId === '1') {
            for (const item of frame.values) onItem(item);
            if (settled || signal.aborted) return;
            socket.send(JSON.stringify({ _tag: 'Ack', requestId: '1' }));
            onLive();
          } else if (frame._tag === 'Exit' && frame.requestId === '1') {
            if (frame.exit?._tag === 'Failure') throw new FatalError(`T3 subscription rejected: ${JSON.stringify(frame.exit.cause)}`);
            throw new Error('T3 subscription ended');
          } else if (frame._tag === 'Defect') throw new FatalError('T3 RPC defect; incompatible protocol or server error');
        }
      } catch (error) { finish(error); }
    });
    // Never print ErrorEvent.message: runtimes can include the secret ticket URL.
    socket.addEventListener('error', () => finish(new Error('T3 WebSocket connection failed')));
    socket.addEventListener('close', () => finish(signal.aborted ? undefined : new Error('T3 WebSocket closed')));
  });
}
