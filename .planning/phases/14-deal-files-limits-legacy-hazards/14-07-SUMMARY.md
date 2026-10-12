---
phase: 14-deal-files-limits-legacy-hazards
plan: 07
subsystem: legacy-hazards / admin routes / demo-only gating
tags: [security, safe-08, download-zip, unmount, demo-only, new-ma, mnpi]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "14-01: db/dealFiles.js isFileName + demoLaneDir, MA_DEMO_SENT_EMAILS_DIR override, test/helpers/deal-files-server.js"
  - phase: 13-content-safety
    provides: "the real-mode rag/upload unmount middleware (13-02, PD-15) that became the table"
provides:
  - "UNMOUNTED_API_ROUTES: one pre-gate 404 table ({ path, realOnly }) with rag/upload, new-ma, migrate-db (realOnly) and the download-zip tombstone"
  - "GET /api/admin/download-zip removed; no `zip -r` shell-out left in server.js; db/resolver.js CONTROL_PLANE_PATHS no longer lists it"
  - "DEMO_ONLY_PREFIXES rows for new-ma, migrate-db and /api/projects POST+DELETE; POST /api/settings carrying demoMode refused demo-only off the demo store"
  - "demo-store reset narrowed to the e-mail files it owns (named + unreferenced, inside demoLaneDir)"
  - "test/legacy-hazards.test.js (8 tests, child-process rows)"
affects: [14-08, 14-09, 14-10]

plan_head_before: a7a5744c53346ca3c1243111a00728397a2ecc8a
plan_head_after: 2b941cbc7570a9634069f2d85b353fd73bed1b4d

actuals:
  tokens: 9250     # chars/4 over the added lines of the realized diff (36,999 chars, .planning excluded)
  tasks: 3
  commits: 7       # MEASURED: git rev-list --count a7a5744..2b941cb (excludes this SUMMARY commit)

key-files:
  created:
    - test/legacy-hazards.test.js
  modified:
    - server.js
    - db/resolver.js
    - test/db-artifact-exclusion.test.js
    - test/deal-resolver.test.js
    - test/no-get-mutates.test.js
    - test/role-enforcement.test.js
    - test/path-canonical-gate.test.js
    - test/clearance-write-paths.test.js
    - test/optimistic-locking-contract.test.js

key-decisions:
  - "download-zip is deleted AND tombstoned in the pre-gate table (PD-19): deleting alone leaves anonymous 401 / non-admin 403 from the admin-prefix rule"
  - "One table, realOnly flag: the three real-only rows keep working in dev/demo; only the tombstone is mode-independent"
  - "The settings demoMode refusal lives in the handler (denyAt 'demo-only', req.isDemo !== true), because it is a body-conditional refusal the path-based DEMO_ONLY table cannot express"
  - "The reset writes the records first and unlinks files afterwards, so a failed record write leaves every file referenced"

requirements-completed: [SAFE-08]   # server side; the client link / docs / release notes are 14-08 / 14-09 / 14-10

duration: ~1.5h wall (loaded host)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 07: Legacy hazards (download-zip, new-ma, migrate-db, custom-lane switches) Summary

**The whole-checkout `zip -r` route is gone in every mode behind a pre-gate 404 tombstone; real-deal mode does not mount the reset or the DB-migration route; inside a deal the custom-lane switches (reset, migrate, project writes, `demoMode`) are refused demo-only with the deal database byte-identical; and the demo-store reset deletes only the e-mail files it created.**

## What changed

### Product code
| File | Change |
|---|---|
| `server.js` | `UNMOUNTED_API_ROUTES` table + pre-gate middleware replaces the rag/upload-only middleware; download-zip handler deleted; three `DEMO_ONLY_PREFIXES` rows; `demoMode` refusal in `POST /api/settings`; `POST /api/settings/new-ma` narrowed; `/api/admin` comment in ROLE_WRITE_POLICY refreshed |
| `db/resolver.js` | `/api/admin/download-zip` removed from `CONTROL_PLANE_PATHS`; WR-03 comment and a spelling example updated |

### server.js regions edited (for the union merge; hunks against base a7a5744)
| Region | Lines (HEAD) | What |
|---|---|---|
| ROLE_WRITE_POLICY `/api/admin` row comment | 736 | one-line comment text |
| `DEMO_ONLY_PREFIXES` array | ~1015-1025 | three rows + a comment block appended after the `uncomplete-lesson` row |
| unmount middleware just above the "ONE consolidated /api gate" comment | ~1066-1098 | the old 13-02 `app.use(...)` block replaced by the table + middleware (hot spot (c) in 14-PLAN-CHECK I-1: ~120 lines below the 14-06 gate tail) |
| download-zip handler | was 2762-2790 | deleted (the `// REST API Endpoints` comment now sits directly above `GET /api/rag/search`) |
| `app.post('/api/settings'` | ~3104-3110 | 7 lines inserted BEFORE `const db = readDb();` (the demoMode refusal) |
| `app.post('/api/settings/new-ma'` | ~3275-3335 | whole handler body |

