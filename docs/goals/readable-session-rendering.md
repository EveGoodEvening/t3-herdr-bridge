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
- Scope discovery — firm; unreviewed: inspect existing renderer and artifacts, persist recommendation and evidence before deciding implementation shape.
- Rendering slice — tentative; unreviewed: prefer a bounded terminal-only improvement, preserving subscriber architecture; exact design awaits discovery. Single-slice proportionality exemption is expected but not yet asserted.
- Verification — firm; unreviewed: terminal runtime smoke, existing full gates, independent review; no real-agent restart or interruption.

## Work items
- W1 research; AC 1–4; active: discover renderer constraints and recommend a bounded implementation, persist findings.
- W2 impl; AC 1–4; todo: implement chosen terminal presentation, documentation, and runtime/regression evidence.
- W3 review; AC 1–5; todo: independent whole-change review and any corrective rounds.
- W4 review; AC 4–5; todo: coordinator final gates and acceptance accounting.

## Decision log
- D1: No existing goal tracker or plan found in root/docs listing; `docs/future-interaction.md` is a separate future interaction document, not this rendering goal. Create this single tracker. Baseline clean at `3834102`; no pre-existing changes to protect. Choose terminal readability within current `open`, not a new GUI or write RPC, because the request concerns the existing viewer.

## Findings and open questions
- Rendering implementation and available gates: awaiting W1; no user decision currently needed.

## Iteration log
- I1: Choose focused delegated research before implementation; reject speculative renderer/dependency selection. Renderer constraints or broad interface changes would trigger a larger reviewed plan.
