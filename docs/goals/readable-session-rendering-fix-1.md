# Readable session rendering: corrective implementation 1

Corrective implementation worker; 2026-11-05; shared checkout atop requested HEAD `c027b9c` with the owned uncommitted renderer. Fixes exactly the two accepted P2 findings in [review 1](readable-session-rendering-review-1.md). No commits, delegation, ledger edits, real-agent actions, or existing-viewer changes.

## Changes

### R1 — preserve the first nested block's prefix

`src/render.js`, `blocks()` list handling: retain the first child's existing continuation (or its existing prefix if no continuation exists). Replace only the outer list's indentation slot with its marker, preserving the remainder of the nested prefix. An ordered sublist starting at 5 now begins `- 5.`, a quote begins `- >`, and fenced code begins `- |`; subsequent wrapped rows retain their inner hanging indentation/gutter. Code runs and whitespace are not rewritten.

`test/render.test.js`: behavioral cases for an outer item whose first block is each of those three structures. Assert both wide rows and wrapped rows at effective width 12, including the ordered sublist's next number, quote continuation, and code indentation.

### R2 — measure the representation actually emitted through UTF-8

`src/render.js`, `graphemes()` / `layoutLine()`: join styled runs and segment original graphemes first. Within each cluster, Unicode-mode matching replaces only unpaired UTF-16 surrogates with printable `\u{hex}` escapes **before** measuring width. Valid pairs, including a pair split across styled runs, remain intact. Expanded escape units retain the original grapheme offset plus a sub-position, using the established escape/reflow anchor model. Escape characters can wrap at narrow widths without becoming a new oversized grapheme or being escaped a second time.

No changes to `safeText`, plain transcript/JSON, OSC status encoding, `TerminalView`, its current-item/current-width cache, persistent anchoring, model, transport, launcher, CLI, or read-only protocol. The footer contains only bridge-owned text; it is checked for placement/bounds while surrounding metadata/body are surrogate-heavy.

`test/render.test.js`: isolated high/low surrogates with surrounding ASCII, valid emoji/ZWJ/flag pairs and combining marks; literal and conversational paths; widths 1/2/5/12/80; inspect **Buffer-serialized UTF-8 rows**, cell bounds, absence of replacement characters, and reconstruction at widths supporting the valid clusters. Also exercise a valid pair crossing style runs.

`test/terminal.test.js`: capture actual UTF-8 writes through `PassThrough`; repeated high/low surrogates in body, thread/item title, connection and detail/status line; physical widths 1/2/6/13/80 and heights 1/2/3/4/5/12. Check exact row count, row widths, widening, header/footer placement, valid pairs, and unchanged safe-text/transcript/plain/status contracts.

README clarifies the always-escaped lone-surrogate TTY exception to the otherwise impossible-width-only escape policy. CHANGELOG records both corrections. Repo AGENTS records the reusable width/UTF-8 boundary lesson. The goal ledger is intentionally unchanged.

## Regression and gate evidence

The original review's reproductions were accepted without rerunning probes to reconfirm them. Added the two renderer regressions before changing implementation:

```sh
node --test --test-name-pattern='first nested|lone surrogates' test/render.test.js
```

Result: **0/2 passed**, exit 1. R1 observed `- abcdefghijklmno` instead of `- 5. abcdefghijklmno`; R2 observed retained lone code units instead of printable escapes. These are failing-before regression evidence, not a claim that the old implementation was otherwise re-reviewed.

After both fixes:

```sh
node --test test/render.test.js
# 5/5 passed
node --test test/render.test.js test/terminal.test.js
# 14/14 passed
npm test
# 20/20 passed; about 714 ms
node --check src/render.js
node --check src/terminal.js
node --check src/model.js
node --check src/transport.js
node --check src/herdr.js
node --check bin/t3-herdr.js
node --check test/render.test.js
node --check test/terminal.test.js
# all exited 0
```

Full gates ran after the last source/test change. Subsequent changes were documentation only. The manifest has no build/typecheck/lint command. No language server is configured. Existing Unicode/code whitespace, injection, streaming, persistent repeated-reflow anchoring, tiny-frame, and plain-output regressions all remain green.

## Actual owned Core terminal

Before launch: `free -m` reported **6379 MiB available**, no swap. `/root/.omp/bin/heavy-gate --status` showed existing `omp-chrome` in slot 0, slot 1 free. No browser, Electron, emulator, fan-out, or command expected to exceed 2 GiB was needed; no gate holder was changed.

Fixture path: `/tmp/t3-herdr-fix-1.vU7wAM/fixture.mjs`. It imported the actual repository `ThreadModel` and `TerminalView`, with no T3 connection. Fixture-only n/s keys switched between the nested samples and a literal body containing 201 lone high surrogates, `PAIR 😀👩‍💻é 中`, 201 lone low surrogates, and `END-SENTINEL`. Thread title contained 24 high surrogates, a valid emoji, and 24 low surrogates; item title contained both lone kinds around a valid emoji. Connection/detail deliberately contained repeated lone surrogates to exercise the state line. These hooks were scratch-only, not product code.

