---
status: testing
phase: 14-deal-files-limits-legacy-hazards
source: [14-VERIFICATION.md]
started: 2026-10-12T11:18:20Z
updated: 2026-10-12T11:18:20Z
---

## Current Test

number: 1
name: Portable IMO App Package card removal (D-14-08 a)
expected: |
  The "Portable IMO App Package" card (the whole-tree zip download) is gone from the admin console in EVERY mode, including
  the logged-in demo build. This is the one visible change in a demo build. Default PROCEED; reversible via commit d74fc9b.
awaiting: user response

## Tests

### 1. Portable-card removal visible in the demo build (D-14-08 a)
expected: User accepts the card is gone everywhere (the route is a 404 tombstone in every mode).
result: [pending]

### 2. Whole-run browser attestation on one final tree
expected: |
  Complete Phase 13 runner (enforce + report-only) and complete Phase 10 runner on the same stable tree. Enforce was
  899 PASS / 0 FAIL on d0a8718 (EXIT=0); report-only and the Phase 10 runner were running when this file was written -
  the orchestrator will record their verdict lines in 14-VALIDATION.md / the final report.
result: [pending]

### 3. Evidence directory size (G-2)
expected: Phase 14 evidence is ~3,668 KB against the plan's 2,500 KB cap (3,140 KB before 14-10: 14-08 2,512 KB, 14-02 600 KB). Documentation only. User chooses: raise the cap, or compress/prune full-page JPEGs.
result: [pending]

### 4. Windows live smoke
expected: Every Windows spelling / EBUSY row is simulated on darwin and the four Windows-only live rows are skipped. Needs the windows-latest release-smoke run (owner phase 21/23).
result: [pending]

### 5. Phase 13 carry-ins (W-2 frame-ancestors; W-3 logout marker) and the thin perf margin
expected: See 13-UAT.md items 1-2. Load-40 p99 measured 96.2 ms against a 100 ms budget on a quiet host - re-measure on the target host.
result: [pending]

### 6. SC-14-01 upgrade handling for any real deal that ran on rc.1
expected: |
  Files written by an earlier real-mode build live under public/sent_emails, public/uploads and <MA_DATA_DIR>/slides and are
  NOT removed by purge or deal delete. Confirm whether any real deal has run on rc.1 (if yes, audit/remove by hand; if no,
  accept the DEPLOYMENT upgrade note).
result: [pending]

## Summary

total: 6
passed: 0
issues: 0
pending: 6
skipped: 0
blocked: 0

## Gaps

(none recorded by the verifier - status human_needed, 0 failed must-haves)
