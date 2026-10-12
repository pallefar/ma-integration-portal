---
phase: 14-deal-files-limits-legacy-hazards
plan: 03
subsystem: media-library / content-safety / deal-files
tags: [security, media, quota, per-deal-store, windows-aliasing, express, mnpi, tracer]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "plan 14-01: db/dealFiles.js (fileLane, writeDealFile, unlinkDealFile, isFileName, demoLaneDir, DEAL_REQUIRED_BODY), gated GET /api/files/media/:file, test/helpers/deal-files-server.js"
  - phase: 13-content-safety
    provides: "13-QUICK-media: checkMediaUpload, MEDIA_TYPES, MEDIA_REFUSALS, resolveMediaFile, SLIDE_SANDBOX_CSP"
provides:
  - "checkMediaUpload(input, { dir, quotaBytes }) + MEDIA_REFUSALS.quota + mediaQuotaBytes() (MA_MEDIA_QUOTA_MB, default 100)"
  - "POST /api/media lane routing: deal store (media_<id>.<ext>, record without the original name) / demo lane (demoLaneDir('media')) / real-mode 409"
  - "DELETE /api/media/:id: record removed first, then the lane's file (deal: unlinkDealFile on a minted name; demo: resolveMediaFile + regular file)"
  - "tightened MEDIA_STORED_NAME_RE (no trailing dot, no extension-less/device names)"
  - "dev/demo-only /uploads override mount for MA_DEMO_MEDIA_DIR"
affects: [14-04, 14-05, 14-09, 14-10]

plan_head_before: a7a5744c53346ca3c1243111a00728397a2ecc8a
plan_head_after: d613c1fca7b94e841fdf90d77c7d642e5c61ee25

actuals:
  tokens: 10500    # chars/4 over the added lines of the realized diff (41,836 chars)
  tasks: 3
  commits: 6       # MEASURED: git rev-list --count a7a5744c..d613c1f (3 RED test commits + 3 GREEN; excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "one checker call with the lane directory (quota judged after type/size/magic, before any write)"
    - "file-published-then-record with an explicit catch that unlinks only what THIS request published"
    - "record-then-file delete"
    - "second-OS-process BEGIN IMMEDIATE lock to prove busy 503 + clean-up in a child server"

key-files:
  created: []
  modified:
    - lib/slideUpload.js
    - server.js
    - test/media-upload-safety.test.js
    - test/busy-503-contract.test.js

key-decisions:
  - "PD-12: deal-lane media record is exactly { id, kind, url, fileBytes, fileSha256, timestamp } - no fileName; the demo lane keeps today's record shape, ms-prefixed name and /uploads URL"
  - "PD-13: lane check (409) -> ONE checkMediaUpload with the lane dir -> write -> record; the catch removes only the file this request published, then keeps the shipped busy rethrow + generic 500"
  - "Quota is judged only when opts.dir is a string, so one-argument callers keep byte-identical verdicts"
  - "Stored-name rule tightened in place AND reserved Windows device names refused (see Deviations 1)"

requirements-completed: [SAFE-04]   # PARTIAL: the media half of SAFE-04. 14-02 (comm delete), 14-04 (slides), 14-05, 14-09, 14-10 complete it.

coverage:
  - id: M1
    description: "Deal lane: PNG stored in <A>.files/media/media_<id>.png, record without the original name, GET /api/files/media/<name> 200 image/png with SLIDE_SANDBOX_CSP; `logo` absent from response, list, headers and audit"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 tracer)"
        status: pass
    human_judgment: false
  - id: M2
    description: "Shipped 415/413 bodies byte-identical and the new 413 media-quota-exceeded body in the demo lane, the dev deal lane and the real deal lane; refusals write nothing"
    requirement: SAFE-04
    verification:
      - kind: unit
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 unit)"
        status: pass
      - kind: integration
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 lanes)"
        status: pass
    human_judgment: false
  - id: M3
    description: "Quota is per lane (deal A full; deal B and demo lane accept the same PNG); MA_MEDIA_QUOTA_MB parsing with exactly one [media] warning"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 quota)"
        status: pass
      - kind: unit
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 quota env)"
        status: pass
    human_judgment: false
  - id: M4
    description: "Real mode with no deal: POST and DELETE /api/media -> 409 exactly the dealRequired body (no `conflict`), refused before the checker, nothing written to the data dir or public/"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 real 409)"
        status: pass
    human_judgment: false
  - id: M5
    description: "Deletes: record first then file in both lanes; hostile urls drop the record only; busy 503 leaves record and file; failed record write leaves no file"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/media-upload-safety.test.js#P14 delete (deal lane x2, demo lane), P14 delete order, P14 failed record write"
        status: pass
      - kind: integration
        ref: "test/busy-503-contract.test.js#busy-503-contract (live contention)"
        status: pass
    human_judgment: false
  - id: M6
    description: "Windows spellings: x.png., x.png<space>, ::$DATA, 8.3, separators, NUL/CON (and NUL.png) refused by the name rule alone; deal-lane spellings by isFileName; win32-gated live row present"
    requirement: SAFE-04
    verification:
      - kind: unit
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 windows matrix)"
        status: pass
      - kind: integration
        ref: "test/media-upload-safety.test.js#media-upload-safety (P14 windows live)"
        status: skipped-not-win32
    human_judgment: false

