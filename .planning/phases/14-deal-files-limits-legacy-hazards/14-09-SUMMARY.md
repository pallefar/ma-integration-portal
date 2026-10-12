---
phase: 14-deal-files-limits-legacy-hazards
plan: 09
subsystem: deal-files / end-of-life (DATA-04 purge path) / operator documentation
tags: [security, deal-files, purge, deal-delete, audit-lifecycle, cli, deployment-docs, tracer, SAFE-04]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "14-01 db/dealFiles.js removeDealFiles (event first, counts only, EBUSY -> SQLITE_BUSY_FSLOCK), 14-03/14-04 media + slide deal lanes, 14-05 static guard, 14-06 body limits, 14-07 unmount table + download-zip removal, 14-08 customLane client gating"
  - phase: 12-scale-integrity
    provides: "auditLifecycle.purgePartition, scripts/audit-admin.js, app.auditClock seam, route = CLI rule (12-12)"
provides:
  - "DELETE /api/admin/deals/:id removes <id>.files/ between releaseSessionsForDeal and controlStore.deleteDeal; deal-files-removed {count, bytes, trigger:'deal-delete'} recorded before the first unlink and before deal-delete"
  - "purgePartition removes <id>.files/ after the partition file is gone (trigger 'audit-purge'); the purged result carries files {count, bytes}"
  - "distinct purgePartition outcome 'finished-removal' (trigger 'rerun-finish'): route 200 {success, purged:false, finishedRemoval:true, files}, CLI exit 0 FINISHED-REMOVAL line; a rerun with nothing left stays the no-partition refusal"
  - "scripts/audit-admin.js: PURGED line appends files=/bytes=; file-lock busy message (exit 2)"
  - "DEPLOYMENT.md: the single Phase 14 documentation pass (Deal files, Request body limits, Real-deal mode: what is not mounted, audit-trail steps 5/6, Windows, slides/media/known limitations corrected)"
  - "test/deal-files-lifecycle.test.js (10 tests): delete + purge + rerun + EBUSY + route = CLI proof"
affects: [14-10]

plan_head_before: 69d4c0274f3790dac05664b9e9e7b2618704daa5
plan_head_after: f04bf08e7917fdf3a02197f4426f54a6da8f49ad

actuals:
  tokens: 14300     # chars/4 over the added lines of the realized diff (57,106 chars, code + tests + DEPLOYMENT.md)
  tasks: 3
  commits: 6        # MEASURED: git rev-list --count 69d4c02..f04bf08 (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "removal lives inside the one function both the route and the CLI call (route = CLI by construction)"
    - "event-first removal with a recorder injected by each caller (db/auditLifecycle.js still never requires auditHook)"
    - "preload-injected clock shift and EBUSY-once for a real CLI child (written into the temp dir by the test)"

key-files:
  created:
    - test/deal-files-lifecycle.test.js
  modified:
    - db/auditLifecycle.js
    - server.js
    - scripts/audit-admin.js
    - DEPLOYMENT.md

key-decisions:
  - "PD-23 followed literally: removeDealFiles runs inside purgePartition (after purgePartitionFile, before the return) and, on a no-partition decision with a recorded audit-partition-purged event, FIRST with trigger 'rerun-finish'"
  - "The finished-removal rerun records no audit-partition-purge-refused row (nothing was refused); a rerun that finds nothing to remove falls through to the unchanged refusal and its row"
  - "A busy removal propagates out of purgePartition unchanged (route: central 503; CLI: exit 2) - no try/catch added in server.js, so test/busy-503-contract.test.js stays satisfied"

requirements-completed: [SAFE-04]