Nothing else in server.js was touched: no gate, gatePolicy, `/api/auth/me`, or comm/media/slide handler lines.

## Seven deliberate test amendments (all recorded, intent kept)

| # | File | Amendment | Intent kept |
|---|---|---|---|
| 1 | `test/db-artifact-exclusion.test.js` | the three tests that parsed the download-zip `-x` list are replaced by ONE "no archive export exists" test (no `zip -r` with comments stripped, no `execSync` zip, no route registration); the data/real and data/audit tests lose only their zip half | every `.gitignore` assertion unchanged |
| 2 | `test/deal-resolver.test.js` | WR-03 keeps revoke-sessions + `/api/admin/audit` control-plane, asserts download-zip is NOT (`isControlPlanePath` false, not in the set) | the control-plane precedent |
| 3 | `test/no-get-mutates.test.js` | header bullet, execSync zip stub, `ZIP_NAME`, the archive allowance in `fsWriteViolation`, and the "download-zip ran in both lanes" assertions removed; the filesystem negative control now asserts EVERY fs write during a GET is a violation, the former archive path on `/api/admin/download-zip` included | **stricter** than before |
| 4 | `test/role-enforcement.test.js` | the two CR-02 integration rows (employee / hrbp 403) target `GET /api/admin/audit` | same 403 admin-only-read proof |
| 5 | `test/path-canonical-gate.test.js` | the live enumeration sanity names `/api/admin/audit`; the pure `isAdminPath` loop keeps the path (policy only) | route enumeration finds the admin GETs |
| 6 | `test/clearance-write-paths.test.js` (B-2) | `seedFixture(…, { custom: true })`: the deal-bound admin `POST /api/settings { demoMode:false }` asserts 403 + exact demo-only body + deal `.db`/`-wal` sha256 unchanged, then the lane switch is written through the store API (`runWithDb` + `readDb`/`writeDb`: `settings.demoMode=false`, `customSettings` when absent) | every finding/convert/matrix assertion and both `runWriteMatrix` calls untouched |
| 7 | `test/optimistic-locking-contract.test.js` (B-2) | `enableCustomMode(base, token, dealId)`: same 403 + byte-unchanged assertion, same store-API switch; its three callers pass `deal.id` (and the Part 3 comment is updated) | every custom*-table / version / 409 assertion of the three dual-lane tests untouched |

### B-2 re-grep result (whole `test/` tree)
`POST /api/settings` carrying `demoMode`: only `test/denial-audit.test.js` (deal-bound PMO, 403 role-write before the handler) plus the two suites above. `/api/projects` writes in a deal lane: none live. `new-ma`: policy-table / source-guard / comment mentions only. `migrate-db` route: `test/role-enforcement.test.js` "AUTH-04" (DEMO_OPEN, anonymous, demo store: still 200, untouched). `scripts/uat` and `scripts/smoke`: no caller. All of these ran unchanged and green.

## PD-19 rationale (tombstone)
Deleting the handler alone leaves the gate's admin-prefix rule answering an anonymous caller 401 and a non-admin 403 for the old URL (and writing an `access-denied` row for every probe). "404 for every caller, mode and spelling" therefore needs a row in the pre-gate table. The new tests prove it for six identities x five spellings in dev, three identities x five in real mode, an anonymous caller in `DEMO_OPEN=1`, any method (POST), and that no denial row names the old path.

## What later plans can rely on
- **14-08 (client):** `GET /api/admin/download-zip` now 404s for everyone. `public/js/admin.js:2985` (`a[href="/api/admin/download-zip"]`) and the `test/client-authz-hiding.test.js:895` stub still name it; both are 14-08 territory and were not touched. The new-ma / migrate-db / project / `demoMode` calls now return the exact body `{ error: 'This showcase-only feature is unavailable inside a real deal.' }` (403) inside a dev deal and 404 `{ error: 'Not found' }` in real mode - the UI should hide those controls there.
- **14-09 (docs):** download-zip is gone from the product, so the CLAUDE.md stack line "zip utility required for admin /api/admin/download-zip" is stale (CLAUDE.md is a managed document; not edited here), and DEPLOYMENT.md / release notes should describe the removal, the real-mode unmount table and the demo-only refusals. The `UNMOUNTED_API_ROUTES` name is stable for docs and tests.
- **14-10 (verification):** `test/legacy-hazards.test.js` is the single evidence file for SAFE-08 server behaviour; the demo-store reset row uses a temp `MA_DEMO_SENT_EMAILS_DIR` (asserted under `os.tmpdir()` before the call).

