---
status: testing
phase: 13-content-safety
source: [13-VERIFICATION.md]
started: 2026-10-12T05:16:04Z
updated: 2026-10-12T05:16:04Z
---

## Current Test

number: 1
name: W-2 — frame-ancestors 'self' vs the PRD's literal 'none'
expected: |
  Confirm the shipped `frame-ancestors 'self'` (not the PRD's literal `'none'`). The code justifies it:
  `public/overview.html:63` frames its own deck, and `'none'` would break same-origin framing of the overview deck,
  deck slides and the playbook PDF. The 2026-10-11 PRD addendum already records `'self'` as the locked value.
awaiting: user response

## Tests

### 1. W-2 — frame-ancestors 'self' vs 'none' (D-13-03 / PD-8)
expected: User confirms `'self'` is the intended value.
result: [pending]

### 2. W-3 — post-logout localStorage marker (acceptance 5 / SAFE-07)
expected: |
  After logout, localStorage holds the language key AND the single data-free legacy-cleanup marker
  `ma.legacyCleanup.v1 = '1'` (written by the once-per-browser clean-up on the login page since CR3-03).
  D-13-06(c) / PRD ~line 78 sanction the flag; acceptance 5 (PRD ~line 106) literally says "language keys only".
  The harness allow-list is exactly that one key with value '1' (negative control proves any other key still fails).
  User chooses: ACCEPT the marker reading, or require language-only (then the fix is product-side and the harness
  change in 13-QUICK-runner-drift is reverted).
result: [pending]

### 3. G-4 — evidence directory size
expected: |
  `.planning/phases/13-content-safety/evidence/` is ~2,300 KB against plan 13-14's 1,500 KB cap (was 1,668 KB at 13-14;
  gap-closure evidence added the rest). Not product-affecting; nothing may be deleted by the plan. User chooses:
  raise the cap, or prune/compress old per-scenario JPEGs.
result: [pending]

### 4. SC-10 — v2.1.0 is still the public "Latest" release and contains F-1 + CR3-02
expected: |
  Decide how to handle the older public release: publish an advisory / release-notes edit for v2.1.0 naming F-1 and
  CR3-02 and the upgrade path, or ship a patched stable release. Also decide whether .planning/ belongs in the public
  repo (v2.1.0's source archive carries 226 .planning files incl. security write-ups).
result: [pending]

### 5. Acceptance 6 — whole-run browser attestation on a single final tree
expected: |
  Enforce 890/0 is on 8bcaf49; report-only 890/0 overlapped Phase 14 merges; the Phase 10 runner was re-proven for the two
  failing scenarios only after G-3 (authzRoleMatrix@real 230/0, demoShowcaseUnchanged@dev 135/0). A complete Phase 10 +
  Phase 13 runner pass on one stable tree is still needed (planned inside 14-10's evidence plan).
result: [pending]

### 6. Residual — multi-thread Transformers.js under the strict policy
expected: Acknowledge as documented residual (unexercised by design; rollback is CSP_MODE=report-only).
result: [pending]

## Summary

total: 6
passed: 0
issues: 0
pending: 6
skipped: 0
blocked: 0

## Gaps

(none recorded by the verifier — status human_needed, 0 failed must-haves)
