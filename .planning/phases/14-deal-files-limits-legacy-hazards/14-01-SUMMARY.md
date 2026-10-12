---
phase: 14-deal-files-limits-legacy-hazards
plan: 01
subsystem: deal-files / content-safety / audit
tags: [security, deal-files, per-deal-store, read-audit, express, sqlite-audit, mnpi, tracer]

requires:
  - phase: 13-content-safety
    provides: "SLIDE_SANDBOX_CSP, lib/slideUpload.js media/slide contracts, windowsAmbiguousPath, enforce-mode CSP (13-13)"
  - phase: 12-scale-integrity
    provides: "assertTestIsolation, partitioned audit.db / recordSecurityEvent, readCollections"
  - phase: 11-authz
    provides: "ROLE_READ_POLICY + its DEPLOYMENT.md drift test, denial-auditor precedent"
provides:
  - "per-deal file store <DEALS_DIR>/<dealId>.files/<kind>/ (dbFiles.dealFilesDir + db/dealFiles.js)"
  - "GET|HEAD /api/files/{communications,media,slides}/:file - one gated handler, D-14-02 headers, audit before bytes"
  - "lib/fileReadAudit.js windowed (15 min) deal-file-read auditor, app.fileReadAuditor + app.fileReadClock test seam"
  - "three ROLE_READ_POLICY rows + DEPLOYMENT.md rows mirroring the owner collections"
  - "comm send deal lane (file in the deal store, record carries fileBytes/fileSha256) and the real-mode 409 dealRequired refusal"
  - "MA_DEMO_SENT_EMAILS_DIR demo-lane override + legacy-URL mount (MA_DEMO_MEDIA_DIR read by demoLaneDir, mount is 14-03)"
  - "test/helpers/deal-files-server.js child-server fixture (real/dev)"
affects: [14-02, 14-03, 14-04, 14-05, 14-06, 14-07, 14-08, 14-09, 14-10]

plan_head_before: d25bcfc34e5e13f6757b15d934ce0fb908f392c4
plan_head_after: 9d17c824e1630c5dfcb542ecc3ceb6add0ada10f

actuals:
  tokens: 30000    # chars/4 over the added lines of the realized diff (120,556 chars)
  tasks: 3
  commits: 6       # MEASURED: git rev-list --count d25bcfc..9d17c82 (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "file-first-then-record with removeOnFailure() cleanup"
    - "name regex before any fs call + dirname containment + lstat/O_NOFOLLOW/fstat open"
    - "windowed immediate-row-then-folded-row read audit (sibling of the denial auditor)"
    - "child-process real-mode fixture with exact-bytes node:http request()"

key-files:
  created:
    - db/dealFiles.js
    - lib/fileReadAudit.js
    - test/helpers/deal-files-server.js
    - test/deal-files-route.test.js
    - test/deal-file-read-audit.test.js
    - test/deal-files-store.test.js
  modified:
    - db/dbFiles.js
    - lib/readPolicy.js
    - server.js
    - DEPLOYMENT.md

key-decisions:
  - "Deal files live in <DEALS_DIR>/<dealId>.files/<kind>/ and are readable only through the gated /api/files route; the lane follows the resolved store (deal-bound => deal store in every mode; real-mode non-deal => 409 dealRequired)"
  - "One handler for all three kinds; the per-kind regex is the only name gate and runs before any fs call"
  - "Read audit is windowed per (actor, deal, kind, file) for 15 min with a folded row; a failing write propagates (503, zero bytes)"
  - "Record-write cleanup lives in dealFiles.removeOnFailure() (not a try/catch in server.js) so the busy-503 structural contract stays satisfied"

requirements-completed: [SAFE-04]   # PARTIAL: the tracer + the shared store/route/audit core. 14-02..14-05, 14-09, 14-10 complete SAFE-04.

