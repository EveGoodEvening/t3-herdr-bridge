# Project conventions

- Node.js >=22, native WebSocket/fetch, ESM. `npm test` runs consumer-visible behavior tests.
- T3 owns all agent execution. This repository is a read-only subscriber; do not add write RPCs without explicit scope approval.
- Conversation/tool output is untrusted terminal content. Pass text through `safeText`; only bridge-owned code may emit OSC 7501.
- Do not restart or interrupt a real agent for smoke testing. Use existing thread subscriptions and an owned loopback proxy for disconnects.

## Lessons

- Core's process PATH differs from an interactive shell. Resolve T3 and Node executables before `hc run` and pass absolute paths into the viewer.
- T3 protocol 2 requires `orchestrationProtocol=2` on `/ws`; otherwise the server returns HTTP 426. Obtain an RPC-audience ticket from `/api/auth/websocket-ticket/rpc` with a normal read-scoped bearer session, not MCP OAuth.
- Effect RPC streams require `Ack` for each Chunk; request `requestCompletionMarker` so an empty reconnect replay transitions back to live.
- Event sequence numbers are global, not contiguous per thread. Keep state and cursor together; a new snapshot replaces both.
- Core OSC 7501 fields are colon-separated. `title` and `msg` are base64 UTF-8; `app` is a plain safe identifier.
- Herdr GUI adopts terminals labeled `herdr.space`/`herdr.tab` and may turn on Core keep. Keep restores a shell, not the original viewer; inspect argv before reusing a labeled live terminal.
- A completed run can still own provider background tasks or active subagents. Completion status must consider these, not just the latest assistant message.
- Scrolled history needs a persistent item/logical-line/grapheme anchor: recapturing a wrapped-row start during automatic 10→15→10 reflow accumulates drift.
- Real smoke on 2026-11-05: Node 24.22.1, T3 server 0.1.7 / CLI 0.1.6, Core 0.1.15. Desktop herdr GUI was not launched or visually verified.
- At one physical Core column, clear each row before drawing, not after: the cursor remains on the last cell, so trailing EL/ED erases the glyph. Disable autowrap during that frame; restore it afterward.
- POSIX PTY smoke attachments need a controlling TTY and a continuously drained output master; otherwise `hc attach` can block on its initial screen before propagating resize.
- `string-width` can measure lone UTF-16 surrogates as zero while Node UTF-8 emits visible U+FFFD cells. Escape them reversibly at TTY layout before measuring, after joining styled runs so valid cross-run pairs survive; verify serialized row widths, not just JS strings. Leave `safeText`, plain output, and status encoding separate.
