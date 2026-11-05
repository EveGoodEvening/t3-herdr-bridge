# Human-readable session rendering: research

Research date: 2026-11-05. Research only; no implementation, goal-ledger edits, agent interruption, or commits.

## Recommendation

Implement one terminal-only slice: a project-owned Markdown presenter over **Marked's token API**, with grapheme-aware row layout using the existing direct `string-width` dependency. Integrate it into `TerminalView`; retain the existing subscriber, model, keyboard commands, Core identity, and OSC status protocol. Do not use an HTML pipeline, a general terminal-Markdown renderer, a syntax highlighter, or a new TUI framework.

The slice must include layout and viewport handling, not just replace markup with ANSI. Current wrapping splits emoji clusters; current line-count anchoring moves the reader on resize. Formatting can also change line counts during streaming. These are directly relevant to goal AC 2, not independent viewer features (`docs/goals/readable-session-rendering.md:10-15`).

Use ordinary supported Markdown for conversational items; keep command output, diffs, JSON, and other tool bodies literal. Keep `view --once` and non-TTY transcript contracts unchanged. No new write RPCs, network fetches for links/images, interactive actions, or agent processes.

## Evidence: call paths and contracts

| Area | Current path and evidence | Consequence |
| --- | --- | --- |
| `open` | CLI discovers the environment, then calls `openInHerdr` (`bin/t3-herdr.js:46-52`). The launcher creates a Core terminal running the same Node executable and `bin/t3-herdr.js view THREAD --environment …` (`src/herdr.js:19-25`). | There is one rendering path; no separate herdr GUI Markdown layer needs implementing. |
| Existing mirror | A labeled live terminal is checked by argv and returned as `reused: true`; no process reload occurs (`src/herdr.js:8-17`). | Editing files does **not** update an already-running Node viewer. Repeated `open` reuses old code. Validate new code in a newly owned viewer. Applying it to the user's current pane eventually needs a viewer-only reopen, never an agent restart. Do not add hot reload to this slice. |
| Live viewer | `view` constructs `ThreadModel` and `TerminalView`; snapshot/events call `model.apply()` and invalidate the view (`bin/t3-herdr.js:66-85`). | Formatting belongs after model projection, before screen-row construction. |
| Content selection | `itemText` chooses `text`, `markdown`, `message`, `summary`, or failure text, then has specific todo/question/approval/command/diff/subagent/tool fallbacks (`src/model.js:71-82`). | Do not change this shared text extraction just to format TTY output. Do not interpret every `itemText` result as Markdown. |
| Updates | A snapshot replaces rows, maps, tables, and sequence. `turn-item.updated` replaces an item; `message.updated` creates a fresh item with replacement `text` and `streaming` (`src/model.js:19-48`). | Reparse a changed item's complete current text, not appended deltas; parser state must not cross item boundaries. Item reference is already a valid invalidation key. |
| Painting | The 100 ms dirty timer skips paints while the output needs drain (`src/terminal.js:54-56`). | Reuse this cadence/backpressure behavior. No per-token repaint loop or asynchronous formatting race. |
| TTY layout/cache | Width is `max(1, columns - 1)`, body height `max(1, rows - 4)`; all items are hard-wrapped with `trim: false, wordWrap: false`; cache keys are item identity and width (`src/terminal.js:70-84`). | Reserve terminal cells, not JavaScript string lengths. Keep unchanged items cached. Prose can word-wrap; code/literal bodies need whitespace-preserving hard wrapping. |
| Viewport | Offset is counted from the bottom. Total row-count change is added to offset while scrolling; then a body slice is painted (`src/terminal.js:85-97`). | This protects append-below history only. Total-length compensation cannot identify content on reflow or arbitrary replacement. |
| Lifecycle | Alternate screen/cursor/raw input are enabled and later restored; q/Ctrl+C call only the supplied stop function (`src/terminal.js:33-53,99-108`). CLI stop aborts its own subscription (`bin/t3-herdr.js:38-42,90-95`). | Preserve viewer-only exit, raw-mode restoration, and status clear/error emission. |
| Plain contracts | `--once` prints `transcript(model)` directly; non-TTY live output writes OSC plus complete JSON views, not deltas or pure JSONL (`bin/t3-herdr.js:76-78`; `src/terminal.js:15-19,64-68`; `README.md:104`). | Terminal styling must not leak into these transcript fields or alter their replacement semantics. |
| Read-only boundary | Only shell/thread subscription tags are allowed (`src/transport.js:64-67`). Local credentials have `orchestration:read`; reconnect uses a new ticket/session and acknowledges chunks (`src/transport.js:35-43,69-84,87-93,125-130`). | Leave transport/auth and agent ownership unchanged. Read-only does not mean no auth bookkeeping; a local subscriber issues and revokes its own temporary read session. |

