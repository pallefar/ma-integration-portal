---
phase: 14-deal-files-limits-legacy-hazards
plan: 02
subsystem: deal-files / communications lifecycle / browser proof runner
tags: [security, deal-files, comms, playwright, windows-aliasing, record-then-file, tracer]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "plan 14-01: db/dealFiles.js store API (fileLane, isFileName, unlinkDealFile, demoLaneDir, DEAL_REQUIRED_BODY), GET /api/files route, comm send deal lane, test/helpers/deal-files-server.js"
provides:
  - "scripts/uat/phase14-files.js - the Phase 14 browser proof runner (lanes real/dev/demo-open, scenario auto-discovery, committed-DB + real public/ tree + git-status guards); 14-10 adds scenarios without editing it"
  - "commLink scenario: the SameSite=Strict session STOP gate - PASSED (cookie carried on the target=_blank popup)"
  - "demoEmail scenario: tracked showcase e-mail byte-identical, dev + demo-open"
  - "DELETE /api/communications/:id per lane: 409 refusal, record-then-file, name-only containment (deal + demo), no public/ path join"
  - "test/deal-files-comms.test.js (12 tests, 1 win32-gated skip)"
affects: [14-09, 14-10]

plan_head_before: a7a5744c53346ca3c1243111a00728397a2ecc8a
plan_head_after: 24b6a6e5075f2b8ec2779c40ab5a1a033451fc7a

actuals:
  tokens: 18000    # chars/4 over the added lines of scripts/, test/, server.js (72,218 chars)
  tasks: 2
  commits: 4       # MEASURED: git rev-list --count a7a5744..24b6a6e (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "record-first-then-file delete with an unlinkDealFile / lstat-in-lane-dir second step"
    - "stored path -> basename -> dealFiles.isFileName (one regex) -> resolve inside the lane dir -> dirname equality -> lstat regular file"
    - "second-OS-process BEGIN IMMEDIATE lock holder (stdin-released) for ordering proofs"
    - "browser cookies stored with the server's own attributes (HttpOnly; SameSite=Strict) so Chromium applies real same-site rules"

key-files:
  created:
    - scripts/uat/phase14-files.js
    - scripts/uat/phase14-scenarios/comm-link.js
    - scripts/uat/phase14-scenarios/demo-email.js
    - test/deal-files-comms.test.js
    - .planning/phases/14-deal-files-limits-legacy-hazards/evidence/14-02/ (README.md, 2 logs, 11 JPEGs)
  modified:
    - server.js

key-decisions:
  - "STOP gate result: Chromium DOES send the SameSite=Strict ma_session on the target=_blank navigation (IL admin console and PMO console, 1440 and 390) - the route design stands; no token / SameSite workaround needed"
  - "Delete order is record (writeDb) THEN file; a refused record write leaves both in place (proved with a second OS process holding the deal DB write lock)"
  - "A stored htmlEmailPath is only ever reduced to a name that must pass dealFiles.isFileName - no second regex, no path.join(public, htmlEmailPath)"

requirements-completed: []   # SAFE-04 is completed by 14-02..14-05, 14-09, 14-10 together (14-01 summary); this plan delivers the comms half + the browser gate

coverage:
  - id: C1
    description: "Real lane: the comm link, clicked from the IL/PMO ledger, carries the SameSite=Strict session; popup 200 + comm CSP + subject visible; deal-B IL 404, anonymous 401, employee 403"
    requirement: SAFE-04
    verification:
      - kind: browser
        ref: "evidence/14-02/p14-comm-link.log (32 PASS, EXIT=0)"
        status: pass
    human_judgment: false
  - id: C2
    description: "dev + demo-open: showcase e-mail served anonymously, bytes equal the committed git blob; runner guards unchanged"
    requirement: SAFE-04
    verification:
      - kind: browser
        ref: "evidence/14-02/p14-demo-email.log (12 PASS, EXIT=0)"
        status: pass
    human_judgment: false
  - id: C3
    description: "Deal lane delete: record first, then file, 404 afterwards; missing file still 200; refused record write leaves record + file; failed send leaves no orphan"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-comms.test.js (deal lane tests 1-5)"
        status: pass
    human_judgment: false
  - id: C4
    description: "Real mode non-deal send and DELETE answer 409 exactly DEAL_REQUIRED_BODY and touch neither the deal tree nor public/"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-comms.test.js#real mode, non-deal resolution"
        status: pass
    human_judgment: false
  - id: C5
    description: "Demo lane containment + Windows spelling matrix (path.win32 simulation, win32-gated live row)"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/deal-files-comms.test.js (demo lane, deal hostile, W-2 matrix, W-2 live [skipped off win32])"
        status: pass
    human_judgment: false

