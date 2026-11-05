# Readable session rendering: implementation evidence

Implementation worker; 2026-11-05; requested baseline `c027b9c`. No commits, delegation, goal-ledger edits, real-agent interruptions, or existing-viewer changes.

## Files and behavior

- `src/render.js`: private Marked token lexer; conversational allowlist (`user_message`, `assistant_message`, `reasoning`); fixed style roles; post-decode safe text boundary; literal unsupported tokens/tools/diffs/unknown types; visible non-actionable link destinations. Fenced bodies use raw token boundaries to retain spaces/blank lines; partial fences stay item-local. No highlighting, media, network actions, parser extensions, or write RPCs.
- `src/terminal.js`: current-item presentation/current-width layout cache, removed-ID pruning, grapheme/cell wrapping, compact chrome, independent row resets, persistent item/logical-line/grapheme anchor. User scroll captures selection; automatic reflow and unrelated updates do not recapture the containing wrapped-row start. Selected rewrites choose nearest surviving line/offset; removed items clamp to surviving history. Impossible-width ASCII escape rows additionally retain a sub-position so all escape characters remain scrollable through repaint and widen/shrink.
- `safeText` implementation lives in the renderer and remains exported from `terminal.js` for its existing consumers. CR/tab behavior is unchanged. Every final untrusted run is sanitized before bridge-owned styling; metadata uses the same boundary. Code/fence labels are not executed or displayed as commands.
- `package.json`/`package-lock.json`: add Marked 18.1.3 (`^18.1.3`); remove wrap-ansi and its unused dependency branch. Direct string-width remains the single width model.
- `test/render.test.js`, `test/terminal.test.js`: observable structure, code reconstruction/Unicode, literal fallback, streaming replacement/snapshot, persistent anchor/rewrite/removal, tiny sizes, impossible-width escape scroll, parser-generated injection, and plain-output behavior.
- `README.md`, `CHANGELOG.md`: behavior, limits, verification, existing-viewer reopen boundary. `AGENTS.md`: reusable Core one-column and PTY attachment lessons; replace obsolete bottom-offset advice.
- Intentionally unchanged: model, transport, herdr launcher, CLI, future-interaction design. No architecture blocker arose.

## Gates

Executed on final source/test tree:

```sh
node --test test/render.test.js test/terminal.test.js
npm test
node --check src/render.js
node --check src/terminal.js
node --check src/model.js
node --check src/transport.js
node --check src/herdr.js
node --check bin/t3-herdr.js
node --check test/render.test.js
node --check test/terminal.test.js
```

Results: focused **11/11 passed**, full **17/17 passed**, all listed parse checks exited 0. Full suite duration about 740 ms. No configured build, typecheck, or lint script exists. Earlier intermediate checks found/fixed two test-fixture assertions (legitimate CR frame separators and an intentionally trailing separator row); final tests are green. The new escape-scrolling regression failed before its fix (`'\\' !== 'u'` after automatic repaint) and passed afterward.

Coverage includes repeated effective widths 10 → 15 → 10 with one body row, unrelated `message.updated` replacements, height change, Home/End/g, in-item line insertion, selected-item snapshot removal, item-local partial-to-closed fences, blank/indented code, decomposed combining marks/ZWJ emoji/flags/keycaps/CJK, widths 1/2/3/19/39/79, rows 1–4, and literal/non-TTY contracts. Safety checks allow only fixed bridge SGR/chrome and the expected bridge status OSC, not a misleading blanket prohibition on ESC.

## Actual owned Core PTY smoke

Prerequisites resolved:

```text
node /root/.nvm/versions/node/v24.22.1/bin/node
t3   /root/.local/bin/t3
hc   /root/.local/bin/hc
free -m: MemAvailable 6235 MiB; no swap
~/.omp/bin/heavy-gate --status: slot-0 occupied by pre-existing omp-chrome; slot-1 free
```

No browser, Electron, emulator, fan-out, or >2 GiB command was needed; no gate holder was changed.

