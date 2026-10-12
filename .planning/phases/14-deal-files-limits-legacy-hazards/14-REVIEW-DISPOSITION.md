---
phase: 14-deal-files-limits-legacy-hazards
review: 14-REVIEW.md (diff d25bcfc..d0a8718, depth standard, 18 shipped files)
recorded: 2026-10-12
counts: {critical: 0, high: 0, medium: 1, low: 3, info: 5}
advisory: true   # never blocks phase completion; records what happened to each finding
---

# Phase 14 - code-review disposition

No Critical or High findings; no test that would still pass with its fix reverted. The orchestrator did not re-triage severity.

| ID | Sev | Finding | Disposition | Owner / note |
|----|-----|---------|-------------|--------------|
| WR-01 | Medium | `removeDealFiles` records "removed" before unlinking but writes a failure row only for EBUSY/EPERM; other errors leave a false trail + bare 500; CLI can print an absolute path. **Also found independently by the security audit as SC-14-02.** | **in progress** | Quick task `14-QUICK-removal-failure-row` (RED/GREEN) - fixes WR-01, SC-14-02 and the SC-14-01 doc note before the next build. |
| WR-02 | Low | Admin Projects panel not gated by `customLane`; "Switch to" shows a false "Switched" toast on the 403 | open | Demo-lane UI polish; next admin console touch. No data impact (server refuses). |
| WR-03 | Low | `POST /api/slides` upsert that changes `url` orphans the old deal file (quota + readable by deal members until deal delete) | open | Phase 17/20 sweep; same family as SC-14-05. |
| WR-04 | Low | Deal-lane media records carry no display name -> blank rows in the admin media list | open | Cosmetic; D-14-04 chose no original names by design - needs a UI label (e.g. the minted id/date). |
| IN-01 | Info | Quota enforced with `libraryBytes()`; `kindBytes()` is dead in production | open | Cleanup. |
| IN-02 | Info | Stale `download-zip` references (`server.js:1331`, `.gitignore`, `.claude/CLAUDE.md`) | open | Comment/doc cleanup; `.claude/CLAUDE.md` is user-managed - flagged in 14-09 summary. |
| IN-03 | Info | Publish path does not fsync the directory; no sweep of stale temp files | open | Phase 20 (runtime hardening). |
| IN-04 | Info | Unmapped body-parser errors (e.g. `request.aborted`) still log a stack and answer 500 | open | Phase 20. |
| IN-05 | Info | Design notes for the Phase 18/20 hand-off (deal delete order; comms have no quota; static-guard test writes a symlink into the real `public/`) | open | Hand-off notes. |
