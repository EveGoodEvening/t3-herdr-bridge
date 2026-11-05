# Independent whole-change review: readable session rendering

**Verdict: REQUEST CHANGES — two P2 findings, both triage Fix.** No implementation or ledger edits were made. This review does not close AC 5 or authorize the final gate.

Reviewed against code baseline `3834102`, with the implementation uncommitted atop `c027b9c`. Reviewed all changed source, tests, manifests, user documentation, and goal artifacts, including untracked `src/render.js`, `test/render.test.js`, and implementation evidence. The coordinator updated the goal ledger during review; its W2-done/W3-active/W4-todo state and I5 were read before this report was written.

## Ranked findings

### R1 — P2 / Fix: the first nested block loses its structural prefix (AC 1–2)

**Location:** `src/render.js:65-70`, especially the unconditional replacement of `nested[0].prefix` and `nested[0].continuation` at lines 68–69.

The recursive renderer has already attached the inner list, quote, or code prefix. Adding the outer list marker overwrites that prefix instead of composing with it. A valid ordered sublist therefore loses its first number; quote/code context disappears from its first line. Subsequent lines still have the inner prefix, making the displayed structure inconsistent. This is supported simple nesting/non-one numbering, not a request for richer Markdown.

**Exact reproduction** from the repository root, using the real presenter/layout:

```sh
node --input-type=module <<'JS'
import { presentItem, layoutItem } from './src/render.js';
import { stripVTControlCharacters as strip } from 'node:util';
const visible = text => layoutItem(presentItem({
  type: 'assistant_message', status: 'completed', text,
}), 80).slice(1).map(row => strip(row.text));
for (const text of [
  '- 5. nested-five\n  6. nested-six',
  '- > quoted-first\n  > quoted-second',
  '- ```text\n    code-first\n    code-second\n  ```',
]) console.log(JSON.stringify({ source: text, visible: visible(text) }));
JS
```

Observed body rows:

```text
- nested-five
  6. nested-six

- quoted-first
  > quoted-second

-   code-first
  |   code-second
```

The first inner `5.` is absent, not merely recolored. The first quote marker and first code gutter are also absent. An independently launched owned Core fixture (`t39`, 200×120) displayed the same rows through the real `TerminalView`; this is not only a token inspection.

**Requested fix:** preserve the first child's structural prefix when placing an outer marker, with a corresponding hanging continuation. Keeping the outer marker on a separate row is also acceptable if the inner structure remains legible. Add behavioral regressions for an item whose first block is an ordered sublist starting at 5, a quote, and fenced code, including wrapping. Do not pin decorative SGR bytes or add unrelated Markdown features.

### R2 — P2 / Fix: unpaired UTF-16 surrogates overflow after UTF-8 serialization (AC 2)

**Location:** `src/render.js:114-116,125,129-151`; emission at `src/terminal.js:134-135`.

`string-width` measures an unpaired surrogate as zero cells. The presenter retains it, so layout can put arbitrarily many on one row. Node's UTF-8 output encodes each as the visible replacement character U+FFFD, which occupies a cell. The string measured by layout is therefore not the string the terminal receives. Escaped unpaired surrogates are accepted by JavaScript JSON decoding and survive `safeText`; no malformed JSON or terminal escape sequence is needed. This review does not claim a real upstream message contained one.

**Exact reproduction** from the repository root:

```sh
node --input-type=module <<'JS'
import { presentItem, layoutItem } from './src/render.js';
import { stripVTControlCharacters as strip } from 'node:util';
import stringWidth from 'string-width';
const row = layoutItem(presentItem({
  type: 'literal', status: 'completed', text: '\ud800'.repeat(12),
}), 5).at(-1).text;
console.log(JSON.stringify({
  budget: 5,
  layoutCells: stringWidth(strip(row)),
  wireCells: stringWidth(Buffer.from(strip(row)).toString('utf8')),
}));
JS
```