duration: ~2.5h wall (loaded host)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 02: Comm links under the SameSite session, delete lifecycle and containment Summary

**The browser STOP gate passed first and on the real lane: a staff member clicking a `target=_blank` communication link sends the SameSite=Strict `ma_session` cookie and gets the stored e-mail (200, comm CSP), while a different deal is 404, anonymous 401 and an employee 403; on top of that, comm delete is now record-then-file, refuses real-mode non-deal calls with 409, and can no longer be steered to any file outside its lane by a stored path.**

## Task results

### Task 1 (tracer) - runner + commLink + demoEmail
- `scripts/uat/phase14-files.js`: a NEW runner modelled on `phase13-xss.js` (that file is untouched). Lanes `real` / `dev` / `demo-open`; scenarios auto-discovered from `scripts/uat/phase14-scenarios/*.js`; dev/demo-open children get temp `MA_DEMO_SENT_EMAILS_DIR`, `MA_DEMO_MEDIA_DIR`, `MA_SLIDES_UPLOAD_DIR` so nothing writes `public/`.
- **STOP gate: PASSED.** Every popup document request carried `ma_session`, answered 200 with exactly the D-14-02 comm CSP, `no-store`, `nosniff`, subject visible. No PD-10 fallback was needed.
- demoEmail: showcase e-mail byte-identical to `git show HEAD:public/sent_emails/comm_1783454326531.html` (4,965 bytes) in both lanes; clicked through from the showcase PMO ledger in demo-open.

### Task 2 (tdd) - delete lifecycle
- RED `f6627b2`: 4 of 12 tests failed on the planned assertions (stored file left behind after delete, real-mode unbound DELETE 200 instead of 409, override-dir file not removed, retry delete leaves the file).
- GREEN `24b6a6e`: `DELETE /api/communications/:id` rewritten around `dealFiles.fileLane()`.

## Scenario x lane x result

| Scenario | Lane | Result | Log |
|---|---|---|---|
| commLink | real | PASS (32/32), EXIT=0 | `evidence/14-02/p14-comm-link.log` |
| demoEmail | dev | PASS (3/3 + guards), EXIT=0 | `evidence/14-02/p14-demo-email.log` |
| demoEmail | demo-open | PASS (5/5 + guards), EXIT=0 | same |
| guards (every run) | all | committed data/demo.db + control.db sha256 identical; real-lane `public/` tree hash identical (`52b698cb...`); `git status --porcelain -- data public` clean | in each log |

Playwright used: `playwright@1.63.0` at `/Users/te451223/GTA Project/02-INITIAL-OUTCOME/4-build/GTA Intelligence app/node_modules/playwright` (orchestrator wave rule 5), its own cached Chromium rev 1243, no `executablePath`, no install. The plan's host path (`/Users/karstenhaldan/.cache/ma-playwright/...`) does not exist on this machine.

## Runner ctx API (for 14-10)

`node scripts/uat/phase14-files.js [--scenario n]... [--lane real|dev|demo-open]... [--out dir] [--headed] [--csp-mode enforce|report-only] [--scenario-dir dir]`; `PLAYWRIGHT_PATH` + `AXE_CORE_PATH` exported; exit 0/1/2. A module exports `{ name: async (ctx) => {}, __lanes: ['real'] }` (array = every scenario of the module; `{ name: [lanes] }` per scenario; default `['dev']`).