coverage:
  - id: E1
    description: "Deal delete removes <id>.files/ before <id>.db; one counts-only deal-files-removed row recorded before any unlink and before deal-delete; a deal with no files dir records no deal-files event"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-lifecycle.test.js#delete (tracer) / #delete: a deal with no files directory"
        status: pass
    human_judgment: false
  - id: E2
    description: "EBUSY while removing the files -> fixed busy 503 + Retry-After, deal stays registered with <id>.db in place, deal-files-remove-failed recorded, retry completes"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-lifecycle.test.js#delete: EBUSY while removing the files"
        status: pass
    human_judgment: false
  - id: E3
    description: "Purge removes the files inside purgePartition after the partition file, event first; route body carries files; no-op rerun is the unchanged 409 no-partition with no deal-files event; delete afterwards records nothing"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-lifecycle.test.js#purge (route)"
        status: pass
    human_judgment: false
  - id: E4
    description: "Route = CLI: same removal, same event sequence (actions and after keys), CLI PURGED line with files/bytes, second CLI run REFUSED no-partition"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-lifecycle.test.js#purge (CLI)"
        status: pass
    human_judgment: false
  - id: E5
    description: "Failed post-purge removal: 503 busy / exit 2, then the rerun is the distinct finished-removal outcome (route 200 finishedRemoval:true, CLI exit 0 FINISHED-REMOVAL), exactly one rerun-finish event, no refusal row, third run no-partition; route and CLI sequences identical"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-lifecycle.test.js#purge (route, EBUSY once) / #purge (CLI, EBUSY once)"
        status: pass
    human_judgment: false
  - id: E6
    description: "legacy partition, a deal that never had files, and a deal with files but no partition and no recorded purge: no deal-files event, files untouched by a refusal"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-lifecycle.test.js#purge: a deal that never had files, and the legacy partition / #purge: a deal with files but no audit partition"
        status: pass
    human_judgment: false
  - id: E7
    description: "DEPLOYMENT.md documents every Phase 14 term (grep set) and the READ table still matches lib/readPolicy.js"
    requirement: SAFE-04
    verification:
      - kind: unit
        ref: "grep set from 14-09-PLAN Task 3 (16 terms, all present); test/deployment-role-matrix.test.js (6/6)"
        status: pass
    human_judgment: false

duration: ~1.5h wall (loaded host; one session restart on a network error)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 09: Deal files leave with the deal (purge + delete) and the Phase 14 operator docs Summary

**A deal's `<id>.files/` is now removed on both end-of-life paths - inside `auditLifecycle.purgePartition` (so the console and `scripts/audit-admin.js` cannot differ) and in the deal delete route before the registry row and database go - each removal one counts-only `deal-files-removed` row recorded before the first unlink; a purge whose file removal failed busy is finished by a rerun that is its own `finished-removal` outcome; and DEPLOYMENT.md carries the whole Phase 14 operator contract.**

## What changed, per file

| File | Change |
|---|---|
| `db/auditLifecycle.js` | `require('./dealFiles')` (recorder stays injected; still no auditHook dependency). `purgePartition`: (1) on a `no-partition` decision where `findEvents(['audit-partition-purged'])` is non-empty, `removeDealFiles(..., trigger 'rerun-finish')` runs first; removed -> return `{ outcome: 'finished-removal', files }`, nothing removed -> today's refusal unchanged; (2) after `purgePartitionFile` succeeds, `removeDealFiles(..., trigger 'audit-purge')`; the `purged` result gains `files: { count, bytes }` (zeros when nothing was removed). JSDoc rewritten for the three outcomes. |
| `server.js` | `app.delete('/api/admin/deals/:id'`: `dealFiles.removeDealFiles` with a recorder writing `auditHook.recordSecurityEvent({ actor, action, dealId, subject: dealId, after, request })`, between `releaseSessionsForDeal` and `controlStore.deleteDeal`, with a `[security]` comment. `app.post('/api/admin/deals/:id/audit/purge'`: new `finished-removal` branch AFTER the unchanged call and refused/failed branches (200 `{ success: true, purged: false, finishedRemoval: true, files }`); the purged body adds `files`. |
| `scripts/audit-admin.js` | Header exit-code comment (0 covers a purge and a finishing rerun; 2 after a blocked removal means run it again). `finished-removal` -> stdout `FINISHED-REMOVAL <id> files=<count> bytes=<bytes> (the audit trail was already purged; its remaining deal files were removed)`, exit 0; `PURGED` line appends ` files=<count> bytes=<bytes>`. `main()`: a `SQLITE_BUSY_FSLOCK` error prints a deal-file-held-open message (exit 2) instead of the misleading "audit database is busy". |
| `DEPLOYMENT.md` | See "DEPLOYMENT.md" below. |
| `test/deal-files-lifecycle.test.js` | New, 10 tests. |

### Regions touched (merge hot spots for the orchestrator)

Hunks against base `69d4c02`:

- `server.js`: `@@ -2672,0 +2673,14 @@` (delete route, inside the handler between `releaseSessionsForDeal` and `deleteDeal`), `@@ -2849,0 +2864,7 @@` and `@@ -2852 +2873 @@` (purge route tail: new branch + `files` key). No other line of server.js touched.
- `db/auditLifecycle.js`: `@@ -31,0 +32,3 @@` (require), `@@ -562,0 +566,19 @@` / `@@ -565 +587,2 @@` (purgePartition JSDoc), `@@ -577,0 +601,9 @@` (rerun branch), `@@ -599 +631,4 @@` (post-unlink removal + result).
- `scripts/audit-admin.js`: `@@ -18 +18,6 @@` (header), `@@ -257 +262,7 @@` (outcome lines), `@@ -268,3 +279,9 @@` (`main()` busy message).

Structural contracts re-checked unchanged: `test/audit-lifecycle-routes.test.js (g)` (no new `purgePartition(` caller, route call within 1,200 chars of the route start), `test/audit-lifecycle.test.js (o)` (`REFUSED <reason>` lines and exit codes), `test/busy-503-contract.test.js` (no new try around a storage call in server.js), `test/deal-lifecycle.test.js` (controlStore.js not edited).

## DEPLOYMENT.md

New `##` sections (placed before "Content safety"): **Deal files** (layout `<DEALS_DIR>/<dealId>.files/<kind>/<fileId>.<ext>`, 0700/0600, real vs dev dirs, lane table incl. the 409 `dealRequired` body, `GET /api/files/<kind>/<file>` headers with no Range/ETag, read rule pointing at the READ table, windowed `deal-file-read` audit - 15 min, per-process memory, Phase 20 flush -, `deal-file-created`, size limits and quotas `MA_MEDIA_QUOTA_MB` / `MA_SLIDE_QUOTA_MB` incl. the demo-lane count of hand-placed files, `MA_DEMO_SENT_EMAILS_DIR` / `MA_DEMO_MEDIA_DIR` as dev/test knobs ignored in real mode, backups, end of life), **Request body limits** (2 MiB default = 4 x measured 310,234 B Save-all, three 16 MiB routes parsed after authentication, 413 `body-too-large`, 415, urlencoded removed, demo has the same limits, proxy note), **Real-deal mode: what is not mounted** (`/sent_emails`, `/uploads`, `/uploads/slides`, `/api/rag/upload`, `/api/settings/new-ma`, `/api/admin/migrate-db`; `download-zip` removed in every mode; custom-lane switches refused 403 inside any deal; narrowed demo reset; 'local' welcome videos under `/uploads/` not served in real mode and what to use instead).

Extended: "Audit trail" 3 step 5 (purge also removes `<id>.files/`, event first, `finished-removal` console/CLI shapes vs the no-op `no-partition` refusal) and step 6 (delete order sessions -> files -> registry row + database, Windows EBUSY -> 503 + retry), section 5 residue list, section 7 Windows, "Real-deal first run" item 6 (back up `<id>.files/` with `<id>.db`).

Corrected stale statements the new behaviour made false (documentation accuracy, not scope growth): the in-app-download remarks in "Real-deal first run" item 1 and "Audit trail" 1; the `/api/admin` READ row's Why (no archive downloads; the drift test compares prefix and roles, still 6/6); the Slides "Where slides live" / "Slide reads are not authenticated yet" bullets; the Media "Files are written to public/uploads" paragraph and the upgrade-audit note; the "Deleting a slide record can remove a file another deal's slide record still points at" limitation (a deal-bound delete now reclaims only deal-store files). Added residuals: read-audit flush and file rate limits (Phase 20), file-dir backup/restore (Phase 21), clearance-scoped attachments (Phase 18), unbound lane for non-file routes (Phase 17).

## Verification