duration: ~2h wall (loaded host)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 03: Media library per lane (per-deal store, quota, record-then-file deletes) Summary

**POST /api/media now routes by the resolved store: a deal-bound admin's image/PDF is checked once (shipped allowlist + a per-lane `MA_MEDIA_QUOTA_MB` quota) and stored as `media_<id>.<ext>` in the deal's file store with a record that carries no original file name; the demo lane keeps today's `public/uploads` layout; real mode with no deal answers the fixed 409; deletes remove the record first and then only a file the lane's own rule names.**

## What shipped

### Task 1 - tracer (deal lane)
- `lib/slideUpload.js`: `MEDIA_REFUSALS.quota` (`{ error: 'The media library is full.', code: 'media-quota-exceeded' }`, 413), exported `mediaQuotaBytes()` (own memo, `[media]` warning), and an optional second argument `{ dir, quotaBytes }` on `checkMediaUpload`. The quota is judged only when `dir` is a string, after the type, size and magic verdicts. One-argument verdicts, the two shipped refusal bodies and every pre-existing row are untouched.
- `server.js` POST `/api/media`: `fileLane(req.dealContext)` first (refused -> 409 `DEAL_REQUIRED_BODY`), then one `checkMediaUpload(…, { dir })` with `dbFiles.dealFilesDir(dealId,'media')` or `demoLaneDir('media')`, then the lane's write. Deal: `writeDealFile` as `media_<newId>.<ext>`, record `{ id, kind, url:'/api/files/media/<name>', fileBytes, fileSha256, timestamp }`. Demo: the three shipped fs calls, `` `${Date.now()}_${safeName}` ``, record shape and URL unchanged. The catch unlinks only the file this request published, then keeps `if (isBusyError(e)) throw e;` and the generic 500.

### Task 2 - lanes, quota, 409, override mount
- `/uploads` override mount (`index:false`, `redirect:false`, `dotfiles:'deny'`, fallthrough) when `MA_DEMO_MEDIA_DIR` is set and not real mode, right after the 14-01 `/sent_emails` mount. `/uploads/slides` stays the slides mount's terminal 404.
- DELETE lane refusal (real mode, no deal) -> the same fixed 409 before any read.

### Task 3 - deletes, name rule, clean-up, busy-503
- `DELETE /api/media/:id`: record removed via `writeDb` first; deal lane unlinks only `/api/files/media/<name>` with `isFileName('media', name)` through `unlinkDealFile`; demo lane unlinks only `resolveMediaFile(url, demoLaneDir('media'))` and only a regular file (ENOENT/raced ignored).
- `MEDIA_STORED_NAME_RE` tightened in place (before/after below).
- `test/busy-503-contract.test.js` amended (below).

## Contract for later plans

| Need | Use |
|---|---|
| Quota-aware media check | `slideUpload.checkMediaUpload(input, { dir, quotaBytes })`; `MEDIA_REFUSALS.quota`; `mediaQuotaBytes()` |
| Media quota env | `MA_MEDIA_QUOTA_MB` (positive integer, default 100, read once per process; invalid -> one `[media]` warning). **14-09 documents it.** |
| Quota scope | per lane: a deal's `<id>.files/media/` or the demo lane directory. In the demo lane **every regular non-dot, non-`*.tmp` file directly in the lane dir counts, including hand-placed videos in `public/uploads`** (plan-check I-5; 14-09 should say so) |
| Deal media record | `{ id: 'media_<base36><hex>', kind, url: '/api/files/media/<id>.<ext>', fileBytes, fileSha256, timestamp }` - no `fileName` |
| Demo-lane override | `MA_DEMO_MEDIA_DIR` (read by `demoLaneDir('media')`, served at `/uploads/<name>` by the new mount; never in real mode) |
| Real mode `/uploads` | still served by the public static root until **14-05**; this plan only stops real mode from writing there (deal lane / 409) |
| Whole-deal removal | media files live under `<id>.files/media/`, so `removeDealFiles` (14-09) removes them with the tree |