`ctx`: `lane, base, outDir, tmp, dataDir, sentEmailsDir, mediaDir, slidesDir, browser, repoRoot, cspMode, viewports{desktop,phone}`
- `fixture()` -> `{ lane, dealId (=dealA), dealA, dealB, users: { admin, il, il2, pmo, emp } }`, each `{ username, role, cookie }`. real AND dev (verified in dev: deals created, comm send 201 into the deal store). Accounts `p14.il`, `p14.il2` (hrbp), `p14.pmo`, `p14.emp`; deal A {il, il2, pmo, emp}, deal B {il2}; admin/il/pmo/emp bound to A, il2 bound to B. demo-open: every user is anonymous (`cookie: null`) except admin.
- `api(cookie, method, path, body, headers)` -> `{ status, json, text, headers }`; `loginFull`, `adminCookie()`, `createAccount()`, `publishedDemoPassword()`.
- `newPage({ cookies, width, height })`: cookies are stored `HttpOnly; SameSite=Strict`; `page.reqLog` = one entry per context request (popups included): `{ method, url, type, frame, status, failed }` plus non-enumerable `.req` / `.res` (`await entry.req.allHeaders()` shows the real `cookie` header). `page.externalBlocked`, `page.pageErrors`, `page.dialogs`.
- `check(name, cond, detail)`, `pass`, `fail`, `shot(page, name, quality=60)` (JPEG into `--out`), `settle(page, ms)`, `publicHash()` (the 14-01 `publicTreeHash()` algorithm), `gitShow(spec)` -> Buffer, `say`, `sleep`.
- Guards run around the whole invocation; the real-lane `public/` hash around every real child. POST /api/settings/new-ma is never called.

## server.js regions edited (merge hot spots for the orchestrator)

Only the body of `app.delete('/api/communications/:id', ...)` (4 hunks, base line numbers ~9508-9532 -> ~9509-9568): `@@ -9508,0 +9509,21 @@` (comment block + `fileLane` refusal), `@@ -9512 +9533 @@`, `@@ -9514,10 +9535 @@` (old join-and-unlink removed), `@@ -9530,0 +9543,26 @@` (post-write per-lane file removal). `app.post('/api/communications/send'` is NOT edited: 14-01 already wrapped the record write in `dealFiles.removeOnFailure()` and added the 409 refusal, so the plan's "wrap the record write" action was already satisfied (the new tests prove it with a second OS process).

## What 14-09 / 14-10 can rely on
- `scripts/uat/phase14-files.js` + `ctx` above; 14-10 drops scenario files into `scripts/uat/phase14-scenarios/`.
- DELETE of a comm in a deal store removes `<id>.files/communications/<name>` only for a record whose `htmlEmailPath` is exactly `/api/files/communications/<isFileName>`; legacy `/sent_emails/...` paths inside a deal store lose the record and unlink nothing.
- A record delete never fails because its file is missing or un-removable (200; counts-only warn for non-ENOENT demo-lane errors).
- Evidence README convention: `evidence/14-02/README.md` maps file -> acceptance item.

## Deviations from Plan

**1. [Rule 3 - Blocking] The plan's IL link surface does not exist in a deal-bound session**
- **Found during:** Task 1 (first commLink run timed out waiting for the link)
- **Issue:** the plan has the IL click the link in "the dashboard communications view". In a deal-bound session `public/js/dashboard.js` (D-19 dispatcher) renders the deal home and never runs the demo communications hub (`#hrbp-comm-ledger-container`), so no such list exists for a real-lane IL. Likewise the showcase e-mail's sender is a PMO role, so the demo-open showcase ledger is the PMO console, not the dashboard hub.
- **Fix:** the IL opens the link from its own ledger - the admin console Communications tab (hrbp may open `admin.html`, D-02; `#comm-ledger-container`) - and the PMO from `pmo.html` (`#pmo-comm-ledger-container`); both at 1440 and 390. demoEmail clicks through from `pmo.html` in demo-open. Same user gesture (`target=_blank` click), same assertions, more surfaces than planned.
- **Files:** scripts/uat/phase14-scenarios/comm-link.js, demo-email.js (README.md notes it)
- **Commit:** 4a7ea14