Scratch directory: `/tmp/t3-herdr-implementation.zO0KCJ`. Fixture imported the real repository `ThreadModel` and `TerminalView` using absolute paths. It contained literal history, a 1,500-item Markdown list (168,803 UTF-8 bytes), headings/emphasis/lists/quotes/link/code, code indentation/blank lines/Unicode, a literal tool body, a partial streamed fence, raw OSC 7501/52 and CSI attacks, and numeric-entity attacks. Fixture-only `s` replaced the complete streaming message by message ID; `m` replaced another item below selected history. No fixture hooks entered production code.

Command route:

```sh
hc run --bg --json --no-parent --no-notify --name t3-render-impl-fixture -- \
  /root/.nvm/versions/node/v24.22.1/bin/node \
  /tmp/t3-herdr-implementation.zO0KCJ/fixture.mjs
hc attach t32
hc get t32 --json
hc read t32 --json
hc keys t32 home
hc keys t32 s
hc keys t32 m
hc keys t32 end
# Additional keys: pageup/down, up/down, g, q; only owned addresses.
```

`hc attach` ran in an owned Python POSIX PTY. `pty.openpty()` + `TIOCSWINSZ` established size; child `setsid()` + `TIOCSCTTY` supplied a controlling terminal. A background reader continuously drained the master. Resize used `TIOCSWINSZ` and `SIGWINCH` only on the owned attach process; `hc get` confirmed actual dimensions. Initial attachment without draining blocked before propagating dimensions (Core still reported 200×120); the corrected drained route propagated 80×24 and every later resize. This was a smoke-harness issue, not a production change.

Observed Core screens (`hc read`, not merely captured ANSI):

- 80×24 partial stream: `**partial`, `|   stream-start`, and literal `| &#27;]7501;state=error&#7;`; tool text remained `# **literal tool**` and `  - keep spaces`. Core status remained `{app:t3-herdr,state:working,msg:"T3 run 1: running"}` despite raw/entity attacks.
- After `s`: `stream-complete` without emphasis delimiters; `|   final 中👩‍💻é`, a blank code gutter, and `Normal after code safe (https://example.test)`. No duplicate partial content or style/code mode leak.
- Supported sample displayed `3. third`, `   - nested`, `4. fourth`, `> quoted statement`, `label (https://example.test)`, `|   const x = "中👩‍💻é";`, blank gutters, and `|     **code literal**`. Plain `hc read` trims trailing row spaces, so exact trailing-space fidelity is established by reconstruction regressions, not falsely inferred from this screen API.
- Home at 80×24 selected `[literal / done]`, the unique long ASCII line, and `history-line-0` onward. Replacing a different item below retained the identical selection. Resize to 40×12 and 20×12 retained that logical history; long lines reflowed. PageUp moved the one-row selection from `0123456789` to `ABCDEFGHIJ`.
- One body row, physical 11 columns (effective 10), selected `0123456789`. Physical 16 columns (effective 15) displayed `FGHIJ0123456789`. Three cycles, each with unrelated `m` updates, returned exactly to `0123456789`. A new final-source fixture repeated the same cycle successfully after the one-column correction.
- Physical 1/2 columns × 1–4 rows stayed bounded. Final 1×1: `[`; 1×2: `[\nR`; 1×3: `T\n[\nR`; 1×4: `T\n[\nl\nR`. Equivalent compact 2-column screens also fit. Widening back to 80×24 and g restored full code/Unicode, visible links, tool literal text, and follow mode.
- Realistic long Markdown initial render: 179.266 ms first measured run; 172.646 ms subsequent final-frame fixture. Core's initial 200×120 screen showed list entries 1411 through 1499 followed by all later items, proving the far end remained present. No stall or silent truncation observed; this is not a pathological-input benchmark or a claim that every list row was manually inspected.

### Runtime-discovered one-column correction