Observed: `{"budget":5,"layoutCells":0,"wireCells":12}`. A second probe with low surrogates produced the same mismatch; valid surrogate pairs remained correctly bounded.

**Actual terminal evidence:** a separately owned Core fixture (`t3b`) used the real model/view, title `UTF8 boundary header`, and one literal body containing `'\ud800'.repeat(201) + '\nEND-SENTINEL'`. `hc get` reported 200 columns × 120 rows, so the effective content budget was 199. `hc read` showed the first screen row as `live | working | T3 run 1: running`, not `T3 · UTF8 boundary header`: the additional physical row scrolled the header away. The surrogate body and `END-SENTINEL` were visible below. Core status remained bridge-owned `working`; this is a layout/serialization bug, not control injection.

**Requested fix:** handle unpaired surrogates in the TTY presentation/layout boundary before width measurement, using a representation whose emitted UTF-8 width matches the layout calculation. A reversible printable escape avoids silently deleting or conflating source code units. Preserve ordinary Unicode/grapheme behavior and the unchanged plain/status contracts. Add a regression measuring the UTF-8-serialized row, and confirm the title/body/footer remain in place on an owned terminal surface. Merely asserting `stringWidth` on the original JavaScript row misses this failure.

## Coverage and independent execution

Independent smoke commands used Node **24.22.1**, importing the actual repository modules. They were throwaway probes, not permanent tests or alternate implementations.

| Area | Inspected/exercised result |
| --- | --- |
| Whole-change scope | Read `src/render.js`, `src/terminal.js`, both changed/new test files, `package.json`, the complete lockfile, README/CHANGELOG/AGENTS changes, the goal, research, both plan reviews, and implementation evidence. Also inspected unchanged model/extraction, CLI, launcher, transport, and existing contract tests. No language server is configured. |
| Persistent anchor / prior P2 | `src/terminal.js:79-92,105-120` retains the original offset across automatic relayout; it does not recapture row starts. The specific regression at `test/terminal.test.js:60-84` asserts repeated effective 10→15→10 selection, unrelated replacements, and End/g recovery. A separate extended smoke passed **40 width transitions in eight cycles** through effective widths 15/1/2/7/10, eight fresh same-content snapshots, unrelated partial/completed Markdown replacements, repeated paints, height changes, and follow recovery; `SELECT1234` returned exactly at width 10. The earlier cumulative-drift finding is resolved. |
| Fenced code fidelity | **224 generated cases passed** across backtick/tilde fences, fence lengths, opening indentation 0–3, leading/trailing blank lines, spaces, quoted containers, decomposed accents, emoji/flags/keycaps/CJK, and literal punctuation. Reconstruction retained the intended code body after the established safe-text normalization and structural fence/container removal. R1 concerns first-line container presentation, not code-body whitespace loss. |
| Valid-text cell bounds / row styles | **1,625 rendered rows checked** at widths 1/2/3/4/5/8/10/15/19/39/79 across Markdown, nested structures, literal fallbacks, and Unicode. Width assertions and row-final fixed SGR reset assertions passed for those inputs. Unpaired-surrogate serialization is the distinct failing boundary in R2. No cross-row/item/chrome style-leak finding. |
| Parser/control safety | **195 payload variants passed**: raw, decimal-entity, and hexadecimal-entity forms of C0 and DEL/C1 values, placed in headings, emphasis, link labels/destinations/titles, image fields, HTML, fence labels, and code. After removing only fixed bridge-owned SGR, no forbidden control bytes remained. Source sanitization plus final `run()` sanitization is present; no arbitrary parser style/ANSI passthrough was found. |
| Unsupported content | Exercised tables, raw block/inline HTML, strikethrough, horizontal rules, reference definitions, reference links, footnote-like text, and literal/unknown items. Their content remained inspectable in the sampled cases. Raw fallback is implemented in both token traversals. No general unsupported-token-discard finding. |
| Real terminal surface | Owned fixture `t39` displayed readable heading/emphasis/code/link/quote content, preserved literal tool markup, reproduced R1, and kept bridge `working` status through raw/entity attacks. Owned fixture `t3b` reproduced R2. Both used real `ThreadModel`/`TerminalView`, no T3 connection, no identity labels, and `keep:false`. |
| Read-only/plain/status contracts | `transcript`, OSC field construction/deduplication, viewer-only quit, model, transport RPC allowlist, launcher, and CLI paths were inspected. `safeText` moved without changing its CR/tab/control policy. Non-TTY still branches before Markdown presentation and emits complete replacement views. No write RPC, link/network action, media execution, or agent-ownership expansion was introduced. |