coverage:
  - id: D1
    description: "Real-lane comm send stores the e-mail in the per-deal store (0600/0700), record carries /api/files URL + fileBytes + fileSha256, public/ untouched"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-route.test.js#real lane: an IL bound to deal A sends a comm; the file exists only in the per-deal store and the record points at the gated route"
        status: pass
    human_judgment: false
  - id: D2
    description: "GET/HEAD serve stored bytes with the exact D-14-02 header set, no ETag/Last-Modified/Range; one deal-file-read row before the bytes"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-route.test.js#GET and HEAD of the stored URL by the IL: exact D-14-02 headers, stored bytes, Range ignored"
        status: pass
      - kind: integration
        ref: "test/deal-files-route.test.js#the first read wrote exactly one control-plane deal-file-read row"
        status: pass
    human_judgment: false
  - id: D3
    description: "Negative matrix: 401 / 403 role-read / wrong-deal 404 / demo-store 404 / spellings 404 with an fs spy / real-mode 409 exact body"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-route.test.js (Task 2 rows)"
        status: pass
    human_judgment: false
  - id: D4
    description: "READ rows mirror the owner collections for every role; DEPLOYMENT.md rows in the same positions"
    requirement: SAFE-04
    verification:
      - kind: unit
        ref: "test/deal-files-route.test.js#drift ; test/deployment-role-matrix.test.js ; test/read-policy-coverage.test.js"
        status: pass
    human_judgment: false
  - id: D5
    description: "Windowed read audit (fold/window/sweep/cap/no-swallow), busy -> 503 with zero bytes"
    requirement: SAFE-04
    verification:
      - kind: unit
        ref: "test/deal-file-read-audit.test.js"
        status: pass
    human_judgment: false
  - id: D6
    description: "Store API (write/open/unlink/kindBytes/removeDealFiles/demoLaneDir/removeOnFailure) and the demo-lane override"
    requirement: SAFE-04
    verification:
      - kind: unit
        ref: "test/deal-files-store.test.js"
        status: pass
    human_judgment: false

duration: ~3h wall (loaded host)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 01: Deal files tracer (store, gated route, windowed read audit) Summary

**Real-lane communications now live in `<DEALS_DIR>/<dealId>.files/communications/`, outside every static root, and are readable only through `GET /api/files/communications/:file` (session, resolver-bound deal, owner read rule, record + URL match, lstat/O_NOFOLLOW open) with a windowed `deal-file-read` audit row written before the first byte - and the same handler, store API and auditor are built complete for media and slides.**

## Performance

- **Duration:** ~3 h wall clock on a shared, loaded host (timings are indicative only)
- **Tasks:** 3 of 3
- **Commits:** 6 code commits + this SUMMARY
- **Files:** 10 (4 modified, 6 created), +2,448 / -11 lines

## What shipped

### Task 1 - tracer (real lane)
- `db/dbFiles.js`: `DEAL_FILE_KINDS`, `dealFilesDir(dealId, kind?)` - the ONLY place a deal-file path is built (throws for an id failing the case-sensitive `DEAL_ID_RE` and for an unknown kind).
- `db/dealFiles.js` (new): the whole store API (below), `[security]` header explaining R1-06 / R1-10.
- `lib/fileReadAudit.js` (new): `createFileReadAuditor` per PD-5, complete.
- `server.js`: `// ---- Deal files (SAFE-04 / D-14-02) ----` section before the Communications hub: `app.fileReadAuditor`, `app.fileReadClock` seam (ignored in real mode), `serveDealFile(kind)` and the three `app.get('/api/files/<kind>/:file')`. `POST /api/communications/send` lane split (`deal` / `demo` / `refused`).
- `lib/readPolicy.js` + `DEPLOYMENT.md`: the three READ rows, same commit, same positions.
- `test/helpers/deal-files-server.js` + the tracer rows of `test/deal-files-route.test.js`.

### Task 2 - negative matrix
Real child: no cookie 401 `{error:'Login required.',authRequired:true}`, employee of A 403 `Your role cannot view this information.`, il2 bound to B (member of A) 404, unbound 404, unbound real-mode send 409 exact body with nothing written. In-process dev app: all three kinds through the one handler, media record + URL gate, symlink never followed, encoded/case/Windows spellings with an fs-call spy (positive control included), Range / conditional headers never 206/304, per-role drift, `path.win32` matrix, win32-gated live row (skipped here).