### Stored-name rule, before / after

```
before: /^[A-Za-z0-9_][A-Za-z0-9._-]*$/                       admits `x.png.`, `NUL`, `CON`
after : /^(?!<reserved device name followed by "." or end>)[A-Za-z0-9_][A-Za-z0-9._-]*\.[A-Za-z0-9]+$/
```
Every minted demo-lane name (`<ms>_<sanitized name>` with an allowlisted extension) still matches; unit (e)'s accept/refuse list is unchanged and green.

### busy-503 amendment (deliberate, single-owner per plan-check I-1)
The media probe (already a valid PNG at HEAD) is untouched. Only: `process.env.MA_DEMO_MEDIA_DIR = <TMP_DIR>/media` joined the MA_* block, and the `finally` loop that unlinked `busy-503-contract-probe*` from the repo's `public/uploads` became an assertion, right after the 503 is observed, that the temp media dir holds no probe file. The asserted 503 contract (fixed body, Retry-After) is unchanged.

### Rows appended to test/media-upload-safety.test.js (no existing row, constant or helper edited)
`P14 unit` (quota verdict order) - `P14 tracer` - `P14 lanes` (refusals x 3 lanes) - `P14 quota` (per lane) - `P14 real 409` - `P14 override mount` - `P14 quota env` - `P14 structural` - `P14 delete, deal lane` (x2) - `P14 delete, demo lane` - `P14 delete order` - `P14 failed record write` - `P14 windows matrix` - `P14 windows live` (win32-gated, skipped here). 15 rows.

## server.js regions edited (for the union merge)

| Region | Lines (this branch) | Nature |
|---|---|---|
| after the 14-01 `/sent_emails` override mount, before the "Long-cache versioned static assets" comment / `express.static(public)` | 570-586 | **pure addition**: one comment block + one `if (!dbFiles.IS_REAL_MODE && process.env.MA_DEMO_MEDIA_DIR) { app.use('/uploads', express.static(...)) }` |
| `app.post('/api/media'` handler body | 3857-3921 | replaced in place (lane check, checker call, lane write, catch clean-up); handler signature and the busy/500 catch tail unchanged |
| `app.delete('/api/media/:id'` handler body | 3922-3952 | replaced in place (lane check, record-then-file) |

No other line of server.js was touched (no reordering, no reformatting). Hot spot I-1(a) is the first row: if 14-05 adds lines between the `/sent_emails` mount and the public static, keep both blocks.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] reserved Windows device names refused by the stored-name rule**
- **Found during:** Task 3 (matrix design)
- **Issue:** the plan tightens the rule to end in `.` + alphanumeric, which already refuses `NUL`/`CON`, but `NUL.png` still matches and names the NUL device under Win32; the plan relied on the lstat regular-file guard alone (and a win32-gated live row) for it.
- **Fix:** a negative lookahead for CON/PRN/AUX/NUL/COM1-9/LPT1-9 (followed by `.` or end) in the same constant. Minted names always begin `<ms>_`, so none is ever legitimate. Rows: `NUL.png`, `con.png`, `COM1.jpg`, `lpt9.pdf`, `Aux.webp` -> null; `1760000000000_con.png` still accepted.
- **Files modified:** lib/slideUpload.js, test/media-upload-safety.test.js
- **Commit:** d613c1f

**2. [Rule 3 - Blocking, test mechanics] "writeDb patched in-process" replaced by a second-OS-process write lock**
- **Found during:** Task 3
- **Issue:** server.js binds `writeDb` by destructuring `require('./db/store')` at load, so a test cannot patch it afterwards, and a deal-bound record-then-file proof needs the child-server fixture anyway.
- **Fix:** the delete-order row holds `BEGIN IMMEDIATE` on the lane's database from a second process (the busy-503 / 14-01 pattern): the DELETE answers the fixed 503 + Retry-After, the record AND the file are still there, the retry succeeds. Covers the demo lane and the deal lane. Strictly more realistic than a stub.
- **Commit:** d613c1f (test commit in the preceding RED)

