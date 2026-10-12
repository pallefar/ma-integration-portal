---
phase: 14-deal-files-limits-legacy-hazards
plan: 04
subsystem: deal-files / slides / content-safety
tags: [security, deal-files, slides, per-deal-quota, sandbox-csp, busy-503, playwright, mnpi]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    plan: 01
    provides: "db/dealFiles.js store API, GET /api/files/slides/:file, deal-file-created seam, deal-files-server test helper"
  - phase: 13-content-safety
    provides: "lib/slideUpload.js checkUpload({dir, quotaBytes}), SLIDE_SANDBOX_CSP, Phase 13 runner + slideSandbox scenario"
provides:
  - "deal-lane slide upload: bytes in <DEALS_DIR>/<dealId>.files/slides/, url /api/files/slides/slidefile_<id>.<ext>, per-deal MA_SLIDE_QUOTA_MB, one deal-file-created row, busy -> central 503"
  - "real-mode non-deal slide upload -> 409 dealRequired before the checker"
  - "deal-lane slide record delete frees the file (last reference only; name gate dealFiles.isFileName)"
  - "slideSandbox real lane proves the sandboxed overlay iframe carries the ma_session cookie (enforce mode)"
affects: [14-05, 14-09, 14-10]

plan_head_before: a7a5744c53346ca3c1243111a00728397a2ecc8a
plan_head_after: e5629892948b26801fd9c25e0893da6c1adcaf53

actuals:
  tokens: 11400    # chars/4 over the added lines of the realized diff (45,543 chars incl. 11 KB of evidence logs)
  tasks: 3
  commits: 5       # MEASURED: git rev-list --count a7a5744..e562989 (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "lane switch on dealFiles.fileLane(req.dealContext) at the top of the handler (refused -> 409 before the checker)"
    - "deal-branch own try/catch: unlink the published file, `if (isBusyError(e)) throw e`, else the existing fixed 500"
    - "quota by passing the deal slides dir to checkUpload (no new quota code)"
    - "record-delete reclaim gated by dealFiles.isFileName + shared-url check"

key-files:
  created:
    - test/deal-files-slides.test.js
    - .planning/phases/14-deal-files-limits-legacy-hazards/evidence/14-04/p13-slide-sandbox-real.log
    - .planning/phases/14-deal-files-limits-legacy-hazards/evidence/14-04/p13-slide-sandbox-dev.log
  modified:
    - server.js
    - scripts/uat/phase13-scenarios/slide-sandbox.js

key-decisions:
  - "Slide url in the deal lane is /api/files/slides/slidefile_<id>.<ext>; the route needs no record (14-01 contract), so the upload route returns the url and the admin UI stores it as an ordinary slide record"
  - "deal-file-created is written AFTER publish and a failed write unlinks the file; the busy error is rethrown from the route's own catch (W-4), every other error is the existing fixed 500"
  - "A deal-bound record delete does not run removeUnreferencedUpload on legacy /uploads/slides/ urls: that library is per-instance and shared with the demo lane and other deals, so a per-deal reference check cannot prove it unreferenced"

requirements-completed: [SAFE-04]   # slides slice (D-14-04 slides); 14-02/14-03/14-05/14-09/14-10 own the rest

coverage:
  - id: S1
    description: "Deal-lane upload stores in the deal store, serves sandboxed via /api/files/slides, one deal-file-created row"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-slides.test.js (rows 1-5: tracer, GET headers, PDF keeps app CSP, event row, structural busy rethrow)"
        status: pass
    human_judgment: false
  - id: S2
    description: "Sandboxed overlay iframe carries the SameSite=Strict session cookie and gets 200 + SLIDE_SANDBOX_CSP; every probe fails (enforce mode)"
    requirement: SAFE-04
    verification:
      - kind: e2e
        ref: "evidence/14-04/p13-slide-sandbox-real.log (40 checks, EXIT=0, csp-mode=enforce); p13-slide-sandbox-dev.log (34 checks, EXIT=0)"
        status: pass
    human_judgment: false
  - id: S3
    description: "Per-deal quota independent of other deals and the demo lane; refusals write nothing; real-mode 409"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-slides.test.js (per-deal quota, deal lane refusals, real mode 409 rows)"
        status: pass
    human_judgment: false
  - id: S4
    description: "Busy audit write -> central 503 + Retry-After; non-busy -> fixed 500; no unrecorded file in either case"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-slides.test.js (busy audit write, non-busy failure rows; in-process app, auditHook.recordSecurityEvent patched)"
        status: pass
    human_judgment: false
  - id: S5
    description: "Record delete frees the file when unreferenced, keeps a shared url, unlinks nothing for hostile urls"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-slides.test.js (record delete, hostile stored urls rows)"
        status: pass
    human_judgment: false

