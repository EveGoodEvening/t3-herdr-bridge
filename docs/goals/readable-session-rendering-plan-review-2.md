# Independent revised plan review: readable session rendering

Reviewed HEAD: `7ea69cc`.

**Verdict: APPROVED — the firm plan closes the earlier P2 cumulative-anchor-drift finding.** No remaining Fix/Replan/Ask finding within this bounded correction review. This approves the plan, not an implementation or completed verification.

## Scope and evidence

Read `readable-session-rendering.md`, `readable-session-rendering-plan-review.md`, and the directly relevant research anchor/layout and regression requirements. Review is limited to persistent anchoring, the requested regression, and direct contradictions. The earlier review's approval of the other plan sections stands; those sections were not independently re-audited here.

## Correction assessment

- **Persistent selection:** `readable-session-rendering.md:19` explicitly makes `(item ID, logical-line identity, grapheme offset)` persistent viewport state. Capture/rebase is restricted to user scrolling or selected-content rewrite/removal. Automatic paints, reflow, and unrelated updates must not replace the offset with the containing wrapped-row start. This directly excludes the earlier drift mechanism.
- **Regression requirement:** that same plan entry requires unchanged selection through repeated effective-width cycles `10 → 15 → 10` with one body row and updates below the selection. D3 (`:32`) explicitly calls for a repeated-width-cycle position regression; the verification section (`:20`) requires targeted behavioral regression tests. Together these require testing position stability, not merely logical-line identity.
- **Retained boundaries:** selected-content rewrites/removals still use nearest-surviving line/offset rather than promising exact source mapping. Separate follow mode and End/g recovery remain required by research `:82,101,141` and the earlier review `:17-19`; the correction does not remove them.

[INFERENCE: static plan-level reasoning, not a runtime result.] With an unchanged hard-wrapped line and anchor offset 20, width 15 may display the containing row starting at 15, but the stored offset must remain 20. Returning to width 10 therefore resolves to the row starting at 20, not 10. Further cycles and unrelated updates resolve from the same stored tuple and cannot accumulate row-start drift.

## Direct-contradiction check

Research `:82` still describes capturing before relayout, and `:141` states only a same-logical-line assertion. These are the exact incomplete recipe and weaker coverage identified by the first review. D3 explicitly supersedes the incomplete anchor recipe and adds the position regression; the firm viewport plan supplies the stricter invariant and cycle scenario. Read together, the revised plan overrides those older research details rather than permitting row-start recapture or line-ID-only verification. No additional replan is required.

## Implementation acceptance still owed

The eventual regression must select a unique interior position in a long unchanged literal/code line, with enough surrounding history to avoid clamping. In a one-body-row viewport, repeat `10 → 15 → 10`, include an unrelated item update, and assert the original position remains visible in the first body row and returns to the same selection at width 10. Merely preserving the logical-line ID does not satisfy this approved requirement. Retain the existing End/g follow-recovery requirement.

These are future implementation checks, not claims that tests already exist or pass. Whole-change review and final implementation gates remain outstanding.

## Verification and changes

Static document review only; `git rev-parse --short HEAD` returned `7ea69cc`. No tests, target runtime, PTY, subscriber, browser, or delegation run. Created only this review artifact; no implementation, ledger, or commit changes.