### Task 3 - audit completion + store completion
Unit + route proofs of the fold/window/sweep/cap/no-swallow semantics, busy -> 503 with zero bytes, `unlinkDealFile`, `kindBytes`, `removeDealFiles` (event before unlink, EBUSY -> `SQLITE_BUSY_FSLOCK`), `demoLaneDir`, the `MA_DEMO_SENT_EMAILS_DIR` mount, and the deal-lane busy cleanup.

## Contract for waves 2-4 (14-02..14-10)

### File-store layout
```
<DEALS_DIR>/                      MA_DEALS_DIR, else <DATA_DIR>/deals   (gitignored: data/deals/, data/real/)
  <dealId>.db                     the deal database (unchanged)
  <dealId>.files/                 0700   dbFiles.dealFilesDir(dealId)
    communications/               0700   dbFiles.dealFilesDir(dealId, 'communications')
      comm_<id>.html              0600
    media/        media_<id>.<png|jpg|jpeg|webp|pdf>
    slides/       slidefile_<id>.<html|htm|pdf|png|jpg|jpeg|webp>
    (temp files: .<name>.<8 hex>.tmp - never matched by the route regex, never counted)
```
No new table, no schema change - committed databases are byte-identical. `data/deals/*` is already excluded from `download-zip` and `.gitignore`.

### Name regexes as shipped (PD-2; case-SENSITIVE, applied to the Express-decoded `:file`)
| kind | regex |
|---|---|
| communications | `^comm_[a-z0-9]{1,64}\.html$` |
| media | `^media_[a-z0-9]{1,64}\.(?:png\|jpg\|jpeg\|webp\|pdf)$` |
| slides | `^slidefile_[a-z0-9]{1,64}\.(?:html\|htm\|pdf\|png\|jpg\|jpeg\|webp)$` |

`fileId` = name minus extension. Comm and media fileIds ARE the record ids, so mint them as `newId('comm')` / `newId('media')` (`newId('slidefile')` for slides) and append `.<ext>`.

### `db/dbFiles.js`
- `DEAL_FILE_KINDS` - frozen `['communications','media','slides']`
- `dealFilesDir(dealId, kind?) -> string` (throws `rejected invalid dealId` / `rejected invalid file kind`)

### `db/dealFiles.js` exports
| export | signature / behaviour |
|---|---|
| `FILE_KINDS` | `{ communications|media|slides: { prefix, exts[], nameRe, clearanceScoped:false } }` (Phase 18 seam: flag only) |
| `isFileName(kind, name)` | boolean; true only for a known kind and an exact minted name |
| `extOf(name)` | extension, no dot (name must already pass `isFileName`) |
| `fileLane(dealContext)` | `{lane:'deal',dealId}` (deal-bound, every mode) / `{lane:'demo'}` (demo store, NOT real mode) / `{lane:'refused'}` |
| `DEAL_REQUIRED_BODY` | frozen `{ error: 'Choose a deal first: files are kept with a deal.', dealRequired: true }` - send as **409**, no `conflict` key |
| `writeDealFile(dealId, kind, name, buffer)` | `{ path, bytes, sha256 }`; temp(0600,wx) -> fsync -> `link` no-overwrite (EEXIST rethrown; copyFile EXCL where links unsupported); `assertTestIsolation` first; throws for bad id/kind/name/non-Buffer; never leaves a temp |
| `openDealFile(dealId, kind, name)` | `{ fd, size }` or `null`; regex first (no fs call on a bad name), plain-dir lstat, file lstat, `O_NOFOLLOW`, fstat + dev/ino match. **Caller owns the fd** |
| `unlinkDealFile(dealId, kind, name)` | boolean; regex + containment + lstat regular file; symlink/dir/absent -> false untouched; failure logs one counts-only line (`[security] a deal file could not be removed (<CODE>)`) |
| `removeOnFailure(dealId, kind, name, write)` | runs `write()`; on throw unlinks the file and rethrows the SAME error. Use it for every "file first, then the record" site |
| `kindBytes(dealId, kind)` | bytes of regular files with minted names (dot/temp/strays ignored; absent dir 0) - the per-deal quota seam for 14-03/14-04 |
| `removeDealFiles(dealId, { recordEvent, trigger })` | `{removed:false}` (legacy / id failing DEAL_ID_RE / absent root: no event, no throw) or `{removed:true,count,bytes}`; calls `recordEvent({action:'deal-files-removed', after:{count,bytes,trigger}})` **before** the first unlink (a throwing recorder leaves every file); EBUSY/EPERM -> `recordEvent({action:'deal-files-remove-failed', after:{trigger,code}})` then throws `code: 'SQLITE_BUSY_FSLOCK'` (central 503). triggers: `deal-delete` \| `audit-purge` \| `rerun-finish`. `recordEvent` is required (TypeError otherwise) |
| `demoLaneDir(kind)` | `communications` = `MA_DEMO_SENT_EMAILS_DIR` \|\| `<repo>/public/sent_emails`; `media` = `MA_DEMO_MEDIA_DIR` \|\| `<repo>/public/uploads`; `slides` = `lib/slideUpload.slidesDir()`; resolved once per process; **throws in real mode** |
| `responseHeadersFor(kind, ext)` | `{ contentType, csp }`; `csp` null for PDF (keeps the app CSP) |
| `COMM_RESPONSE_CSP` | the D-14-02 communication CSP string |