Launch and inspection route:

```sh
/root/.local/bin/hc run --bg --json --no-parent --no-notify \
  --name t3-render-fix-1 -- \
  /root/.nvm/versions/node/v24.22.1/bin/node \
  /tmp/t3-herdr-fix-1.vU7wAM/fixture.mjs
# owned address t3d
/root/.local/bin/hc attach t3d
/root/.local/bin/hc get t3d --json
/root/.local/bin/hc read t3d --json
/root/.local/bin/hc keys t3d s
# Only this address received n/s, home/end, up/down, repaint r, or q.
```

`hc attach` ran in an owned Python POSIX PTY: `pty.openpty`, `TIOCSWINSZ`, child `setsid` + `TIOCSCTTY`, continuously drained master. Resize used `TIOCSWINSZ` and `SIGWINCH` only on that owned attach process. `hc get` confirmed dimensions. The first immediate get still reported Core's default 200×120 before attachment settled; all claimed resized screens below use confirmed dimensions. No real agent/viewer was resized.

### Observed screens (`hc read`, not ANSI-only capture)

At physical **80×24**, the nested screen had the escaped `T3 · Fix title ...` header, escaped offline/state line, item metadata `Meta\u{d800}😀\u{dc00}`, all three intact first nested prefixes, `END-NESTED`, and the READ ONLY footer on the last row.

At physical **13×24** (effective width 12), actual body rows included:

```text
- 5. abcdefg
     hijklmn
     o
  6. second
- > abcdefgh
  > ijklmno
  > second
- |   abcdef
  | ghijklmn
  | o
  |   second
```

Header remained `T3 · Fix tit`; last row remained `READ ONLY ·`. This proves actual wrapping/continuations for all three corrected first-block structures, not merely token metadata.

For the surrogate-heavy body at **80×24**, the first screen row remained `T3 · Fix title \u{d800}...`, the state line remained second, and the READ ONLY footer remained last. Follow mode showed the low-surrogate escape tail and `END-SENTINEL`; four Up keys exposed the high-surrogate tail and the exact valid text `PAIR 😀👩‍💻é 中`. No screen U+FFFD appeared. Core status itself remained bridge-owned `{app:t3-herdr,state:blocked}`. Its title/message retained the pre-existing UTF-8 replacement policy; that OSC metadata is intentionally **not** the TTY presentation escape policy.

At **13×12**, the same anchored region reflowed to escaped rows, `PAIR 😀👩‍💻é`, then `中`; title and footer remained in place. An additional end/follow resize matrix used **80×24 → 13×12 → 6×5 → 2×4 → 1×4 → 1×1 → 80×24**. Serialized `hc read` text passed the same Node `string-width` bound check for **74 rows across seven frames** (row count no greater than physical height; each row no wider than `max(1, cols-1)`). All seven frames contained no U+FFFD.

Compact actual screens:

```text
6×5       2×4 / 1×4       1×1
T3 ·      T               L
offli     E
          L
EL        R
READ
```

At **1×1**, Home and Down reached an escaped metadata surrogate. Down plus fixture repaint r traversed exactly **`\u{d800}`**, checking each of its eight characters on the Core screen; repaints did not jump back. Widening to 80×24 and n recovered the full nested sample, header, and footer.

Two scratch-harness assertions were corrected without product edits: the initial follow viewport did not include the earlier PAIR line (explicit Up selection exposed it), and `hc read` trims trailing blanks (`READ ` is returned as `READ`). Neither was a layout failure. Exact code trailing-space preservation remains established by existing reconstruction regressions, not inferred from Core's trimmed screen API.

## Cleanup and limits

- q only on `t3d`; `hc wait t3d --timeout 10 --json` reported **exit 0**, no children, no status. `hc get` confirmed `keep:false`, empty labels, the fixture argv, finished state, and cleared status. `hc rm t3d --json` returned `{"removed":"t3d"}`.
- Owned attach exited 0; master closed; reader stopped (24,864 output bytes drained). Scratch directory and fixture removed with `rm -r /tmp/t3-herdr-fix-1.vU7wAM`. No throwaway scripts, terminal records, credentials, or owned processes retained.
- No existing viewer/real agent touched, restarted, interrupted, resized, or subscribed for this corrective round. No T3 server restart or write RPC. Runtime fixture is deterministic real-model/view proof, not a claim of newly exercised live upstream streaming.
- No desktop herdr GUI launched; Core text-screen proof does not establish GUI fonts/colors/adoption. No pathological-parser or full-history memory benchmark added. Existing scope/risks remain unchanged.
- Independent corrective whole-change re-review and coordinator ledger/final gates remain coordinator responsibilities. This report does not claim AC 5 convergence or final acceptance.
