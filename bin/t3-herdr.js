#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { connectionOptions, discover, subscribe } from '../src/transport.js';
import { ThreadModel } from '../src/model.js';
import { TerminalView, safeText, transcript } from '../src/terminal.js';
import { openInHerdr } from '../src/herdr.js';

const help = `t3-herdr — one T3 agent, two views (read only)

  t3-herdr list [--json]                   List active T3 threads
  t3-herdr view THREAD [--once]            View live transcript; --once prints snapshot
  t3-herdr open THREAD [--space ID] [--tab ID]
                                          Create/reuse a herdr GUI viewer terminal

Connection: local T3 by default (t3 CLI must be on PATH).
  --base-dir DIR                          T3 data directory (default T3CODE_HOME or ~/.t3)
  --t3-bin PATH                           Explicit T3 executable (propagated to Core)
  --url https://HOST --token-file FILE     Remote read-scoped bearer token (raw text)
  --environment ID                        Refuse to connect to a different environment

Viewer keys: Up/Down, PgUp/PgDn, Home/End, g (follow), q (close viewer only).
Prompts, interruptions and approvals stay in T3. Never resumes a native agent.
`;

async function main() {
  const { values: options, positionals } = parseArgs({ allowPositionals: true, options: {
    help: { type: 'boolean', short: 'h' }, json: { type: 'boolean' }, once: { type: 'boolean' },
    url: { type: 'string' }, 'token-file': { type: 'string' }, 'base-dir': { type: 'string' },
    't3-bin': { type: 'string' },
    space: { type: 'string' }, tab: { type: 'string' }, environment: { type: 'string' },
  } });
  if (options.help || !positionals.length) { console.log(help); return; }
  const [command, threadId] = positionals;
  if (!['list', 'view', 'open'].includes(command) || positionals.length !== (command === 'list' ? 1 : 2)) throw new Error('Use list, view THREAD or open THREAD; see --help');
  if (options.once && command !== 'view') throw new Error('--once is only valid for view');
  if (options.json && command !== 'list') throw new Error('--json is only valid for list');
  if ((options.space || options.tab) && command !== 'open') throw new Error('--space/--tab are only valid for open');
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);
  let viewer;
  let failure;
  try {
    const config = await connectionOptions(options);
    const info = await discover(config, controller.signal);
    if (options.environment && options.environment !== info.environmentId) throw new Error('T3 environment identity mismatch');
    if (command === 'open') {
      const result = await openInHerdr(config, info.environmentId, threadId, options);
      console.log(JSON.stringify({ environmentId: info.environmentId, threadId, ...result }, null, 2));
      return;
    }
    if (command === 'list') {
      await subscribe(config, { tag: 'orchestration.subscribeShell', input: () => ({}), signal: controller.signal,
        onItem: item => {
          if (item.kind !== 'snapshot') return;
          const rows = item.snapshot.threads.filter(t => !t.deletedAt).map(t => ({ id: t.id, title: t.title, status: t.status, projectId: t.projectId }));
          if (options.json) console.log(JSON.stringify({ environmentId: info.environmentId, threads: rows }, null, 2));
          else for (const row of rows) console.log(`${safeText(row.id)}  [${safeText(row.status)}] ${safeText(row.title)}`);
          stop();
        }, onConnection: (_state, detail) => console.error(safeText(detail)),
      });
      return;
    }
    const model = new ThreadModel();
    if (!options.once) {
      viewer = new TerminalView(model, stop);
      viewer.environmentId = info.environmentId;
      viewer.render();
    }
    await subscribe(config, { tag: 'orchestration.subscribeThread', signal: controller.signal,
      input: () => ({ threadId, requestCompletionMarker: true, ...(model.sequence === undefined ? {} : { afterSequence: model.sequence }) }),
      onItem: item => {
        model.apply(item);
        if (options.once && item.kind === 'snapshot') {
          console.log(`T3 ${safeText(model.thread.title)}\nEnvironment: ${info.environmentId}\nThread: ${safeText(threadId)}\nStatus: ${model.status().state}\n\n${transcript(model)}`);
          stop();
        } else viewer?.invalidate();
      },
      onConnection: (state, detail) => {
        model.connection = state;
        model.detail = detail;
        viewer?.invalidate();
        if (options.once) console.error(safeText(detail));
      },
    });
  } catch (error) {
    if (!controller.signal.aborted) { failure = error; throw error; }
  } finally {
    viewer?.close(failure);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    process.off('SIGHUP', stop);
  }
}

main().catch(error => { console.error(`t3-herdr: ${safeText(error.message)}`); process.exitCode = 1; });
