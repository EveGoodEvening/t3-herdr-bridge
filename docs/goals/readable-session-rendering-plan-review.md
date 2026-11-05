# Independent plan review: readable session rendering

Base HEAD: `eda5060b820474722e2fa89c5e782cf70cdf3d0d`. Reviewed the supplied working-tree goal/research documents, relevant source, tests, and manifests.

**Verdict: REPLAN — one P2 finding before approving the viewport section.** The remaining bounded rendering, safety, dependency, and verification design is sufficient for the stated AC. This is plan review, not implementation acceptance.

## Ranked finding

### P2 — Preserve the content anchor across successive reflows (AC 2)

Locations: `readable-session-rendering-research.md:82-83,141`; `readable-session-rendering.md:19`.

The recipe captures the first displayed row before relayout but does not require retaining the original grapheme offset after resolving it into a differently wrapped row. The proposed regression checks only logical-line identity. Together these permit cumulative drift within one long, unchanged logical line.

[INFERENCE: plan-level counterexample, not an executed runtime result.] For a hard-wrapped ASCII line at effective width 10, select the row starting at offset 20. Widening to 15 places that offset in the row starting at 15. Recapturing that displayed row replaces the anchor with 15; shrinking to 10 then selects the row starting at 10. Logical-line identity still matches, but a one-body-row viewport no longer shows the original grapheme at 20. Include enough surrounding history that clamping is not involved.

**Required plan change:** make `(item ID, logical-line identity, grapheme offset)` persistent viewport state. Capture/rebase it on user scrolling; automatic layout, paints, or unrelated replacements must resolve from it without replacing it with the containing row's earlier start. Rebase when the anchored content is rewritten/removed according to the existing nearest-survivor rule. Keep follow mode separate. No source-map plugin is needed.

**Required regression:** select a unique position midway through one long literal/code line, use a one-body-row viewport, and cycle effective widths 10 → 15 → 10 repeatedly, including an update to another item. Assert the originally selected position remains visible in the first body row and returns to the same selection at the original width—not merely the same logical-line ID. Retain End/g follow recovery coverage.

## Other checks

- **AC 1 / fidelity:** supported conversational syntax, positive item-type allowlist, literal tool/diff/unknown fallback, raw fenced-body spacing, partial fences, and per-item parser isolation cover the requested behavior. Grapheme layout, compact chrome, and reversible impossible-width escapes preserve the stated AC 2 boundary; arbitrary structural rewrites explicitly use nearest-survivor selection.
- **AC 3 / security:** post-decode `safeText` on every emitted untrusted field, fixed bridge-owned style roles, independent row resets, visible non-actionable links, and unchanged OSC/status ownership preserve the terminal-control boundary. Keeping `src/transport.js:64-67` unchanged preserves the read-RPC allowlist. No broader security subsystem is required.
- **Dependency / Node:** [Marked 18.1.3 registry metadata](https://registry.npmjs.org/marked/18.1.3) independently confirms ESM, Node >=20, and no runtime dependencies, compatible with this project's >=22 contract. Direct locked `string-width` 8.3.0 also requires >=20 (`package-lock.json:66-77`). Replacing the Unicode-normalizing wrapper rather than layering over it is appropriate.
- **Boundedness:** current-item/current-width caching, replacement invalidation, removed-ID pruning, and unchanged paint cadence avoid an accumulating revision/width cache. Existing full-history scaling and unmeasured pathological parser cost remain explicit limitations; the planned realistic-long-item smoke and observed-stall replan trigger are proportionate. No silent truncation or speculative worker framework is warranted.
- **AC 4 / verification:** proposed tests cover observable formatting, code reconstruction, entity-generated controls, streaming replacement, snapshots, tiny dimensions, and unchanged plain output. Full `npm test` plus source parse checks match the configured gates; no build/lint/typecheck script exists. Owned Core fixture/attach resizing and a separately owned read-only live subscriber exercise the actual surface without restarting agents or touching existing panes. Old-viewer reuse and the unverified desktop GUI appearance are correctly disclosed.
- **AC 5:** independent whole-change review and final-tree gates remain required; this review does not satisfy them.

Verification performed here: static source/document review and registry metadata read only. No tests, target runtime, Core/T3 subscriber, PTY, or browser launched. No implementation, ledger, or commit changes.