- `node --test test/deal-files-lifecycle.test.js test/audit-lifecycle-routes.test.js test/audit-lifecycle.test.js test/deal-lifecycle.test.js test/busy-503-contract.test.js test/audit-security-events.test.js`: 50 tests, 50 pass.
- DEPLOYMENT.md: all 16 plan grep terms present; `test/deployment-role-matrix.test.js` 6/6; `test/csp-strict-gate.test.js`, `test/launcher-mode.test.js`, `test/denial-audit.test.js`, `test/read-policy-coverage.test.js` 49/49.
- **Full suite at the end: 1881 tests, 1876 pass, 0 fail, 5 skipped, ~43 s** (base 1871 / 1866 / 0 / 5; +10 tests, all in `test/deal-files-lifecycle.test.js`). Five full runs after the Task 2 code commit: the first showed 1 failure that I did not capture (only the tail was printed); the next four (three with output to a log file, the last after the DEPLOYMENT.md commit and the mutation checks) were 0 failures. Treat the first as an unconfirmed load flake, not cleared.
- `git status --porcelain -- data public` empty after every run; tree clean at the end.
- Mutation checks (each applied to the committed code, run against `test/deal-files-lifecycle.test.js`, then `git checkout -- <file>`): (1) delete route removal call disabled -> rows 1, 3, 10 fail; (2) purge post-unlink removal disabled -> rows 4-7 and 10 fail; (3) finishing rerun falls through to the refusal -> rows 6, 7 fail; (4) `alreadyPurged` guard dropped (refusal removes files) -> row 9 fails; (5) route `finished-removal` body shaped as a purge -> row 6 fails; (6) CLI `FINISHED-REMOVAL` line replaced -> row 7 fails; plus (earlier) files removed BEFORE the partition file -> rows 4-7 fail. Every mutation was caught by at least one row.

## Deviations from Plan

### Auto-fixed / hardening

**1. [Rule 2 - Missing critical functionality] CLI busy message named the wrong resource**
- **Found during:** Task 2 (CLI EBUSY-once row).
- **Issue:** `main()` answered any `SQLITE_BUSY*` with "the audit database is busy", which is false and misleading for a blocked deal-file removal, and does not tell the operator that the purge is already recorded and a rerun finishes the job.
- **Fix:** `SQLITE_BUSY_FSLOCK` prints a deal-file-held-open message ("run the same command again to finish removing the deal files"); the exit code (2) and the `SQLITE_BUSY*` message are unchanged.
- **Files:** scripts/audit-admin.js. **Commit:** 9cbd5f1.

**2. [Rule 2] Extra row guarding the rerun branch**
- **Issue:** the plan's rows would not fail if the `alreadyPurged` guard were dropped (a deal with files but no partition and no recorded purge would have its files removed by a mere refusal).
- **Fix:** added `purge: a deal with files but no audit partition and no recorded purge is only REFUSED` (route and CLI). Commit 7019568.

### Test-mechanics choices (not behavioural deviations)

- The plan words the delete rows as a "dev child" and the EBUSY row as "in-process". All delete and route purge rows run in-process against the real app on isolated temp `MA_*` paths (the `audit-lifecycle-routes` pattern: same `app`, real HTTP via `listenLocal`), which also lets `fs.rmSync` and `auditHook.recordSecurityEvent` be observed. The CLI rows are REAL `node scripts/audit-admin.js` child processes with `MA_MODE=real` and identical `MA_*` env.
- A CLI child cannot be given the retention clock or an EBUSY by argument, so the test writes a small preload into its temp directory (`node -r <preload>`): a `Date` proxy shifted +2 days, and an `fs.rmSync` that throws EBUSY once for a path ending `.files` (a marker file records that it fired). No product file or `files_modified` entry is involved.
- EBUSY is simulated by patching `fs.rmSync`; no live Windows handle was exercised (a Windows live smoke is a 14-10 / carry-in item).

### Auth gates
None.

## .claude/CLAUDE.md zip-utility bullet

Left unchanged. `.claude/CLAUDE.md` is not in this plan's `files_modified` and is a managed document. The line "macOS/Windows/Linux; zip utility required for admin `/api/admin/download-zip` feature" under "Platform Requirements" is now stale (the route was removed in every mode by 14-07; no `zip -r` shell-out remains). It is left for the user to remove; DEPLOYMENT.md already states that the `zip` utility is no longer a runtime requirement. The CLAUDE.md Architecture text that still says PDF parse is "limited to 50mb" and the `server.js` comments saying "app-wide 50 MB parsers" (noted by 14-06) are likewise stale prose.

## TDD Gate Compliance

- **Task 1 (tracer):** RED `c56ec07` (tracer row failed `<id>.files/ is gone: true !== false`; the EBUSY row failed `the injected EBUSY was reached`; the no-files row was green on arrival as a guard), GREEN `ead21d6`. Tracer feedback gate: `<verify>` re-run end-to-end green before expanding.
- **Task 2:** RED `71b2073` (six rows failed on the planned assertions: missing `files=` in the CLI line, no removal, no `finished-removal`, source regex), GREEN `9cbd5f1`; guard row `7019568`.
- **Task 3:** documentation only; verification is the grep set + `deployment-role-matrix`.

