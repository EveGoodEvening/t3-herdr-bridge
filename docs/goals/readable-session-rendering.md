# Human-readable session rendering

## Control summary
- Choose each next move from repository evidence; delegate exploration, implementation, and independent review. Coordinator owns this ledger, gates, and commits only.
- Scope is the AC below; no silent dropping or weakening. Ask only when a material decision cannot be resolved from evidence (ask-when-material).
- Implement firm reviewed sections only; a single bounded slice may use the proportionality exemption. Implementation and review use different workers.
- Commit each green checkpoint with Conventional Commits; never commit red or unrelated changes; do not push.
- Final gate (verbatim): Reread the ledger. The gate passes only when every AC has verified evidence or a valid recorded blocker or deferral; every dropped, weakened, superseded, or invalidated AC or work item cites its decision-log entry; no decision is open; no finding is open with triage Fix, Replan, or Ask; no plan section is still unknown-until unless its trigger is recorded as blocked; a final whole-change REVIEW-LOOP has converged; and you have rerun the full project gates (build/typecheck, tests, lint as applicable) on the final tree after the last change, and they pass. If any item is still doable now, continue the loop instead. When the gate passes, quote every work item that is not done with its status and reason, commit the final ledger, then stop.

## Acceptance criteria
1. Session `open` renders conversational Markdown more readably in its existing terminal UI: headings, emphasis, lists, quotes, links, and fenced code have legible presentation instead of raw markup where practical.
2. Code content and indentation remain readable; narrow terminals, Unicode, streaming partial Markdown, and resize/scroll do not break terminal layout or lose content.
3. Untrusted conversation/tool content cannot inject terminal control sequences; bridge-owned OSC behavior and read-only T3 subscription remain intact.
4. Document the user-facing behavior and exercise the changed terminal rendering path at runtime, with targeted regression coverage for meaningful boundaries; applicable full project gates pass.
5. Independent whole-change review converges with no unresolved Fix/Replan/Ask findings.

## Plan
- Rendering slice — firm; reviewed @7ea69cc: use Marked tokens, fixed bridge-owned styles, conversational type allowlist, and grapheme-aware cell layout; tool/diff/unknown items remain literal. Follow [research](readable-session-rendering-research.md) sections “Proposed bounded design” and “Precise acceptance boundaries to record before implementation”.
- Viewport/layout — firm; reviewed @7ea69cc: keep persistent `(item ID, logical-line identity, grapheme offset)` viewport state; capture/rebase on user scroll or selected-content rewrite/removal only, never replace the offset with a containing wrapped-row start during automatic paints/reflow/unrelated updates. Preserve unchanged selection through repeated width cycles (10 → 15 → 10 with one body row) and updates below it. Arbitrary rewrites use nearest surviving line/offset. Compact chrome at 1–4 rows; oversized indivisible glyphs use reversible ASCII escapes only at impossible widths, recovering after widening.
- Verification — firm; reviewed @7ea69cc: targeted behavioral regression tests, real owned Core PTY fixture and read-only live subscriber smoke, full npm test, source parse checks, independent whole-change review. Plain/non-TTY output, model, transport, launcher, and CLI remain unchanged. No rich tables, syntax highlighting, GUI, hot reload, media, write RPCs, or network link actions.

## Work items
- W1 research; AC 1–4; done: [persisted research](readable-session-rendering-research.md), baseline 7/7 tests, reproduced Unicode/resize issues, and real owned Core PTY smoke establish constraints.
- W2 impl; AC 1–4; done: [implementation evidence](readable-session-rendering-implementation.md) records 17/17 tests, owned Core PTY streaming/resize/injection/compact-size proof, separate real read-only subscriber, raw `--once`, long-item timing, and cleanup. Coordinator independently ran npm test 17/17 and renderer/terminal parse checks. Independent cleanliness review remains W3.
- W3 review; AC 1–5; active: round 1 R1/R2 corrected and verified in W6; independent whole-change round 2 now reviews original scope plus corrections.
- W4 review; AC 4–5; todo: coordinator final gates and acceptance accounting.
- W5 review; AC 1–4; done: [revised plan review](readable-session-rendering-plan-review-2.md) APPROVED @7ea69cc; initial P2 fully addressed by D3.
- W6 fix; AC 1–4; done: [corrective evidence](readable-session-rendering-fix-1.md), failing-before/passing-after regressions, 20/20 full suite, UTF-8 wire-width checks, actual Core nested structures/surrogate-heavy metadata/body, 74 bounded rows over seven resize frames, and escape repaint scrolling. Coordinator full suite 20/20 and all listed parse checks passed; final cleanliness remains W3.

