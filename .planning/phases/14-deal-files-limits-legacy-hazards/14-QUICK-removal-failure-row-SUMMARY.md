---
phase: 14-deal-files-limits-legacy-hazards
plan: QUICK-removal-failure-row
subsystem: audit-trail
tags: [deal-files, removeDealFiles, audit-trail, deal-files-remove-failed, audit-admin, upgrade-audit, tdd]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "14-09 removeDealFiles() with the deal-files-removed row recorded before the first unlink and the EBUSY/EPERM busy mapping"
provides:
  - "every deal-file removal failure records deal-files-remove-failed {trigger, code} beside the deal-files-removed row (closes WR-01, SC-14-02)"
  - "a non-busy removal failure stays a real failure (route 500, CLI exit 2) under a path-free message carrying only the plain code"
  - "DEPLOYMENT.md real-host upgrade audit naming every legacy location a pre-Phase-14 build could have written deal files to (SC-14-01 documentation part)"
affects: [14-REVIEW WR-01, 14-SECURITY SC-14-01, 14-SECURITY SC-14-02, DEPLOYMENT.md "Upgrade audit"]

actuals:
  tokens: 4100        # chars/4 over the realized diff (~16,400 changed chars: product + tests + docs)
  tasks: 3            # RED, GREEN, DOCS
  commits: 3          # MEASURED: git rev-list --count d0a8718c..HEAD at SUMMARY write; this SUMMARY's own docs commit follows it
plan_head_before: d0a8718ce54ff50159202d826821071d8168ffda
plan_head_after: e32c91c92db9bef0f45c19a7372c4493a72d60a1

tech-stack:
  added: []
  patterns:
    - "every failure after an audit row that asserts a state change records a failure row beside it (the claim row is never left unqualified)"
    - "an error that crosses the central 500 handler (which logs err.stack) is re-thrown under a fixed path-free message; the original rides on `cause`"

key-files:
  created: []
  modified:
    - "db/dealFiles.js"
    - "scripts/audit-admin.js"
    - "DEPLOYMENT.md"
    - "test/deal-files-store.test.js"
    - "test/deal-files-lifecycle.test.js"

key-decisions:
  - "Non-busy codes (EACCES, ENOTEMPTY, EIO, ...) are NOT folded into the busy 503 class (the review's sketch did); they stay a real failure so the route answers 500 and the operator is not told a permanent fault is retryable. The failure row is what makes the trail honest."
  - "The error is wrapped, not rethrown bare: Node's fs message embeds the absolute store path and the unchanged central handler (server.js, out of scope) logs err.stack, so the only way nothing printed or logged carries a path is a fixed message with the plain code."
  - "CLI exit stays 2 for every failure: scripts/audit-admin.js already defines 2 = 'usage error or a failure' (1 is 'refused'), so no new exit code was introduced."
  - "A code is recorded only when it is a plain token (/^[A-Z][A-Z0-9_]{1,39}$/), else 'UNKNOWN'; a path-shaped code is never written to the trail."

patterns-established:
  - "Failure-row-beside-claim-row for audited destructive operations"

requirements-completed: []

duration: 25min
completed: 2026-10-12
status: complete
---

# Phase 14 Quick Task: Removal-failure audit row Summary

**`removeDealFiles()` now records `deal-files-remove-failed {trigger, code}` for every removal failure (not only EBUSY/EPERM), keeps non-busy failures a real 500 under a path-free message, the audit CLI prints the error code only, and DEPLOYMENT.md names every legacy file location a real host must audit by hand.**

## Root cause

`removeDealFiles()` records `deal-files-removed {count, bytes, trigger}` before `fs.rmSync` (by design: a deal can never lose files without a trail). Its `catch` handled only `EBUSY`/`EPERM` (failure row + `SQLITE_BUSY_FSLOCK` 503) and re-threw anything else bare. For EACCES / EIO / ENOTEMPTY (a Windows delete-pending child) the result was:

1. the trail said "removed N files / B bytes" for a tree still on disk and had no failure row (WR-01, SC-14-02);
2. the route answered the generic 500 while the audit row had already been written, and a retry wrote a second `deal-files-removed` row with nothing between the two;
3. `scripts/audit-admin.js` printed `audit-admin failed: <e.message>`, and Node's fs message embeds the absolute store path and the deal id (`EACCES: ..., rmdir '/.../deals/deal_xxx.files'`); the central 500 handler likewise logs `err.stack`, which starts with that message.

The audit trail is a legal control in this product (real-deal MNPI), so it must not claim a removal that did not happen without a failure row beside it.

## RED (commit `e2a6e37`)

Rows added (all fail on the planned assertion before the fix; the EPERM row passes, pinning the unchanged busy contract):

- `test/deal-files-store.test.js`: EPERM busy contract; EACCES, ENOTEMPTY, EIO (failure row `{trigger, code}`, not `SQLITE_BUSY_FSLOCK`, `code` preserved, message/first stack line/`stack` carry no absolute path, deal id or file name, retry finishes); an error with no code and a path-shaped code both record `UNKNOWN` and echo nothing.
- `test/deal-files-lifecycle.test.js`: delete route (EACCES -> generic 500 body, no `Retry-After`, `[removed, remove-failed]`, no `deal-delete` row, `console.error` capture names no store path/deal id, deal and `<id>.db` stay, retry -> `[removed, remove-failed, removed]`); purge route (500, `[purged, removed, remove-failed]`, rerun = `finishedRemoval`); purge CLI (exit 2, stderr `audit-admin failed: EACCES` only, no path/id/busy text, rerun = `FINISHED-REMOVAL`). The CLI child preload gained one env switch, `P14_RM_FAIL_CODE`, that throws that code for every `.files` removal.

RED output (verbatim excerpts):

```
not ok 12 - removeDealFiles: a non-busy EACCES records deal-files-remove-failed {trigger, code}, ...
  error: Expected values to be strictly deep-equal:
      [ 'deal-files-removed',
    -   'deal-files-remove-failed' ]
not ok 13 - ... ENOTEMPTY ...   (same assertion)
not ok 14 - ... EIO ...         (same assertion)
not ok 15 - ... no usable code ... recorded as UNKNOWN
# store file:     tests 19 / pass 15 / fail 4

not ok 4 - delete: a NON-busy removal failure (EACCES) records deal-files-remove-failed ...
  error: the trail never claims a removal without a failure row beside it
      [ 'deal-files-removed',
    -   'deal-files-remove-failed' ]
not ok 9 - purge (route, EACCES): ...
      [ 'audit-partition-purged', 'deal-files-removed',
    -   'deal-files-remove-failed' ]
not ok 10 - purge (CLI, EACCES): ...
  error: 'a fixed message: the code only'
  actual: audit-admin failed: EACCES: simulated failure, rmdir '/var/folders/.../gsd-deal-files-lifecycle-4FN8qI/deals/deal_dflcx63d9a610.files'
# lifecycle file: tests 13 / pass 10 / fail 3
```

The last line is the path leak the review described, reproduced.

## GREEN (commit `7af8564`)

`db/dealFiles.js`:

```diff
-    if (e && (e.code === 'EBUSY' || e.code === 'EPERM')) {
-      recordEvent({ action: 'deal-files-remove-failed', after: { trigger, code: e.code } });
-      const busy = new Error(`... held open by another process (${e.code})`);
+    const code = e && typeof e.code === 'string' && /^[A-Z][A-Z0-9_]{1,39}$/.test(e.code) ? e.code : 'UNKNOWN';
+    recordEvent({ action: 'deal-files-remove-failed', after: { trigger, code } });
+    if (code === 'EBUSY' || code === 'EPERM') {
+      const busy = new Error(`... held open by another process (${code})`);
       busy.code = 'SQLITE_BUSY_FSLOCK';
       busy.cause = e;
       throw busy;
     }
-    throw e;
+    const failure = new Error(`db/dealFiles.js: removeDealFiles() could not remove the deal file store (${code})`);
+    if (code !== 'UNKNOWN') failure.code = code;
+    failure.cause = e;
+    throw failure;
```