## Known Stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-90..T-14-95 mitigated: removal in both end-of-life paths, event before unlink, route = CLI sequence comparison, EBUSY -> 503/retry rows, counts-only no-name assertions on every row, finished-removal outcome for route and CLI). No new route, listener or trust boundary.

## Hand-off for plan 14-10 (evidence plan)

- **Server proof for acceptance 4 (purge/delete removes files, event first, reruns record nothing, route = CLI, EBUSY -> 503):** `node --test test/deal-files-lifecycle.test.js` is the evidence file (10 tests, ~3 s, temp data only). Row map: delete tracer / no-files / EBUSY (rows 1-3), purge route (4), purge CLI (5), EBUSY-once route (6), EBUSY-once CLI (7), legacy + no-files (8), refusal guard (9), structural (10). Companion green set to quote in 14-VALIDATION.md: `test/audit-lifecycle-routes.test.js` (g structural), `test/audit-lifecycle.test.js` (o CLI), `test/deal-lifecycle.test.js`, `test/busy-503-contract.test.js`.
- **No Phase 14 browser scenario is needed for purge/delete** (server-only, no UI change). The Phase 14 runner `scripts/uat/phase14-files.js` (14-02) is unchanged by this plan; 14-10 adds `deal-files-real.js`, `static-guard.js`, `legacy-hazards.js`, `demo-unchanged.js` under `scripts/uat/phase14-scenarios/` as its plan lists, and runs the whole directory (auto-discovery) with `PLAYWRIGHT_PATH` / `AXE_CORE_PATH` exported. On this host those are `/Users/te451223/GTA Project/02-INITIAL-OUTCOME/4-build/GTA Intelligence app/node_modules/playwright` and `.../node_modules/axe-core` (the plan's `/Users/karstenhaldan/...` paths do not exist here; Chromium rev 1243 cached, no `executablePath`).
- **New documented facts 14-10's scenarios/validation can cite:** purge body `files: { count, bytes }`; finishing rerun `200 { success: true, purged: false, finishedRemoval: true, files }`; CLI lines `PURGED ... files=<n> bytes=<b>` and `FINISHED-REMOVAL <id> files=<n> bytes=<b> (the audit trail was already purged; its remaining deal files were removed)`; events `deal-files-removed` {count, bytes, trigger: deal-delete | audit-purge | rerun-finish}, `deal-files-remove-failed` {trigger, code}.
- **DEPLOYMENT.md grep set for the validation sign-off:** the 16 terms in 14-09 Task 3's `<automated>` (`<dealId>.files`, `/api/files/`, `deal-file-read`, `deal-files-removed`, `finished-removal`, `MA_MEDIA_QUOTA_MB`, `MA_SLIDE_QUOTA_MB`, `MA_DEMO_SENT_EMAILS_DIR`, `MA_DEMO_MEDIA_DIR`, `body-too-large`, `16 MiB`, `/api/settings/new-ma`, `/api/admin/migrate-db`, `/uploads/slides`, `download-zip`, `welcome video`) plus `node --test test/deployment-role-matrix.test.js`.
- **Amendment register:** this plan edited NO existing test, constant or helper (its only test change is the new file). Product-doc corrections are listed under "DEPLOYMENT.md" above.
- **Carry-ins to record in 14-CARRY-INS.md:** Windows live smoke (EBUSY/EPERM here is simulated, win32-gated live rows are skipped on darwin) for Phases 21/23; read-audit flush + file rate limits (20); file-dir backup/restore (21); clearance-scoped attachments (18); unbound lane for non-file routes (17); the stale `.claude/CLAUDE.md` zip bullet (user); stale "50 MB parsers" comments in server.js (14-06).
- **Load notes for the 20x gate:** known intermittents seen across Phase 14 plans are the soak 2-process smoke, wall-clock `< 100 ms` sanitizer asserts and `audit-lifecycle*` `fetch failed`; one unidentified failure occurred in a single full run of this plan (not reproduced in four further runs).

## Self-Check: PASSED
- Files present: test/deal-files-lifecycle.test.js, db/auditLifecycle.js, server.js, scripts/audit-admin.js, DEPLOYMENT.md.
- Commits reachable from HEAD: c56ec07, ead21d6, 71b2073, 9cbd5f1, 7019568, f04bf08.