**3. [Rule 1 - Bug, in my own test] `/uploads/` is not a 404**
- **Found during:** Task 2
- **Issue:** the override-mount row asserted `/uploads/` -> 404, but at HEAD (and with no override) that path is answered by the app's page fallback (200). Not a defect of the mount.
- **Fix:** the row asserts `/uploads/slides/x.png`, `/uploads/slides/anything`, `/uploads/.hidden.png` and `/uploads/slides` instead.

### Process notes
- **Plan commit ledger:** the harness blocks writing under the worktree's git-dir, so `gsd-plan-head-before-14-03` could not be persisted. `plan_head_before` is the assigned base `a7a5744c...` (verified equal to HEAD at start); `commits: 6` was measured with `git rev-list --count a7a5744c..d613c1f`.
- **Full-suite flake, honest account:** the first full run after Task 3 reported `1787 tests, 1781 pass, 3 fail` and I did not capture which tests (only the tail was printed). Two consecutive re-runs captured to log files were `1787 / 1784 pass / 0 fail / 3 skipped`. The three failing tests were not identified; the host was loaded by sibling executors. If the orchestrator's merged run shows a failure outside the known intermittents (soak smoke, `< 100 ms` sanitizer), treat it as unconfirmed by me rather than cleared.

## TDD Gate Compliance

| Task | RED commit | GREEN commit | Evidence |
|---|---|---|---|
| 1 (tracer) | test(14-03) RED - tracer + quota unit | feat(14-03) deal-lane media | `P14 unit` failed `expected false / actual true` (no quota judged), `P14 tracer` failed on the url (`/uploads/...` instead of `/api/files/media/...`) |
| 2 | test(14-03) RED - lane refusals, quota, 409, mount | feat(14-03) mount + DELETE 409 | `P14 real 409` failed `expected 409 / actual 200` (DELETE), `P14 override mount` failed `expected 200 / actual 404`; the refusal/quota rows were green on arrival (Task 1 delivered the handler) |
| 3 | test(14-03) RED - deletes, matrix | feat(14-03) deletes + rule + busy-503 | `P14 delete deal lane`, `P14 delete demo lane`, `P14 delete order`, `P14 windows matrix` (`x.png.` and `NUL` resolved) failed |

The `check tdd-red-evidence` classifier was not run (the plan is `type: execute`, not `type: tdd`); the RED failures above were read from the runner output and are on the planned assertions, not syntax/fixture errors.

## Verification

- `node --test test/media-upload-safety.test.js test/busy-503-contract.test.js test/slide-upload-safety.test.js`: 49 tests, 47 pass, 0 fail, 2 skipped (the pre-existing skip + the win32-gated live row).
- **Full suite at the end: 1787 tests, 1784 pass, 0 fail, 3 skipped** (baseline 1772 / 1770 / 0 / 2; +15 tests, +1 skipped = the win32-gated live row). Indicative only on this loaded host (see the flake note above).
- `git status --porcelain -- data public` empty after every run; `public/uploads` entry count unchanged by `media-upload-safety.test.js` (2 before, 2 after).
- `test/slide-upload-safety.test.js`, `test/config-admin-only.test.js` not edited, green.

## Known stubs
None.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: new-static-mount | server.js | `/uploads` express.static over `MA_DEMO_MEDIA_DIR`; env-gated, never mounted in real mode, `dotfiles:'deny'`, no index/redirect, `/uploads/slides` stays terminal. Same shape as the 14-01 `/sent_emails` mount (T-14-34 residual: serving is by file name from a directory the operator chose). |

Otherwise exactly the plan's threat model (T-14-30..T-14-35): all six dispositions mitigated and covered by the rows above.

## Hand-offs / not done here (by design)
- 14-09: document `MA_MEDIA_QUOTA_MB`, `MA_DEMO_MEDIA_DIR`, and that the demo-lane quota counts hand-placed files; wire media through `removeDealFiles` (already a whole-tree removal).
- 14-05: `/uploads` is still served by the public static root in real mode; the guard there is theirs.
- The existing deal-lane quota is `libraryBytes(dir)` (all regular non-dot non-`.tmp` files), not `dealFiles.kindBytes` (minted names only); a stray non-minted file placed by an operator in `<id>.files/media/` counts against the quota but is never served or deleted.

## Self-Check: PASSED
- Files present: lib/slideUpload.js, server.js, test/media-upload-safety.test.js, test/busy-503-contract.test.js.
- Commits reachable from HEAD: all six task commits (3 `test(14-03)` RED, 3 `feat(14-03)` GREEN), HEAD d613c1f at the time of writing.