The EBUSY/EPERM branch is byte-for-byte the same message, code, cause and recorded row. Purge/delete ordering is untouched (the change is inside the existing `catch`).

`scripts/audit-admin.js`: the generic failure line is now `audit-admin failed: ${failureDetail(e)}`, where `failureDetail` returns the plain code or the fixed text `unexpected error (no detail is printed)`; `e.message` is never printed. The busy (`SQLITE_BUSY_FSLOCK`, `SQLITE_BUSY*`) messages and exit code 2 are unchanged. Header comment documents the new case.

## DOCS (commit `e32c91c`, SC-14-01)

`DEPLOYMENT.md`, directly after the existing "Upgrade audit" paragraph (left untouched): a new "Upgrade audit for a real-deal host" paragraph naming `public/sent_emails/` (keeping the tracked showcase e-mail `comm_1783454326531.html`), `public/uploads/`, and `<MA_DATA_DIR>/slides/` (default `data/real/slides/`, or `MA_SLIDES_UPLOAD_DIR`, plus any `public/uploads/slides/` left over), and stating plainly that a purge and a deal delete remove only `<dealId>.files/`, so those folders must be audited and cleaned by hand on any real host that ran an earlier build. No migration was invented.

## Verification

- Targeted: `node --test test/deal-files-store.test.js test/deal-files-lifecycle.test.js` -> 32 tests / 32 pass.
- `node --test test/deployment-role-matrix.test.js test/deal-files-lifecycle.test.js test/deal-files-store.test.js test/legacy-hazards.test.js` -> 46 tests / 46 pass / 0 fail.
- Full suite (once, after all three commits): **1893 tests / 1888 pass / 0 fail / 5 skipped** (baseline on this base: 1885 / 1880 / 0 / 5; +8 new rows, all passing; no load flakes occurred).
- `git status --porcelain -- data public` empty; `git status --short` clean after the docs commit.

## Deviations from Plan

None - plan executed as written. Two judgement calls inside the plan's latitude, recorded as key-decisions: the non-busy error is wrapped (not rethrown bare) because the central handler logs `err.stack`; and the CLI keeps exit 2 because the file already defines 2 for "a failure".

## Closes

| ID | Source | Status |
|---|---|---|
| WR-01 (Medium) | 14-REVIEW.md | closed: failure row for every code; non-busy stays 500; no path in message |
| SC-14-02 (Low) | 14-SECURITY.md | closed: `deal-files-remove-failed {trigger, code}` for every error code |
| SC-14-01 (Low) | 14-SECURITY.md | documentation part closed (operator upgrade note); a one-time migration was deliberately not built |

T-14-91 ("files removed without a record") moves from "CLOSED, partial: see SC-14-02" to fully closed.

## Known limits

- Windows ENOTEMPTY / delete-pending and a real EACCES store dir are simulated by a patched `fs.rmSync`, as for the EBUSY rows; not exercised live on Windows (carry-in #1).
- If `recordEvent` itself throws while recording the failure row (a busy audit.db), that error propagates instead of the removal error; the caller answers the retryable busy 503 and the retry re-attempts the removal. Same behaviour as the pre-existing EBUSY path.

## Known Stubs

None.

## Threat Flags

None - no new endpoint, auth path, file-access pattern or schema; the change narrows what an error can disclose.

## Self-Check: PASSED

- FOUND: db/dealFiles.js, scripts/audit-admin.js, DEPLOYMENT.md, test/deal-files-store.test.js, test/deal-files-lifecycle.test.js
- FOUND commits: e2a6e37 (RED), 7af8564 (GREEN), e32c91c (DOCS)