### `lib/fileReadAudit.js`
`createFileReadAuditor({ windowMs = 900000, maxKeys = 10000, now = Date.now, write }) -> { record, sweep, flushAll, size, startSweeper, stopSweeper }`.
`record({ actor, dealId, kind, file, request }) -> boolean` (true = an immediate row was written). Row: `{ actor:{username,role,sessionId}, action:'deal-file-read', dealId, subject:'<kind>/<file>', after, request }`; `after` is `{kind,file,count:1}` (+ `untracked:true` on overflow) or `{kind,file,count:n,folded:true,windowStartedAt}`. The row lands in audit.db (`partition: 'control'`, `deal_id` set, `row_id` = subject). A throwing `write` propagates and advances nothing. Sweeper interval = `min(windowMs, 60 s)`.
On the app: `app.fileReadAuditor`; test seam `app.fileReadClock = () => Date|ms` (ignored when `IS_REAL_MODE`).

### Routes and policy
- `GET|HEAD /api/files/communications/:file`, `/api/files/media/:file`, `/api/files/slides/:file` - behind the consolidated /api gate (401 no session; role-read 403; resolver bind 403 already done).
- Order: regex -> 404; `req.dealContext.kind !== 'deal'` -> 404; record check (comm: `communications` or `customCommunications` record `id === fileId` AND `htmlEmailPath === '/api/files/communications/'+name`; media: `media` record `id === fileId` AND `url === '/api/files/media/'+name`; slides: none) -> 404; `openDealFile` -> 404; audit; headers; stream. Every refusal is the fixed `{error:'Not found'}`, unaudited.
- **Therefore a media/slide write plan must store, in the deal DB, a record whose `id` is the minted fileId and whose `url` is `/api/files/media/<name>` (media) before the file is readable.**
- Exact headers on 200 (GET and HEAD): `Content-Type: text/html; charset=utf-8` (kind/ext table), `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Disposition: inline; filename="<name>"`, `Content-Length`; `Content-Security-Policy` = communications `sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'`, html/htm/png/jpg/jpeg/webp `SLIDE_SANDBOX_CSP`, **pdf: the app CSP untouched**. `Content-Security-Policy-Report-Only` removed whenever a CSP is replaced. Never `ETag`, `Last-Modified`, `Accept-Ranges`, `Content-Range`; `Range`/`If-*` are ignored (always 200, never 206/304).
- `lib/readPolicy.js`: `/api/files/communications` (STAFF, after `/api/communications`), `/api/files/slides` (ALL, after `/api/slides`), `/api/files/media` (ALL, after `/api/media`); DEPLOYMENT.md READ table carries the same three rows. Later plans' prose belongs to 14-09.
- `POST /api/communications/send`: `fileLane` -> `refused` 409 `DEAL_REQUIRED_BODY` before any write; `deal` -> `writeDealFile` then the record (`htmlEmailPath: '/api/files/communications/<id>.html'`, `fileBytes`, `fileSha256`), cleaned up via `removeOnFailure` if the record write fails; `demo` -> legacy path, record shape unchanged.

