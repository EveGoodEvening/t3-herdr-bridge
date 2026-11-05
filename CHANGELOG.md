# Changelog

## 0.1.0 — 2026-11-05

- Add read-only T3 thread discovery and terminal transcript viewing over orchestration protocol 2.
- Add herdr Core launcher with environment/thread identity labels, OSC 7501 status and live viewer reuse; refuse stale recovered shells instead of pretending they are viewers.
- Support sequence-based reconnect, server snapshot fallback, message replacement, local history scrolling and safe terminal output.
- Use read-scoped, temporary local credentials and explicit remote token files; do not expose prompt, interrupt or approval actions.
- Record future interactive control design, including explicit authorization, concurrent-client conflicts, request identities and uncertain-delivery handling.
- Verify seven behavior tests, real T3 reconnect through an owned loopback proxy, Core working/done states, live transcript, scroll anchoring, duplicate-open reuse, stale-shell refusal and viewer-only quit. Desktop GUI visual verification remains unavailable in this run.
