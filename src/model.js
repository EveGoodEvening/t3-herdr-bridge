import { FatalError } from './transport.js';

const tables = { 'run.created': 'runs', 'run.updated': 'runs', 'node.updated': 'nodes',
  'subagent.updated': 'subagents', 'provider-thread.updated': 'providerThreads',
  'runtime-request.updated': 'runtimeRequests' };

export class ThreadModel {
  sequence;
  thread;
  items = new Map();
  rows = [];
  tables = {};
  connection = 'connecting';
  detail = '';

  apply(frame) {
    if (frame.kind === 'synchronized') {
      if (!this.thread) throw new FatalError('T3 synchronized before snapshot');
    } else if (frame.kind === 'snapshot') {
      const p = frame.projection;
      if (!p?.thread || !Array.isArray(p.visibleTurnItems) || !Number.isSafeInteger(frame.snapshotSequence)) {
        throw new FatalError('Unsupported T3 snapshot shape');
      }
      if (frame.hasMoreHistory || frame.turnItemsOmitLocalVisible || frame.idTable) {
        throw new FatalError('Server returned an unrequested compact/bounded snapshot');
      }
      this.thread = p.thread;
      this.rows = p.visibleTurnItems.map(row => row.item.id);
      this.items = new Map(p.visibleTurnItems.map(row => [row.item.id, row.item]));
      this.tables = Object.fromEntries([...new Set(Object.values(tables))].map(key => [key, new Map((p[key] ?? []).map(row => [row.id, row]))]));
      this.sequence = frame.snapshotSequence;
    } else if (frame.kind === 'event') {
      if (!this.thread || !Number.isSafeInteger(frame.sequence)) throw new FatalError('T3 event before snapshot or invalid sequence');
      if (frame.sequence <= this.sequence) return;
      const { type, payload } = frame.event;
      if (type.startsWith('thread.') && payload?.id === this.thread.id) this.thread = payload;
      else if (tables[type]) this.tables[tables[type]].set(payload.id, payload);
      else if (type === 'turn-item.updated') {
        if (payload.threadId === this.thread.id) {
          if (!this.items.has(payload.id)) this.rows.push(payload.id);
          this.items.set(payload.id, payload);
        }
      } else if (type === 'message.updated') {
        for (const [id, item] of this.items) {
          if (item.messageId === payload.id) this.items.set(id, { ...item, text: payload.text, streaming: payload.streaming });
        }
      }
      this.sequence = frame.sequence; // Global sequence: gaps between thread events are valid.
    } else throw new FatalError(`Unsupported T3 stream item: ${frame.kind}`);
    this.connection = 'live';
    this.detail = '';
  }

  status() {
    if (this.connection !== 'live') return { state: 'blocked', msg: `${this.connection}: ${this.detail || 'waiting for T3'}` };
    if (this.thread.deletedAt) return { state: 'error', msg: 'Thread deleted in T3' };
    const pending = [...this.tables.runtimeRequests.values()].find(r => r.status === 'pending');
    if (pending) return { state: 'blocked', kind: pending.kind === 'auth_refresh' ? 'auth' : pending.kind === 'user_input' ? 'question' : 'permission', msg: `Respond in T3: ${pending.kind}` };
    const runs = [...this.tables.runs.values()].sort((a, b) => b.ordinal - a.ordinal);
    const active = runs.find(r => ['preparing', 'queued', 'starting', 'running', 'waiting'].includes(r.status));
    if (active) return { state: 'working', msg: `T3 run ${active.ordinal}: ${active.status}` };
    const provider = this.tables.providerThreads.get(this.thread.activeProviderThreadId);
    const childWorking = [...this.tables.subagents.values()].some(s => ['running', 'pending', 'starting', 'queued', 'waiting'].includes(s.status));
    if (provider?.pendingBackgroundTasks?.length || provider?.status === 'active' || childWorking) return { state: 'working', msg: 'T3 background work active' };
    if (runs[0]?.status === 'failed' || provider?.status === 'error') return { state: 'error', msg: 'T3 run/provider failed' };
    if (runs[0]?.status === 'completed') return { state: 'done', msg: 'Turn complete; viewer remains connected' };
    return { state: 'idle', msg: runs[0] ? `T3 run ${runs[0].status}` : 'No runs yet' };
  }
}

export function itemText(item) {
  const text = item.text ?? item.markdown ?? item.message ?? item.summary ?? item.failure?.message;
  if (typeof text === 'string') return text;
  if (item.type === 'todo_list') return (item.steps ?? []).map(s => `[${s.status}] ${s.step ?? s.title ?? s.description ?? ''}`).join('\n');
  if (item.type === 'user_input_request') return (item.questions ?? []).map(q => q.question).join('\n');
  if (item.type === 'approval_request') return item.prompt ?? item.reason ?? 'Approval required; respond in T3';
  if (item.type === 'command_execution') return `$ ${item.input}\n${item.output ?? (item.outputOmitted ? '[Command output withheld by T3; open T3 for full output]' : '')}`;
  if (item.type === 'file_change') return `${item.fileName ?? ''}\n${item.diffStr ?? item.newStr ?? ''}`;
  if (item.type === 'subagent') return [item.prompt, item.progress, item.result].filter(Boolean).join('\n');
  if (item.type === 'dynamic_tool') return `${item.toolName ?? ''}\n${JSON.stringify(item.input, null, 2) ?? ''}\n${item.outputOmitted ? '[Tool output withheld by T3; open T3 for full output]' : typeof item.output === 'string' ? item.output : JSON.stringify(item.output ?? null, null, 2)}`;
  if (item.patterns) return item.patterns.join('\n');
  return item.title ?? item.type;
}