### Test helper (`test/helpers/deal-files-server.js`)
`startFilesServer({ dir, mode: 'real'|'dev', env, timeoutMs })` -> `{ base, port, tokens, dataDir, dealsDir, dealIds:{A,B}, usernames, request(path,{token,method,body,headers}), stop() }`. Deals `deal_filesa` (members files-il, files-il2, files-pmo, files-emp) and `deal_filesb` (files-il2); tokens `il, pmo, emp, adminA` (bound A), `il2` (bound B), `admin` (unbound). `request()` uses `node:http` with exact path bytes and `Accept-Encoding: identity` by default; returns `{status, headers, rawHeaders, buffer, text, body}`. Also `publicTreeHash(root?, {exclude})`, `publicTreeContains(needle, root?)`, `rawRequest(port, method, path, headers, bodyBuf)`. Do **not** assert a whole-tree `public/` hash inside the parallel full suite - see deviation 2.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] busy-503 structural contract rejected a try/finally around `writeDb`**
- **Found during:** Task 3 (full-suite run)
- **Issue:** `test/busy-503-contract.test.js` scans every `try` containing a storage call and requires an `isBusyError(` guard in its catch body; the deal-lane cleanup I first wrote in `server.js` (catch-and-rethrow, then try/finally) was flagged.
- **Fix:** moved the cleanup into `dealFiles.removeOnFailure(dealId, kind, name, write)`, which rethrows the original error object; `server.js` has no new try around a storage call.
- **Files:** db/dealFiles.js, server.js, test/deal-files-store.test.js (+1 test)
- **Commit:** 9d17c82