## Decision log
- D1: No existing goal tracker or plan found in root/docs listing; `docs/future-interaction.md` is a separate future interaction document, not this rendering goal. Create this single tracker. Baseline clean at `3834102`; no pre-existing changes to protect. Choose terminal readability within current `open`, not a new GUI or write RPC, because the request concerns the existing viewer.
- D2: Choose Marked token API over a hand-written grammar, markdown-it, or marked-terminal. [Research](readable-session-rendering-research.md) establishes API fit, no transitive runtime packages, post-decode sanitization requirement, and current wrapping defects. Keep code/tool text literal and plain output unchanged. Accept nearest-survivor anchoring only for arbitrary selected-content rewrites; unchanged selected content must remain anchored. Use reversible escapes for physically unrenderable graphemes at exceptional widths. These clarify AC 2 without weakening it. Because layout, safety, and viewport are coupled, obtain independent PLAN-REVIEW despite a single implementation slice.
- D3 (Replan; supersedes D2's incomplete anchor recipe only): [PLAN-REVIEW P2](readable-session-rendering-plan-review.md) shows recapturing wrapped-row starts permits cumulative drift. Plan diff: persistent anchor through automatic relayout, explicit repeated-width-cycle position regression. W2 keeps the same scope with this requirement; no work item is dropped or superseded. Owned code: none exists to remove, rewrite, or revert; retain research and plan artifacts as evidence. Other plan sections unchanged and approved by first review; re-review the changed viewport requirement before implementation.
- D4: Accept both independent round-1 findings as in-scope Fix, not Replan: they violate existing nesting and bounded-layout AC rather than contradict the design. No discarded findings. Keep the current implementation and correct prefix composition and TTY ill-formed Unicode handling; no AC/work item removed or weakened. Known behavioral defects mean no code checkpoint commit until corrected.

## Findings and open questions
- F1: Numeric entities may decode to controls; Fix, implemented and verified: final token sanitization plus formatted-path injection regression (17/17 full suite); independent review pending W3.
- F2: Current wrapper splits graphemes/normalizes code and bottom-offset reflow drifts; Fix, implemented and verified: grapheme layout, persistent content anchor, repeated resize regressions and actual Core screens; independent review pending W3.
- F3: PLAN-REVIEW P2 cumulative reflow drift; Replan, closed: D3 approved @7ea69cc; position regression and independent 40-transition smoke in review round 1 verify closure.
- No user decision needed. Desktop GUI font/color appearance remains outside terminal smoke evidence; final report must state this limit.
- F4 / R1: First nested block prefix overwritten; Fix, corrected and verified in W6: ordered start 5/quote/code plus wrapping retained; pending independent closure in W3 round 2.
- F5 / R2: Unpaired-surrogate UTF-8 width mismatch; Fix, corrected and verified in W6: reversible TTY-only escapes before width measurement, valid pairs preserved, UTF-8 regression and actual Core frames; pending independent closure in W3 round 2. Plain/status unchanged.

## Iteration log
- I1: Choose focused delegated research before implementation; reject speculative renderer/dependency selection. Renderer constraints or broad interface changes would trigger a larger reviewed plan.
- I2: Choose independent PLAN-REVIEW of evidence-backed bounded design; reject immediate implementation because safety/layout are coupled. A feasibility or scope defect will revise the plan before code.
- I3: Choose narrow REPLAN and independent re-review of persistent anchor requirement; reject row-start recapture. No code exists to unwind; implementation remains gated until approval.
- I4: Revised PLAN-REVIEW approved; choose one implementation worker for coupled renderer/viewport slice, then coordinator gates and a different whole-change reviewer. No broader framework or GUI work.
- I5: Implementation and coordinator gates green (17/17, renderer/terminal parse checks); choose independent whole-change review before declaring clean/committing code. Review includes untracked render module/tests, safety, code fidelity, layout, docs, and acceptance accounting. Actual Core screen evidence is linked, not treated as desktop GUI proof.
- I6: Independent review reproduced two P2 defects (nested first-block structure and UTF-8 surrogate width mismatch), while validating code fidelity, injection safety, persistent anchoring, and fallbacks. Choose bounded corrective worker plus independent whole-change re-review; reject cosmetic expansions and premature acceptance.
- I7: Corrective implementation/runtime evidence and coordinator gates green (20/20, eight source/test parse checks). Commit implemented green checkpoint with review still explicitly pending; choose independent round-2 whole-change review, not self-certification.