## Deviations from Plan

**1. [Rule 1 - Bug in my own test, caught immediately] RED run of the deal-bound row executed the legacy reset against the worktree**
- **Found during:** Task 2 RED. With the legacy handler still unguarded, a deal-bound admin `POST /api/settings/new-ma` returned 200 and the old `comm_*` sweep deleted the tracked `public/sent_emails/comm_1783454326531.html` in this worktree (the exact R5-08 defect the plan fixes).
- **Fix:** the file was restored with `git checkout -- public/sent_emails/comm_1783454326531.html`; the row now boots its child with a temp `MA_DEMO_SENT_EMAILS_DIR` and asserts the repo showcase e-mail is byte-identical. The same file was deleted once more, deliberately, during the Task 3 RED demonstration and restored the same way. `git status --porcelain -- data public` was empty at every commit and after the full suite.

**2. [Rule 1 - test fixture] first request on a fresh deal creates an empty `-wal` sidecar**
- **Found during:** Task 2 (both B-2 amendments).
- **Issue:** opening the deal connection on the first request creates an empty `.db-wal`, so a "before" fingerprint taken ahead of any request differed from "after" even though nothing was written.
- **Fix:** each fingerprint is taken after a warm-up read (`GET /api/settings`) in `clearance-write-paths` / `optimistic-locking-contract` / `legacy-hazards`; the assertion still covers the `.db` and the `-wal` hashes.

**3. [Rule 1 - test helper] naive block-comment stripping hides the zip command**
- The `-x` glob strings (`"node_modules/*"` ... `"*/.DS_Store"`) inside the old template literal make a `/\*...\*/` regexp swallow the command, which would have made "no `zip -r`" pass vacuously. Both structural rows (`legacy-hazards`, `db-artifact-exclusion`) use a line-anchored stripper; RED showed the matcher finds the command in the pre-change source.

**4. [Note] pre-gate middleware now evaluates `pathForms` in dev as well**
- The old middleware returned immediately outside real mode; the table must also serve the dev/demo tombstone, so `pathForms(req.path)` runs for every request. It is a few string operations and the same helper the gate already runs for every `/api` request.

### Auth gates
None.

## TDD Gate Compliance
- **Task 1 (tracer):** RED `0f4a25d` (anonymous 401, a real-mode admin got a 200 whole-tree zip), GREEN `d20cd45`, amendments `0e61f2d`. Tracer feedback gate (auto): verify re-run end-to-end after the amendments: green.
- **Task 2:** RED `7d629c2` (anonymous 401 vs 404; deal-bound admin got 200 and ran the reset; the demo-store showcase row was green on arrival as a regression guard), GREEN `c5e0029` together with the two B-2 amendments.
- **Task 3:** RED `6affd89` (the legacy sweep deleted the tracked showcase e-mail and ignored the demo-lane dir), GREEN `2b941cb`.

## Verification
- Task verifies: `node --test test/legacy-hazards.test.js test/db-artifact-exclusion.test.js test/deal-resolver.test.js test/no-get-mutates.test.js test/role-enforcement.test.js test/path-canonical-gate.test.js test/egress-real-mode.test.js` (53 / 54 on the first run - the one failure was my own removal of a `child_process` import that `no-get-mutates` still uses at its `list-unvalidated-routes` row, restored; 9 / 9 for no-get-mutates afterwards, and the full suite below is green) and `... demo-only-gating config-admin-only deployment-role-matrix clearance-write-paths optimistic-locking-contract denial-audit role-enforcement` (152 / 152).
- **Full suite at the end (loaded host, ~75 s): 1780 tests, 1778 pass, 0 fail, 2 skipped** (baseline 1772 / 1770 / 0 / 2; +8 tests = the eight rows of `test/legacy-hazards.test.js`). No flake recorded.
- `public/sent_emails` listing identical before and after the full suite; `git status --porcelain -- data public` empty.

## Known Stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-70..T-14-76 mitigated: tombstone matrix, real unmount matrix, deal-DB sha256 rows, narrowed reset with a live temp-dir row, seven recorded amendments).

## Self-Check: PASSED
- Files present: test/legacy-hazards.test.js, server.js, db/resolver.js and the eight amended suites.
- Commits reachable from HEAD: 0f4a25d, d20cd45, 0e61f2d, 7d629c2, c5e0029, 6affd89, 2b941cb.