**2. [Rule 3 - Blocking] Playwright path**
- The plan's `/Users/karstenhaldan/.cache/ma-playwright/...` and `/Users/karstenhaldan/cv/node_modules/axe-core` do not exist on this host; the orchestrator's wave rule 5 paths were used (both `test -d` OK). Not a skip, install or different package.

**3. [Observation] `*.log` is gitignored**
- The two evidence logs were added with `git add -f` (commit 40b820a), exactly as the Phase 13 evidence logs are tracked (51 tracked `evidence/**/*.log`). Plan acceptance reads the logs from the tree.

**4. [Scope] No change to `POST /api/communications/send`**
- Already complete from 14-01 (see regions above); only tests were added for it.

### Auth gates
None.

## TDD Gate Compliance (Task 2)
- RED `f6627b2` `test(14-02)`: 4 failing rows, each on the planned assertion (not a crash/import fault): deal-lane `the file is gone from the kind directory`, ORDER retry `assert.ok(!fs.existsSync(file))`, real-mode `200 !== 409`, demo-lane `the demo-lane file was removed from the override dir`. Semantic assessment: all four failed because the old handler resolved the stored path under `public/`, which is the defect.
- GREEN `24b6a6e` `feat(14-02)`: all 12 rows pass (11 + 1 win32 skip).
- Mutation proofs (reverted, tree clean): (a) demo-lane regex + dirname check removed -> the traversal and Windows-spelling rows fail (canary deleted); (b) file unlinked BEFORE the record write -> the ORDER row fails (`the file survived: it is unlinked only AFTER the record write succeeded`).

## Verification
- `node --test test/deal-files-comms.test.js test/deal-files-route.test.js test/client-authz-hiding.test.js`: 92 tests, 90 pass, 0 fail, 2 skipped.
- Full suite at the end: **1784 tests** (baseline 1772 + 12 new), **3 skipped** (2 baseline + the win32 live row). Seven full runs on this loaded host: one run with 0 failures (1784 tests), runs with 1 failure (1780 pass) twice, one run with 2 failures (1779 pass; failures not captured), and two runs with 0 failures that carried a temporary duplicate of `audit-lifecycle.test.js` for debugging (1800 tests, 1797 pass, 3 skipped; the copy was deleted). A run with `test/deal-files-comms.test.js` moved out: 1772 tests, 1770 pass, 0 fail, 2 skipped (= baseline). `git status --porcelain -- data public` empty after every run.
- **Known intermittent under load (not a defect of this plan's code path):** `audit-lifecycle.test.js` `lifecycle (j): sealing a deal with no partition file...` failed in two full runs with `fetch failed` (an in-process loopback `fetch`, no assertion reached; passes alone and when run in parallel with this plan's test file). It touches no communications or file code; the handler under change is `DELETE /api/communications/:id` only. The first full run also showed 2 failures I did not capture; later runs did not reproduce them. Recorded, not edited.

## Known stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-20..T-14-26): T-14-20 (delete traversal / Windows alias), T-14-21 (no orphan), T-14-22 (real mode refused before any write), T-14-23 (STOP gate passed, no token workaround), T-14-24 (guards in every run), T-14-25 (synthetic names, passwords redacted, cookie values never logged) are mitigated and evidenced above.

## Self-Check: PASSED
- Files present: scripts/uat/phase14-files.js, scripts/uat/phase14-scenarios/comm-link.js, scripts/uat/phase14-scenarios/demo-email.js, test/deal-files-comms.test.js, evidence/14-02/{README.md,p14-comm-link.log,p14-demo-email.log}.
- Commits reachable from HEAD: 4a7ea14, 40b820a, f6627b2, 24b6a6e.