The existing full suite **17/17** and source parse checks are accepted as the coordinator/implementation worker's reported gate results, not relabeled as independent runs here. I did not rerun those checks merely to confirm the supplied results. This review instead exercised the uncertain boundaries above, including actual Core screen output. No configured build/typecheck/lint gate exists in the manifest.

Before owned Core launches: `free -m` reported approximately **5,638 MiB available**; heavy-gate status showed the pre-existing browser in slot 0 and slot 1 free. No browser/Electron/emulator or >2 GiB command was launched. No real viewer or agent was restarted, interrupted, or resized. Both owned terminals received q, finished with **exit 0**, and were removed with `hc rm`. The scratch directory `/tmp/t3-herdr-review-iBSMtt` was removed. No subscriber credentials, scripts, processes, or terminal records were left by this review.

## Documentation and ledger accounting

- D3 and the firm viewport plan correctly supersede the older research row-recapture recipe. The implementation and explicit position regression satisfy that correction; it should not remain an open replan finding.
- The implementation evidence distinguishes deterministic fixture streaming from the separate real read-only subscriber, reports actual Core screens rather than only ANSI capture, and explicitly limits the long-message timing and GUI claims. I did not independently repeat its read-only live subscription, --once, resizing/tiny-height matrix, or long-message benchmark; those remain attributed implementation evidence.
- README and CHANGELOG describe the intended bounded scope and correctly disclose no GUI visual acceptance, no hot reload, parser CPU risk, and full-history memory scaling. The nesting and bounded-layout claims are not complete until R1/R2 are corrected; do not close AC 1/2 solely from the green suite.
- At the final ledger read, W2 was done, W3 active, and W4 todo. That is an implementation checkpoint, not final acceptance. The coordinator must record R1/R2 as Fix, account for the corrective round, link this review, obtain a clean independent re-review, and run final-tree gates after the last correction. W3/W4 cannot be closed on this verdict.
- F3 still says its implementation regression remains required in W2, although that regression now exists. Update the final accounting to cite the test/evidence and D3 closure; this is bookkeeping within W4, not an additional product defect or a request to edit the ledger during review.

## Acceptance status and remaining risks

- **AC 1:** common Markdown presentation demonstrated; **not accepted** because R1 loses nested structure/numbering.
- **AC 2:** code fidelity, ordinary Unicode, streaming and persistent anchoring demonstrated; **not accepted** because R1/R2 remain.
- **AC 3:** no control-injection, write-path, plain/status-contract regression found in inspection and exercised cases.
- **AC 4:** documentation and substantial real runtime evidence exist; corrective regressions, terminal confirmation, and final-tree gates remain required.
- **AC 5:** **not converged**; R1/R2 are open Fix findings.

Explicit non-goals remain non-findings: rich table/HTML/math/Mermaid/image rendering, syntax highlighting, clickable/network link actions, GUI redesign/adoption proof, and exact source mapping through arbitrary selected-content rewrites. Synchronous pathological-parser cost and full-history memory scaling remain documented, unbounded risks; this review did not benchmark them. Core text-screen inspection is not desktop GUI font/color verification.

Only this review artifact was persisted. No implementation, test, ledger, commit, or delegation changes were made.