A physical 1×2 Core screen initially became blank. Disabling autowrap alone did not fix it: the trailing EL/ED acted at the occupied last cell. Clear each row **before** drawing, omit trailing screen clearing, and temporarily disable autowrap for the one-physical-column frame. A newly launched final-code fixture then produced the bounded screens above. This Core-specific failure was reproduced at runtime and confirmed fixed at runtime; no terminal-emulator dependency or source-string test was added.

### Final impossible-glyph runtime regression

A separate small final-code fixture (`t38`) contained literal `中\nend`; fixture-only `r` invalidated the view. At physical 1×1, actual down-key scrolling plus `r` repaint traversed every character of **`\u{4e2d}`** without jumping back. Widening to 20×4 showed exactly:

```text
T3 · Escape fixture
中
end
READ ONLY · ↑/↓ PgU
```

Shrinking to 1×1 returned to `}`, the selected escape sub-position. q exited 0 and cleared Core status. An initial too-early Home attempt during attach did not select history; after attachment settled, the explicit observed down transitions were `l i t e r a l [space] / [space] d o n e ] [space] \\ u { 4 e 2 d }`. The assertions above use the settled actual surface, not that early attachment sample.

## Separate newly owned real read-only subscriber

Discovery used existing `node bin/t3-herdr.js list --json`. Created **new** subscribers `t33` and final-frame-code `t37`; did not call `open` or reuse a real viewer:

```sh
hc run --bg --json --no-parent --no-notify --name t3-render-impl-live-final -- \
  /root/.nvm/versions/node/v24.22.1/bin/node \
  /root/github.com/EveGoodEvening/t3-herdr-bridge/bin/t3-herdr.js \
  view 9c4b031d-fca3-4e9f-ac24-86ca97d774ef --t3-bin /root/.local/bin/t3
hc read t37 --json
hc get t37 --json
hc keys t37 q
hc wait t37 --timeout 10 --json
hc rm t37 --json
```

`t33` was actually attached at 80×24 and Home-scrolled. Core showed `T3 · Improve Session Content Rendering`, `live | working | T3 run 1: running`, the existing Chinese user request, readable assistant prose with inline `open`, literal command/tool input JSON, and explicit withheld-tool-output notices. `t37` independently showed the same live title/status, newer literal tool activity, and the READ ONLY footer at 200×120. Both had empty labels and `keep:false`; argv pointed to the real current repository CLI. No prompt, approval, interrupt, resume, or write action was sent. Deterministic streaming was proven in the owned fixture; no claim is made that the existing agent emitted a particular event during inspection.

Real CLI `view ... --once --t3-bin /root/.local/bin/t3` exited 0, produced 24,407 UTF-8 bytes, retained raw Markdown, and contained no ESC. Continuous non-TTY complete-replacement behavior is covered by the real-model regression.

## Cleanup and limits

- q only on owned terminals. All owned records `t32`, `t33`, `t34`, `t35`, `t36`, `t37`, `t38` finished with exit 0 and were removed. Intermediate fixtures were replaced only to load source corrections. Attached processes/master descriptors/readers were stopped/closed.
- Core status clear may precede process exit: two immediate `hc rm` attempts were refused while subscriber credential cleanup was still finishing. Subsequent exit-0 observations preceded successful removal. No forced termination of any agent/subscriber was needed.
- Scratch fixtures, timing/screens JSON, and temporary workspace were deleted after recording this evidence. No throwaway scripts or credentials retained in the repository. Normal CLI read-session issue/revoke flow remained unchanged.
- No existing viewer or real agent was restarted/interrupted/resized. No T3 server restart, proxy, reconnect machinery change, or write RPC. No external prerequisite blocker.
- Core screen proof is not desktop herdr GUI color/font/automatic-adoption proof. No desktop GUI was launched.
- Existing full-history memory scaling and synchronous parser pathological-input CPU risk remain. Current-version/current-width caches do not promise bounded total thread memory. Arbitrary selected-text rewrites use nearest-survivor selection, not exact source mapping. Existing viewers need viewer-only reopen to load changed code.
- Independent whole-change review and coordinator ledger/final commit gates remain coordinator responsibilities, not implementation claims.