**2. [Rule 1 - Bug, in my own test] whole-tree `public/` hash is not stable inside the parallel full suite**
- **Found during:** Task 3 (full-suite run: the tracer's "public/ tree is byte-identical" row failed once)
- **Issue:** other suites legitimately write `public/sent_emails` / `public/uploads` while `node --test` runs files in parallel, so a before/after hash of all of `public/` measures their writes.
- **Fix:** the hash now excludes exactly those two legacy writable lanes, and "nothing of THIS run reached public/" is asserted by content: a per-run marker string must appear in no file under `public/` (`publicTreeContains`), at the end of the tracer and after the refused 409 send.
- **Consequence:** the plan's literal "sha256 tree hash of public/ is identical" is asserted for everything outside those two lanes; inside them, absence of the run's own content is asserted. A defect that wrote a different file into those lanes without this run's bytes cannot occur (the only writer is the comm send, whose body carries the marker).
- **Commit:** 9d17c82

**3. [Rule 2 - Missing critical functionality] stored file left behind when the record write fails**
- **Found during:** Task 3 design (file-first ordering)
- **Issue:** a refused/failed record write would leave a stored e-mail no record names; it would count against the deal's byte quota and never be reachable or removable (T-14-11).
- **Fix:** `removeOnFailure()` + a lock-the-deal-DB test (second connection `BEGIN IMMEDIATE` -> central 503, kind dir empty, retry succeeds).
- **Commit:** 9f069ed, 9d17c82

**4. [Observation, no code change] non-canonical `.html` spellings are answered before the gate**
The Phase 12 terminal `.html` middleware (WR-B01) answers any percent-encoded / backslash / dot-segment path that ends in `.html` with a plain-text `404 Not found`, before the `/api` gate and therefore even for an unauthenticated caller. Spellings that do not end in `.html` (`.png`, `.pdf`, or an `.html` with a trailing `.`/space/`::$DATA`) reach the route's JSON 404. Both bodies are fixed and echo nothing; the tests accept exactly those two bodies.

### Auth gates
None.

## TDD Gate Compliance

- **Task 1** (type=tracer): RED commit `ee8f2d3` (target test failed on `htmlEmailPath` still `/sent_emails/...`; `check tdd-red-evidence` -> `RED_EVIDENCE_OK`), GREEN `1c5ce77`.
- **Task 2**: the plan has Task 1 deliver the complete handler, so every Task 2 row was green on arrival (one row failed only because of a wrong test assumption about the 404 body, deviation 4). There is therefore no RED commit for the negative matrix; `c49881b` is `test(...)`. To prove the rows have teeth I applied 8 single-point mutations to the shipped code (record check removed, media URL equality removed, symlink guards removed, audit call removed, CSP not replaced, 409 removed, ETag added, case-insensitive regex + record check ignored) - **each was caught by at least one row**, then the files were restored.
- **Task 3**: RED `9993d50` (store API / demo lane / busy cleanup rows failed: `removeDealFiles is not a function`, override ignored, file left behind; `RED_EVIDENCE_OK` for three target tests), GREEN `9f069ed`. The auditor unit/route rows were green on arrival because the plan builds `lib/fileReadAudit.js` complete in Task 1; 13 mutations (folded reads not counted, no window, write swallowed, cap off, sweep keeps entry, event after unlink, symlink unlink, kindBytes counts temps, busy remap removed, `legacy` not a no-op, override mount removed, orphan cleanup removed, demoLaneDir allowed in real mode) were each caught.

## Issues Encountered
- The environment has no git identity; commits used a one-shot `git -c user.name/user.email` matching the repository's existing author (global config untouched).
- Two RED/mutation runs wrote stray `public/sent_emails/comm_*.html` files (the legacy demo lane writes under the repo when no override is set); they were removed individually and `git status --porcelain -- data public` was empty after every verify.

## Verification
- Task verifies: `node --test test/deal-files-route.test.js test/deployment-role-matrix.test.js test/read-policy-coverage.test.js` (15/15), `... path-canonical-gate no-get-mutates auth-route-inventory` (34 pass, 1 skip), `... deal-file-read-audit deal-files-store deal-files-route` + full suite.
- **Full suite at the end (measured under load, indicative timing): 1772 tests, 1770 pass, 0 fail, 2 skipped (the pre-existing skip + the win32-gated live row), ~35.5 s.** Baseline was 1728 / 1727 / 0 / 1; +44 tests. The known intermittent soak smoke did not fail.
- `git status --porcelain -- data public` empty.

## Known stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-01..T-14-11). New surface is exactly the three `/api/files/*` GETs and the dev/demo-only `MA_DEMO_SENT_EMAILS_DIR` static mount (never mounted in real mode).

## Hand-offs / not done here (by design)
- `DELETE /api/communications/:id` still resolves `htmlEmailPath` under `public/`: for a deal-lane record it unlinks nothing and the stored e-mail stays in the deal store until the deal is deleted (14-02).
- Media and slide WRITES (quota via `kindBytes`, 415/413, lanes) and the `MA_DEMO_MEDIA_DIR` static mount: 14-03 / 14-04. `/sent_emails` and `/uploads` are still served in real mode by the public static root until 14-05.
- Wiring `removeDealFiles` into `purgePartition` / deal delete / rerun: 14-09 (the return value maps onto its outcomes). 14-09 also owns the Phase 14 DEPLOYMENT.md prose.
- The comm record check uses `readCollections([...])` (parses both comm collections per read), as the plan specifies; fine at deal-team volume, a projection read is a later optimisation if a deal accumulates thousands of e-mails.

## Next Phase Readiness
Wave 2 (14-02..14-08) can call the store API, route, auditor, READ rows and child-server helper above without further edits to `db/dealFiles.js`/`lib/fileReadAudit.js` (PD-1: those two files are owned here; 14-03's `/uploads` mount and 14-05's guard land in `server.js` regions disjoint from this plan's).

---
*Phase: 14-deal-files-limits-legacy-hazards*
*Completed: 2026-10-12*

## Self-Check: PASSED
- Files present: db/dbFiles.js, db/dealFiles.js, lib/fileReadAudit.js, lib/readPolicy.js, server.js, DEPLOYMENT.md, test/helpers/deal-files-server.js, test/deal-files-route.test.js, test/deal-file-read-audit.test.js, test/deal-files-store.test.js.
- Commits reachable from HEAD: ee8f2d3, 1c5ce77, c49881b, 9993d50, 9f069ed, 9d17c82.
