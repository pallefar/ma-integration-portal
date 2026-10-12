---
phase: 13-content-safety
review: 13-REVIEW.md (final-state re-review, diff 2b5a7e4..d25bcfc, depth standard, 62 files)
recorded: 2026-10-12
counts: {critical: 0, high: 0, medium: 0, low: 5, info: 6}
advisory: true   # never blocks phase completion; this ledger records what happened to each finding
---

# Phase 13 — code-review disposition

Every prior HIGH/MEDIUM finding (CR-A01, WR-A01, CR-B01, WR-B01, F-1, CR3-02/03/04, T-13-13) was re-verified **closed** in the
shipped code by this review — see `13-REVIEW.md` "Prior findings". The 11 findings below are NEW and all Low/Info. None is
fixed in this phase's close-out; each stays `open` with the owner noted. The orchestrator did not triage severity.

| ID | Sev | Finding | Disposition | Suggested owner / note |
|----|-----|---------|-------------|------------------------|
| WR-01 | Low | Sanitizer nesting cap does not bound `<p><li>` alternation (depth estimate 0); only `HTML_MAX` bounds it | open | Hardening backlog; Phase 20 (runtime hardening). Not exploitable beyond a parse-cost bound. |
| WR-02 | Low | Windows path-alias guard omits reserved device names (`CON`, `NUL`, `AUX`, `COM1`) | open | Phase 14 static-mount / path-canonical work (SAFE-04); not reproducible on this macOS host. |
| WR-03 | Low | MNPI-bearing non-`/api` responses cacheable (`/sent_emails/*` `no-cache`, `/uploads/*` `public, max-age=30d`) | open | **Phase 14 scope** (SAFE-04 legacy `/sent_emails` + `/uploads` mounts) — confirm at 14-03/14-05 merge. |
| WR-04 | Low | Slide delete irreversible; reference check sees one store (documented cross-deal residual) | open | Accepted residual; revisit with Phase 14 per-deal slide store (14-04). |
| WR-05 | Low | Wall-clock `< 100 ms` sanitizer assertions flake under load (5 fix summaries record it) | open | Test hygiene; do not edit in an evidence plan (13-14 is frozen). Candidate quick task. |
| IN-01 | Info | Stale CSP comment `server.js:209-213` states the opposite of the shipped policy | open | Comment-only fix; next server.js touch. |
| IN-02 | Info | `CSP_MODE=report-only` rollback only `console.log`s in real mode | open | Phase 20. |
| IN-03 | Info | Slide `url` has no scheme rule; bare `window.open` fallback in `admin-cms.js` | open | Phase 14 slide plans (14-04) — confirm. |
| IN-04 | Info | Developer OS username remains in tracked `db.json`, `data/ma-portal.db`, `.planning/` of a PUBLIC repo | open | **Needs user decision** (same repo-publicity question as SC-10 in 13-SECURITY.md). |
| IN-05 | Info | `package.json` scripts / `release-smoke.yml` header describe files excluded from the shipped bundle | open | Release hygiene; fix in the rc.2 release commit if cheap. |
| IN-06 | Info | Minor correctness notes on new code | open | No action required to ship. |
