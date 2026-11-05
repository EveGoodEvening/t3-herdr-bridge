# Changelog

## Unreleased

- Render conversational Markdown with fixed terminal styles, visible link targets, lists/quotes, and whitespace-preserving fenced code; keep tools/diffs/unknown items and plain transcripts literal.
- Replace Unicode-normalizing wrapping with grapheme/cell layout, reversible escapes for impossible-width glyphs and lone UTF-16 surrogates at the TTY boundary, compact tiny-terminal chrome, and persistent content anchors across streaming and repeated resize.
- Sanitize parser-decoded fields before styling; retain bridge-owned status OSC, read-only subscription, viewer-only quit, and current-item/current-width caches.
- Verify renderer regressions, owned Core PTY streaming/history/resize/injection, and a newly owned real read-only subscriber. No desktop GUI visual claim.
- Preserve first nested list/quote/code prefixes and hanging continuations; measure lone-surrogate escapes before UTF-8 output so body and metadata cannot overflow the frame. Plain transcripts and status encoding remain unchanged.

## 0.1.0 — 2026-11-05

- Add read-only T3 thread discovery and terminal transcript viewing over orchestration protocol 2.
- Add herdr Core launcher with environment/thread identity labels, OSC 7501 status and live viewer reuse; refuse stale recovered shells instead of pretending they are viewers.
- Support sequence-based reconnect, server snapshot fallback, message replacement, local history scrolling and safe terminal output.
- Use read-scoped, temporary local credentials and explicit remote token files; do not expose prompt, interrupt or approval actions.
- Record future interactive control design, including explicit authorization, concurrent-client conflicts, request identities and uncertain-delivery handling.
- Verify seven behavior tests, real T3 reconnect through an owned loopback proxy, Core working/done states, live transcript, scroll anchoring, duplicate-open reuse, stale-shell refusal and viewer-only quit. Desktop GUI visual verification remains unavailable in this run.