A read-only snapshot of the already-viewed real thread confirmed `user_message`, `assistant_message`, and `reasoning` text items, alongside command/tool/file/subagent/system items. Assistant and reasoning items had `streaming`; message items had `messageId`. These are runtime observations, not a complete upstream schema. The recommendation's positive Markdown allowlist is those three text item types; unknown future types remain literal. The snapshot was obtained through the existing `connectionOptions`/`discover`/`subscribe` functions, aborted immediately after its first snapshot, and printed only item types/field names, not conversation contents.

## Terminal safety: preserve two trust boundaries

1. Existing `safeText` strips VT sequences, normalizes CR/CRLF to LF, removes remaining C0/C1 controls except LF/tab, and expands each tab to four spaces (`src/terminal.js:6-10`). Preserve this convention, including its existing non-tab-stop tab expansion. Never preserve agent-supplied ANSI as "syntax highlighting."
2. **Sanitize after parsing/decoding as well.** The isolated Marked 18.1.3 spike observed the inline text token for `&#27;]52;c;payload&#7; &#x1b;[2J` containing literal ESC and BEL. Sanitizing only the source is insufficient. Every emitted token text, link destination, image alt text, fence label, HTML/raw fallback, and metadata string must pass `safeText` at the final untrusted-text boundary, before bridge styling is added. Marked documents this exact numeric-reference behavior in its [advanced usage](https://marked.js.org/using_advanced#user-examples).
3. Represent presenter output as safe text plus a small set of bridge-owned style roles, not arbitrary ANSI strings from parser/plugins. Segment/layout safe text; serialize only fixed SGR sequences for those roles. Every painted row must establish its own style and end/reset it, including rows whose earlier styled siblings are scrolled away. Reset before screen clearing/chrome. Do not run `safeText` over the final internally styled string: it would remove the intended SGR too.
4. Links are visible labels plus visible destinations, not OSC 8 hyperlinks. Do not percent-decode URLs into terminal bytes, open URLs, read local image files, fetch images, or accept terminal graphics output. Raw HTML stays visible text, not HTML rendered and converted back into ANSI.
5. `statusOsc` is bridge-owned: colon-separated OSC 7501 fields, fixed app identifier, safe base64 UTF-8 title/message (`src/terminal.js:11-14`). `state`/`kind` come from the model's fixed status mapping or close handling, not Markdown (`src/model.js:54-67`; `src/terminal.js:108`). Never route document attributes into these control fields. Preserve status deduplication (`src/terminal.js:60-63`).
6. Existing injection coverage only proves `safeText` and `statusOsc` directly (`test/model.test.js:63-70`). Add coverage through the formatted TTY path, especially numeric entities that create control bytes after lexing. This requirement concerns terminal-control injection; it does not claim to solve Unicode bidi/confusable visual spoofing.

## Reproduced constraints

An isolated scratch script imported the repository's real `TerminalView`, `safeText`, and installed wrapping dependencies. It did not modify them. These are observed baseline failures, not proposed-output claims:

| Probe | Observed result | Implication |
| --- | --- | --- |
| Hard-wrap `👩‍💻👩‍💻` at width 3 | Rows were `👩‍`, `💻`, `👩‍`, `💻`. | Code points were preserved but graphemes were visibly broken. |
| Hard-wrap `中A` at width 1 | Rows were empty, `中`, `A`; the middle row measured two cells. | `hard: true` does not make an oversized glyph fit. Avoid relying on its advertised bound for impossible-width cases. |
| Hard-wrap decomposed `e\u0301` repeated three times at width 1 | Rows contained precomposed `é`; concatenation did not equal input. | `wrap-ansi` normalizes Unicode, including code/literal text. New layout should not normalize source text. |
| Scrolled 61-column fixture shrunk to 31 columns, 12 rows | First visible history line changed from `line-16` to `line-08`. | Reflow needs an item/content anchor, not global row-count adjustment. |
| Same fixture, prepend a line to the currently selected item | First visible history line changed from `line-16` to `line-15`. | Arbitrary text replacement is not equivalent to append-below. Define best-effort behavior when the selected logical content itself changes. |
| Output reported 2 columns × 3 rows | Renderer constructed a five-row frame. | Compact-height behavior is necessary; clamping body height to one alone still overflows chrome. |

Dependency evidence explains the results: `wrap-ansi`'s hard splitter iterates `[...word]` and measures each code point (`node_modules/wrap-ansi/index.js:26-68`), and the wrapper calls `.normalize()` (`node_modules/wrap-ansi/index.js:214-221`). The root lockfile resolves direct `string-width` 8.3.0 but `wrap-ansi` 9.0.2 resolves its own 7.2.0 copy (`package-lock.json:66-80,97-129`). Direct `string-width` 8.3.0 already uses `Intl.Segmenter` with cluster/emoji width logic (`node_modules/string-width/index.js:16-28,146-200`). These are installed versions; do not assume a transitive dependency uses the direct package's implementation.

### Actual terminal baseline exercised

- Read existing real mirror `t2z` with `hc get … --json` and `hc read … --json`, without typing into it or changing it. Core reported the real `view` argv, 193 × 45 cells, and `working`. Its screen showed literal Markdown such as `**Finishing response**` in a reasoning item. No desktop GUI was launched or visually verified.
- Created a separate owned Core terminal, `t31` / `t3-render-research`, running a temporary fixture that instantiated the **real** `TerminalView` and `ThreadModel`. It had no herdr/T3 identity labels, no real agent, and no T3 connection. Fixture included Markdown, code indentation, Unicode, literal command output, and attempted OSC 52/7501 injection.
- Attached using `hc attach t31` inside an owned POSIX PTY set to 40 × 24. Sent actual Home, a fixture-only `s` key that replaced the streaming message, and End. `hc read` showed `older-line-0` retained while streaming below, then the completed Markdown/code body at End. It also showed the current undesirable split of `inline_code` across rows as raw Markdown.
- Changed the owned attach PTY to 20 × 12 using `TIOCSWINSZ` and SIGWINCH to **the owned attach process only**. `hc get` confirmed 20 × 12; `hc read` showed reflowed code and the stream completion text. This establishes a working actual-resize smoke route, not proof of the new formatter.
- Core status remained bridge-owned `working` despite fixture control-sequence attacks. Sent q only to this owned fixture: it finished with exit code 0 and cleared status. Removed its finished Core record with `hc rm t31`.

The temporary fixture/probe/package installation lived under `/tmp/t3-herdr-rendering-research.vrakqc`, outside the shared checkout, and was removed after research. No real viewer or agent was restarted, interrupted, or killed. No browser, Electron, emulator, or heavy command was needed.

## Proposed bounded design

### Presenter and cache

- Add one focused presentation module, for example `src/render.js`. A private `new Marked({ gfm: true, breaks: false, async: false })` instance lexes sanitized conversation text. Use the nested block/inline token API directly; do not call the HTML parser and then strip tags. Use no mutable global parser extensions. [Marked's pipeline](https://marked.js.org/using_pro#the-marked-pipeline) and [instance contract](https://marked.js.org/using_advanced#instance) support this separation.
- Produce logical lines of small styled text runs, with a literal/code versus prose wrapping mode and optional list/quote prefixes. Inline traversal handles strong/emphasis/code/link tokens; block traversal handles headings, paragraphs, lists, quotes, and code. Unknown/unsupported constructs emit sanitized `raw` text, never an empty string or default HTML. Images may use alt text plus destination; never load them.
- Code-token text is semantic, not a lossless source slice: the spike's raw fenced input `` ```js\n  a\n `` produced `text: "  a"` without its final newline. Account explicitly for fence delimiters, container indentation and code-body boundary/blank lines; use token `raw` where needed to retain body spacing, and cover leading/trailing blank code lines. Do not confuse Markdown's structural indentation/delimiters with code content or assume a generic `.trim()` is safe. Inline-code delimiter whitespace follows Markdown semantics; code-source comparisons must exclude those structural delimiters.
- Positive type allowlist: `user_message`, `assistant_message`, `reasoning`. Item headers and all other body types remain literal. In particular, do not parse command output starting with `#`, patch lines beginning `+`/`-`, tool JSON, approval text, or the combined prompt/progress/result of `subagent` as one Markdown document. Leave `itemText` as the source for both branches.
- Keep a per-item cache of current sanitized/presented logical lines and the layout for the current width. Replace the cache entry on item-reference change; rewrap on width change without re-lexing unchanged items; prune removed IDs as today. Do not retain an unbounded cache per terminal width. Keep the existing dirty timer. Full-history loading/flattening remains as today; no pagination, virtualization, indexing system, or worker framework in this slice.
- Remove the old TTY `wrap-ansi` path if the new layout owns wrapping for all rows. It is only imported by `src/terminal.js` (`src/terminal.js:3,72`). Keep one width model rather than mixed string-width versions. Delete the now-unused dependency and lockfile entries if no caller remains.

### Row layout and scroll

- Use `Intl.Segmenter` to advance by grapheme and direct `string-width` to measure cells. Do not iterate code units/code points, use `.length` for columns, or NFC-normalize code. Prose wraps at whitespace where possible; long URLs/words and literal/code lines hard-wrap only at grapheme boundaries. Preserve body/code whitespace rather than trimming it.
- Deduct prefix cells from the available width and give wrapped list/quote continuation rows a hanging prefix when it fits. Drop/compact decorative prefixes before reducing content space to zero. Content indentation is not decoration and must remain represented. Avoid padded full-width box borders and code line numbers; both consume scarce width and create unnecessary reflow.
- Normally retain the existing spare last column. At effective width one, a two-cell grapheme cannot physically fit. Recommended explicit exceptional policy: show that grapheme as reversible ASCII Unicode escapes, wrapped normally; do not silently drop it, use an ambiguous replacement character, or overflow. This fallback applies only when the indivisible grapheme exceeds the entire effective content width, after optional gutters are removed. Document it and verify recovery after widening.
- Compact chrome when there are fewer than five rows: at least one body row when rows are available; otherwise only chrome that fits. Never emit a five-row frame into a three-row terminal. Metadata may remain shortened as today; transcript body is not truncated to make it fit and stays scrollable.
- Preserve follow mode separately from a scrolled anchor. For a scrolled view, capture the first selected body row's `(item ID, logical-line identity, grapheme offset)` before relayout, and resolve it into the new rows after width/height changes or appended/replaced items. A logical-line identity is independent of its wrapped screen rows. Height changes should not manufacture an upward scroll through bottom-offset compensation.
- Exact stability is required for unchanged selected logical content while other items change, and across pure width reflow. If Markdown reparsing changes the selected logical structure itself, retain the same item and nearest surviving logical line/offset; if a fresh snapshot removes that item, clamp to surviving history. Do not promise byte-exact source cursor mapping for arbitrary edits: Marked tokens have `raw`, not built-in source positions. Do not add a source-map plugin just for this slice. The coordinator should record this explicit acceptance boundary rather than imply perfect anchoring through arbitrary rewriting.

### Streaming semantics

- Render the current full replacement immediately on the existing dirty cadence, even while `streaming` is true. Reparse only the changed item; do not wait for run completion or persist an incremental fence state outside that item.
- Incomplete emphasis/link syntax remains legible literal text until recognized. An opening fence without a closing fence renders its available body as code, including indentation. Closing the fence or completing delimiters can legitimately reclassify the item. The spike verified these lexer transitions for incomplete/completed `**bold`, a link, and a fenced block.
- Parser state, styling, and code mode end at the item's end. A partial fence in one assistant message must not consume the next user/tool item. Reference links can resolve when their later definition arrives; do not freeze early tokens permanently.
- New snapshots replace both content and cursor as currently specified (`src/model.js:19-31`); no stale parse rows survive a replacement. No changes to sequence handling, chunk acknowledgements, completion markers, reconnect, or withheld-output behavior.

## Precise acceptance boundaries to record before implementation

These operationalize, rather than replace, the goal's AC 1–4. AC 5 still belongs to independent whole-change review.

| Boundary | Required result |
| --- | --- |
| Conversational Markdown | ATX/Setext headings, strong/emphasis, inline code, ordered/unordered lists including simple nesting and non-one ordered starts, block quotes, visible links, and backtick/tilde fenced code have a readable terminal presentation. Use restrained fixed SGR plus spacing/gutters; color must not be the only structural cue. |
| Code fidelity | Within literal/code content, Markdown-looking punctuation remains literal. Spaces, blank lines, Unicode, and indentation remain represented after the established `safeText` CR/tab normalization; no `.trim()`, Unicode normalization, ellipsis truncation, syntax execution, or content-dependent control bytes. Fence labels are optional safe metadata, not commands. |
| Width/height | Exercise ordinary 80/40/20-column sizes plus the exceptional 1/2-column and 1–4-row cases. Every emitted body/chrome row fits its chosen cell budget, code is still reachable by scrolling, and resize back to normal recovers original content. Preserve whole combining/ZWJ/flag/keycap graphemes wherever they fit. |
| Streaming and history | Live mode follows replacements; scrolled unchanged history stays selected while another item grows or changes formatting. Width reflow preserves the selected logical content. In-item structural rewrites use the explicit nearest-survivor rule above; Home/End/g and page/line scrolling still work. |
| Safety and status | Raw and entity-generated ESC/BEL/C0/C1 input in all token fields cannot issue OSC, CSI, clipboard, cursor movement, or terminal graphics. Only bridge style/chrome/status bytes are emitted. Status meanings, OSC 7501 encoding, and viewer-only quit remain unchanged. |
| Literal/non-TTY compatibility | Command output, diffs, structured tools, unknown types, and unsupported Markdown constructs remain inspectable literal text. Plain `--once` and full-view non-TTY transcript fields are unchanged and unstyled; the existing non-TTY OSC behavior is not redesigned. |
| Deliberate non-goals | No rich table layout, HTML execution/rendering, math/Mermaid/image rendering, clickable OSC links, syntax highlighting, attachment downloads, new theme/config/CLI options, write actions, hot reload, or GUI redesign. Raw text remains available for unsupported syntax; "unsupported" must not mean discarded. |

## Dependency tradeoffs

Registry metadata was read during research; versions below are exact observations, not assumptions about future `latest` tags.

| Choice | Evidence and tradeoff | Recommendation |
| --- | --- | --- |
| Own bounded Markdown parser | No added dependency, but delimiter precedence, nested lists/quotes, escaping, reference links, fences, and incomplete streams become project parsing code. A few regex replacements cannot safely cover those interactions. | Avoid inventing a second Markdown grammar. Viable only if explicitly narrowing syntax further; not necessary for these AC. |
| [Marked 18.1.3](https://registry.npmjs.org/marked/18.1.3) token API | ESM, Node >=20, MIT, no runtime dependencies, published unpacked size 558,450 bytes. Isolated install added one package. Handles the required nested tokens and partial fences in the spike; numeric entity decoding requires final sanitization. | Preferred. Add a compatible dependency using the repo's existing semver convention and lock the tested resolution. Own presentation, ANSI, row layout, and type policy locally. |
| [marked-terminal 8.0.0](https://registry.npmjs.org/marked-terminal/8.0.0) | Requires Node >=22.12, stricter than this repo's >=22 contract (`package.json:7-9`). Runtime dependencies include emphasize, cli-table3, node-emoji, terminal-image, image-dimensions, supports-hyperlinks, and supports-terminal-graphics; peer Marked >=13 <19. | Reject for this slice. Broader terminal/media behavior and dependency surface than needed; would still need security, width, per-row styles, and scroll ownership. No claim that all optional media behavior is enabled by default. |
| [markdown-it 15.0.3](https://registry.npmjs.org/markdown-it/15.0.3) | Established token-oriented alternative; metadata lists mdurl, argparse, entities, uc.micro, linkify-it, and punycode.js runtime dependencies; unpacked size 2,064,760 bytes. Not runtime-spiked here. | Technically viable, but adds more packages without an identified requirement that Marked cannot meet. |
| Keep `wrap-ansi` for rich text | Installed 9.0.2 normalizes Unicode and hard-splits code points; it also retains a separate string-width 7.2.0 tree. | Do not use its hard-wrap path for the new Unicode guarantee. Avoid sending unsafe parser-derived ANSI through it. |
| Highlighter/TUI framework | Neither is installed or required by the goal. A highlighter cannot solve source layout and adds language/escape/partial-code behavior to validate. | No new dependency for either. A visibly separated, whitespace-preserving code block is the bounded code-readability improvement. |

Parser CPU behavior on extremely large/pathological conversation text was not benchmarked; Marked's [advanced documentation](https://marked.js.org/using_advanced#workers) discusses worker isolation for ReDoS. This is a material residual risk, not evidence to add workers, timeouts, truncation, or silent fallback now. Preserve changed-item caching and sample a realistically long existing item during implementation smoke; replan only if observed responsiveness requires it. Existing full-history memory scaling is already documented (`README.md:102`).

## Implementation map

| File | Expected action |
| --- | --- |
| `src/render.js` (new focused module) | Token-to-safe-runs presentation and grapheme/cell-aware layout helpers. Keep it independent of T3 RPC, Core launching, and process ownership. Avoid a generic plugin/theme framework. |
| `src/terminal.js` | Integrate typed body presentation, cache, self-contained styled rows, compact chrome, and stable viewport selection. Keep `safeText`, `statusOsc`, `transcript`, keyboard/lifecycle and non-TTY contracts intact. The main edit region is currently lines 70–97. |
| `test/terminal.test.js` | Extend existing real-model/PassThrough fixture conventions for consumer-visible formatting/layout/streaming/viewport boundaries. Add a focused renderer test file only if needed to keep cases readable. |
| `test/model.test.js` | Keep model semantics and existing raw-ANSI safety regression. Add parser-generated-control safety to the formatted path rather than merely duplicating the direct safeText check. |
| `package.json`, `package-lock.json` | Add tokenizer; remove wrap-ansi if all usages are replaced. Preserve Node >=22, native ESM, and existing scripts. |
| `README.md:48-52,90-104,106-114` | Explain Markdown versus literal items, code wrapping, partial syntax, exceptional narrow-size fallback, unchanged plain output, viewer-only reopen for code updates, supported syntax/non-goals, and exactly what terminal smoke was exercised. |
| `CHANGELOG.md` | Record the user-visible rendering improvement and verification limits after the implementation is proven. |
| Intentionally unchanged | `src/model.js`, `src/transport.js`, `src/herdr.js`, `bin/t3-herdr.js`, and `docs/future-interaction.md`: no new data protocol, launcher, commands, auth, or interactive design needed. The coordinator owns ledger updates/review/commits. |

## Meaningful behavior coverage

Use deterministic `node:test` cases and the existing real `ThreadModel`/TTY-like `PassThrough` setup (`test/terminal.test.js:7-37`). Assert visible content, cell bounds, transitions, and forbidden controls; do not pin the entire paint string or a particular decorative color/wording.

1. Mixed conversational sample: readable heading/emphasis/list/quote/link/code output; link destination stays visible; ordered start/nesting survive; `**literal**` inside inline/fenced code stays literal. Include an otherwise identical command/diff/tool body to prove it is not parsed as Markdown.
2. Whitespace/code and Unicode: leading spaces, blank code lines, long tokens, CJK, decomposed combining text, ZWJ emoji, regional flags and keycaps at boundaries. Concatenating code's wrapped content recovers the sanitized source, excluding bridge gutters and explicit exceptional-size escaping. Check each row's cell width and absence of split graphemes, not merely the presence of an emoji somewhere.
3. Streaming replacement through actual model events: unfinished emphasis/link/fence, completed replacement, `message.updated` by `messageId`, and a following independent item. No duplicate partial text, no vanished content, no code/style leak to the next item. Include a fresh snapshot so stale cached rows cannot survive.
4. Selected history while another item grows/reclassifies; width shrink/widen and height changes while scrolled; live End/g recovery. Assert the same selected logical line for unchanged content, not only that the paint still contains some history. Retain the existing append-below test.
5. Very narrow/short terminal: 1/2 columns and 1–4 rows, including an oversized cluster and long indentation. Bounded rows/cells, no nontermination, documented escape representation, recovery after widening, and exit remain usable.
6. Formatted-path injection: raw OSC 7501/52/8, CSI, C1, and numeric entity-generated ESC/BEL in ordinary text, links, HTML fallback, code labels, titles, and literal tool text. Verify remaining escapes are only the fixed bridge-owned SGR/chrome and known OSC status; decode OSC title/message to confirm untrusted data did not become control fields. A blanket "no ESC" assertion is wrong once legitimate styling exists.
7. Unchanged plain-output behavior: `transcript` and `--once` keep sanitized raw Markdown; continuous non-TTY view emits complete replacement JSON transcript fields without new styling. Existing transport reconnect/auth tests remain applicable and should stay green, not be rewritten around presenter internals.

The current suite has no Markdown/layout/security-through-parser cases, no resize case, and no `message.updated` case. Its one viewport test covers new-item append only. Existing tests are meaningful behavior checks; no unrelated test deletion is indicated by this research.

## Gates and implementation smoke plan

### Current gates, exercised during research

- `package.json:13-16` defines only `test: node --test` and `start`. There is no configured build, lint, or typecheck gate; no CI/Makefile/justfile was found in the repository listing/configuration search. Do not invent a passing build/lint claim.
- Ran `npm test`: **7 tests, 7 passed, 0 failed**. Coverage is model replacement/replay/snapshot, background-work/status precedence, provider switch, direct terminal injection, append-below history, real loopback WebSocket reconnect/empty replay, and credential rejection (`test/model.test.js:17-70`; `test/terminal.test.js:7-37`; `test/transport.test.js:34-85`).
- Supplemental `node --check` passed for `bin/t3-herdr.js` and all four current `src/*.js` modules. This is parseability, not a substitute for the terminal runtime evidence above.
- After implementation and every final corrective edit, run the actual focused behavior cases and full `npm test` on the final tree. Parse-check any new module. The coordinator still owes independent whole-change review and final ledger acceptance accounting.

### Non-disruptive actual terminal verification

1. Create a scratch fixture outside the shared checkout, importing the real final `ThreadModel` and `TerminalView`. Include all supported Markdown, code whitespace, raw tool output, Unicode and attacks. Drive full replacement events into the model; any fixture-only key handling stays outside production.
2. Start an **owned** Core terminal with a unique name, `--no-parent --no-notify`, no keep, and no herdr/T3 identity labels. Pass absolute Node/script paths. The proven command shape is `hc run --bg --json --no-parent --no-notify --name UNIQUE -- /absolute/node /tmp/OWNED/fixture.mjs`. No browser or heavy launch is necessary.
3. Use an owned POSIX PTY for `hc attach OWNED_ADDRESS`, initial 80 × 24, then 40/20 columns and compact sizes. Set `TIOCSWINSZ` on that PTY and signal only the owned attach process; observe Core's reported dimensions with `hc get`. Do not resize the user's existing attached viewer. `hc schema` confirms `terminal.attach` owns sizing and observe-only attachment must not resize.
4. Inspect actual screens with `hc read … --json` after each state transition. Exercise Home/PgUp/Up, a model update below the viewport, shrink/widen, End/g and q. Capture visible code indentation, readable markup, no clipping/row overflow/style bleed, stable history and OSC status. A raw captured ANSI string alone is not proof that Core's terminal surface rendered correctly. Core read proves its terminal screen, not desktop GUI color/font appearance.
5. Add a separate newly owned live subscriber to an existing real thread with `hc run … -- /absolute/node /absolute/repo/bin/t3-herdr.js view EXISTING_THREAD --base-dir … --t3-bin /absolute/t3`. Use the existing read-scoped flow; do not send prompts, approvals, interrupts, or resume commands. It is acceptable if the existing agent is idle: deterministic streaming was covered by the owned fixture. Read its actual Core screen/status, then q only this newly created viewer. Do not call `open` and mistake `reused: true` from an old process for verification of new code.
6. If reconnect needs checking because integration changed, use an owned loopback proxy bound to `127.0.0.1`, dropping only the owned viewer's connection to existing T3. Do not restart the T3 server or agent. The current loopback transport test already proves the unchanged transport behavior (`test/transport.test.js:12-31,34-79`); a renderer-only slice need not expand into new reconnect machinery.
7. Close owned attach/subscriber processes, remove only their finished Core records, and delete scratch fixtures/proxies/credentials. Keep existing labeled panes and all agents untouched. Report terminal evidence separately from unperformed desktop GUI visual verification.

## Material unknowns and decision boundaries

- **No user decision is required to begin this bounded slice.** The existing terminal/subscriber architecture, supported item types, viable tokenizer, current gates, and actual PTY smoke route are established.
- An existing live Node viewer cannot acquire the new module without a viewer-only reopen; `open` deliberately reuses it. Do not promise an in-place upgrade or stop that real pane during implementation smoke. The coordinator should state this deployment boundary explicitly.
- Full upstream item-type/schema coverage is not established by one snapshot. Positive allowlisting plus literal fallback avoids speculation and content loss for unseen types.
- Perfect source-position anchoring through arbitrary Markdown rewrites is not part of the proposed bounded design; unchanged-content resize/append anchoring is. Record this distinction before implementing rather than claim global row counts solve it.
- Extremely narrow widths require a representation choice for a glyph wider than the terminal budget. Reversible ASCII escaping is the concrete recommendation; silent omission/overflow is not acceptable. Normal-width content must recover when resized back.
- Core text-screen inspection cannot establish desktop herdr GUI font/color presentation, and no desktop/browser visual check was performed. Fixed SGR plus readable textual structure minimizes dependence on a particular theme, but the final report must retain this visual limit.
- Long/pathological-input parser responsiveness was not characterized. Any observed stall during implementation's realistic-history smoke is a replan trigger, not permission to silently truncate history or introduce a broader worker subsystem.