duration: ~2h wall (loaded host)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 04: Deal-lane slides (store, quota, event, reclaim, sandbox session proof) Summary

**A slide uploaded by an admin bound to a deal is written only to that deal's `slides/` store under a per-deal `MA_SLIDE_QUOTA_MB`, recorded by one `deal-file-created` row, served only through the gated `/api/files/slides/<name>` route with the sandbox CSP, freed when its last record is deleted, and proven in a real Chromium (enforce mode) to open in the sandboxed overlay with the viewer's session cookie while every probe still fails.**

## What shipped

### Task 1 - tracer (`server.js`, `test/deal-files-slides.test.js`)
- `POST /api/slides/upload`: lane switch via `dealFiles.fileLane(req.dealContext)`.
  - `refused` (real mode, no deal) -> `409 DEAL_REQUIRED_BODY` before the checker; nothing written.
  - `deal` -> `slideUpload.checkUpload(input, { dir: dbFiles.dealFilesDir(dealId, 'slides'), quotaBytes: slideUpload.quotaBytes() })`, name `newId('slidefile') + '.' + verdict.ext`, `writeDealFile`, then `auditHook.recordSecurityEvent({ action: 'deal-file-created', dealId, subject: 'slides/<name>', after: { kind: 'slides', file, bytes, sha256 } })`, all in the branch's own `try`; its `catch (e)` unlinks the published file, then `if (isBusyError(e)) throw e;`, else the existing `500 { error: 'Failed to save slide file.' }`.
  - `demo` -> the Phase 13 code path, byte-for-byte unchanged.
- RED `562d343`, GREEN `3baa50c`.

### Task 2 - browser STOP gate (`scripts/uat/phase13-scenarios/slide-sandbox.js`, evidence)
Amended slideSandbox, REAL lane only (every branch guarded by `isReal`), line by line:
1. header comment documents the amendment;
2. `isReal`, and `dir` = `<dataDir>/deals/<fixture deal>.files/slides` for the real lane (refusal / quota listings now measure the deal store);
3. the upload check expects `^/api/files/slides/slidefile_[a-z0-9]+\.html$` (the dev/demo `/uploads/slides/` regex is untouched in the `else`);
4. presence by GET with the author cookie (200), plus the deal-store listing and "not in the per-instance slide dir", plus a no-cookie GET -> 401 (no anonymous read, no URL token);
5. the served-header fetch sends the author cookie in the real lane only;
6. a `host.on('request')` capture of the iframe's navigation request (document request, frame's parent is the main frame) asserting: observed; its `cookie` header contains `ma_session=` (value never logged); 200; response CSP exactly `SLIDE_SANDBOX_CSP`; on failure print `STOP: session not carried`, say BLOCKED, return;
7. `fromSlide` / top-level request-log filters use the returned path (`slideFrameMarker`) instead of the `/uploads/slides/` literal in the real lane;
8. quota / 10 MB checks are unchanged in text and now exercise the deal store (the runner's `MA_SLIDE_QUOTA_MB=1` bounds each deal);
9. every probe assertion (fetch /api/auth/me, document.cookie, parent.document, localStorage, canary beacon, opaque origin) kept.

**I-3 rationale correction (as the plan asks):** the real-lane runner fixture already binds every session to the fixture deal (`POST /api/deals/select`), so after Task 1 the probe upload SUCCEEDS into the deal store; the scenario would have failed on its `/uploads/slides/` URL regexes, its frame-log filter and its `ctx.slidesDir` presence/quota checks - not on a 409. No `POST /api/deals/select` was added.

Evidence (Phase 14 dir; Phase 13's evidence dir is not written):
- `p13-slide-sandbox-real.log`: `--lane real --csp-mode enforce`, 40 scenario checks, `44 PASS, 0 FAIL`, `EXIT=0`. The iframe navigation carried the session cookie, 200, exact `SLIDE_SANDBOX_CSP`; every probe `blocked:*`; opaque origin `"null"`; canary hits 0; `csp-violations` empty.
- `p13-slide-sandbox-dev.log`: `--lane dev --csp-mode enforce`, 34 checks, `37 PASS, 0 FAIL`, `EXIT=0` (unchanged behaviour).
- Commit `5168c8e`.

### Task 3 - quota, refusals, 409, busy/failure cleanup, record delete
- `DELETE /api/slides/:id`: after `writeDb`, `fileLane` decides: `deal` -> for each removed record whose url is `/api/files/slides/<name>` with `dealFiles.isFileName('slides', name)` and no remaining record carrying the same url -> `dealFiles.unlinkDealFile(dealId, 'slides', name)`; `demo` -> the existing `removeUnreferencedUpload` loop; `refused` (real mode, no deal) -> record only.
- RED `8061587` (record-delete row fails), GREEN `e562989`.
- Test rows (all in `test/deal-files-slides.test.js`, 12 tests): tracer x5; `MA_SLIDE_QUOTA_MB=1` child (deal A 0.9 MB refuses 0.2 MB with the exact `REFUSALS.quota`, demo lane and the same admin rebound to deal B accept); deal-lane refusals (.svg/.exe/PDF-as-.html/10 MB+1 exact bodies, dir + event count unchanged); real child (409 exact body, `conflict` key absent, invalid file also 409 i.e. checker not run, no `<data>/slides`, no `.files`, no marker under `public/`, a bound admin then stores into the deal store); in-process app with `auditHook.recordSecurityEvent` patched (busy -> 503 `{ error: 'Server is busy. Please try again.' }` + Retry-After, listing unchanged; non-busy -> 500 fixed body, listing unchanged, route recovers); record delete (freed, GET 404, `kindBytes` back to baseline; shared url survives the first delete); four hostile urls (`slidefile_a.html.`, `::$DATA`, `SLIDEF~1.HTM`, `..\slidefile_a.html`) planted straight into the deal DB -> DELETE 200, records gone, `slidefile_a.html` byte-identical.

## Contract for later plans
- **14-05** (static guard / `/uploads/slides` mount): deal slides are never under `public/` or the per-instance slides dir; the only read path is `GET /api/files/slides/<name>`. The legacy `/uploads/slides/` mount is only for the demo lane now.
- **14-09 / 14-10**: the slide deal files count toward `dealFiles.kindBytes(dealId, 'slides')` and are in `removeDealFiles`' scope; a creation row per slide upload exists as `deal-file-created` / `subject: 'slides/<name>'` / `after {kind, file, bytes, sha256}`. Evidence logs `p13-slide-sandbox-{real,dev}.log` are in `evidence/14-04/` (force-added: `*.log` is gitignored, same as Phase 13's tracked evidence logs).
- Slide record urls in a deal DB may be `/api/files/slides/<name>` or legacy `/uploads/slides/<name>`; only the former is reclaimed on delete in the deal lane (see decision 3).

## server.js regions edited (for the union merge)
All inside the two handlers this plan owns, nothing else touched (no new require; `dealFiles` / `dbFiles` / `auditHook` / `requestMeta` / `isBusyError` already in scope):
- `app.delete('/api/slides/:id'` body - baseline lines 3590-3593 (the WR-A03 comment + loop) replaced by the lane-switched block (the original loop kept verbatim inside `else if (lane.lane === 'demo')`).
- `app.post('/api/slides/upload'` body - baseline lines 3605-3614: lane switch inserted before `checkUpload`, `checkUpload` call made lane-dependent, the whole deal branch inserted before `const dir = slideUpload.slidesDir();`. The demo-lane `try { ensureSlidesDir ... }` block after it is untouched.
`git diff -U0` hunks: `@@ -3590,4 +3590,25 @@` and `@@ -3605..3613 @@` (server.js lines ~3590-3660 on this branch).

## Deviations from Plan

### Auto-fixed Issues
None needed (no Rule 1-3 fixes).

### Decisions / observations
**1. [Rule 2 - correctness] A deal-bound record delete no longer runs `removeUnreferencedUpload` on legacy `/uploads/slides/` urls.**
The legacy library is one per-instance directory shared with the demo lane and other deals; a reference check against ONE deal's records cannot prove a file unreferenced, so a deal-bound delete could remove a file another deal's record still names. The plan's behaviour list ("keep the existing removeUnreferencedUpload loop for the demo lane; real mode with a non-deal resolution removes the record only") is followed literally; the deal lane now reclaims only deal-store urls. `test/slide-upload-safety.test.js` (p) is unbound (demo lane) and green unedited.

**2. [Environment] Playwright / host paths.** The plan's host-local paths (`/Users/karstenhaldan/...`) do not exist here; the wave rules' read-only install (`PLAYWRIGHT_PATH` / `AXE_CORE_PATH` under the GTA Project) was used (playwright 1.63.0, cached Chromium; the precondition's intent - a resolvable Playwright - was met, no skip, no install).

**3. [Evidence] `*.log` is gitignored.** The two evidence logs were committed with a targeted `git add -f` of exactly those two files (Phase 13's `evidence/*.log` are tracked the same way); they must outlive the worktree.

**4. [Bookkeeping] plan commit ledger.** The per-plan `gsd-plan-head-before` file could not be written inside the worktree git dir from this sandbox; `plan_head_before` is the base SHA the orchestrator pinned (`a7a5744...`), and `commits:` was measured with `git rev-list --count` from it.

## TDD Gate Compliance
- **Task 1 (tracer):** RED `562d343` (5 rows failed: url still `/uploads/slides/...`, no event row, no catch), GREEN `3baa50c`.
- **Task 3:** RED `8061587` (the record-delete row failed: `expected: false actual: true`). The quota / refusal / real-409 / busy / non-busy rows were green on arrival because the tracer handler already delivers that behaviour (the plan puts the whole upload handler in Task 1); there is no RED for them.
- **Mutation checks** (applied to the committed code, reverted with `git checkout -- server.js`): (a) busy rethrow removed -> structural row + busy row fail; (b) post-publish unlink removed -> busy and non-busy rows fail; (c) shared-url guard removed -> record-delete row fails. The hostile-url row is a double-gated negative (the handler's `isFileName` AND `unlinkDealFile`'s own regex), so it guards the combined behaviour rather than failing under a single mutation.

## Verification
- `node --test test/deal-files-slides.test.js test/slide-upload-safety.test.js test/csp-policy.test.js test/busy-503-contract.test.js`: 43 tests, 42 pass, 0 fail, 1 skipped (win32-only).
- Full suite (loaded host, 7 executors): **1784 tests, 1779 pass, 3 fail, 2 skipped, ~90 s** (twice, identical). The 3 failures are `test/audit-lifecycle-routes.test.js` "routes (c)" and `test/audit-lifecycle.test.js` "lifecycle (e)" / "lifecycle (h, W-3)", all `TypeError: fetch failed` in `sealRoute`/the seal fetch (a load-induced keep-alive race on the host). They pass alone (`node --test test/audit-lifecycle-routes.test.js test/audit-lifecycle.test.js`: 24/24) and the SAME family fails on an unmodified base copy under the same load (`lifecycle (j)`, `fetch failed`, 1772 tests / 1 fail). They are unrelated to slides; none of this plan's tests fail. Baseline `1772 / 1770 / 0 / 2` + 12 new tests = 1784 total.
- `git status --porcelain -- data public` empty after every run.

## Known stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-40..T-14-46). New surface: none (the upload route and the delete route already existed; the read path is 14-01's).

## Self-Check: PASSED
- Files present: test/deal-files-slides.test.js, scripts/uat/phase13-scenarios/slide-sandbox.js, server.js, evidence/14-04/p13-slide-sandbox-real.log, evidence/14-04/p13-slide-sandbox-dev.log.
- Commits reachable from HEAD: 562d343, 3baa50c, 5168c8e, 8061587, e562989.
