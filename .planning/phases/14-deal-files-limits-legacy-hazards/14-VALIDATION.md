---
phase: 14
slug: deal-files-limits-legacy-hazards
status: signed-off-with-open-items   # 2026-10-12: G-1 CLOSED (perf passes on a quiet host); G-2 (evidence size cap), G-3 / G-4 (Phase 13 runner) and G-5 (Phase 10 runner) are recorded, not fixed - see "Gaps found by the final-tree runs"
nyquist_compliant: true
tree: "23288e0 (main after plans 14-01..14-09) - the final Phase 14 tree; plan 14-10 adds proof tooling and documents only"
host: "macOS arm64, 18 CPUs, Node v22.23.3, Playwright 1.63.0 + Chromium 1243, axe-core 4.13.0 (read-only installs of another project); NOT idle for most of the session - another VM / Docker stack and chat clients held load average 5-16 (63 at one moment); the perf pass and attempt 3 of the gate ran when it dropped to 3-7"
suite: { tests: 1881, pass: 1876, fail: 0, skipped: 5, runs: 21, note: "the final record (suite-final.log) plus the 20 runs of gate attempt 3; Phase 13 final was 1,728 tests and Phase 12 final 1,459, so Phase 14 added 153 over Phase 13; the five skips are the win32-only live rows and the one pre-existing skip" }
gate: { verdict: "GATE PASS runs=20 (third attempt; attempt 1 failed at run 16 on the wall-clock sanitizer test WR-A06 at host load 63, attempt 2 at run 10 on the load-sensitive soak-correlator 2-process smoke; both kept as gate-attempt*-fail.log)", runs: 20, per_run: "1,876 pass / 0 fail / 5 skipped, 35-39 s", isolation: "every file under data/ byte-identical before/after (sha256; the Phase 14 runner's sidecar rule: -shm ignored, empty -wal == absent)", command: "node scripts/test-gate.js --runs 20 --no-soak (wrapped in uptime + snapshot)" }
soak: { verdict: PASS, acknowledged: 10488, lost: 0, audit_rows: 10488, bounded_503: 0, committed_but_unaudited: 0, conflict_lane: "991 acknowledged / 2090 x 409 / 0 x 503", chain: "verifies, rows=11481", config: "npm run soak as committed: 3 processes / 120 s" }
perf: { verdict: "PERF PASS (attempt 3, quiet host, load average 3-4); attempts 1 and 2 on a loaded host failed load-40 and the unmodified Phase 13 head fails identically there", write: "PASS raid 12.8 / task 5.8 ms, 1.0 audit row per create, 0 per reorder (Phase 13 final 13.7 / 5.2)", list_reads: "PASS p95 106.8 / 108.6 / 114.7 ms (Phase 13 final 103.2 / 104.1 / 101.8)", load_40: "PASS p99 96.2 / 88.6 / 87.7 ms, fresh deal per run (Phase 13 final 88.0 / 85.9 / 91.0; budget 100)", pack: "PASS worst p99 9.2 ms, second request 429 (Phase 13 final 6.6)", loaded_host: "attempt 1: load-40 110.9 / 108.6 / 115.2, one pack round 59.6; attempt 2: load-40 108.5 / 121.6 / 204.2; Phase 13 head on the same loaded host: load-40 108.9 / 145.9 / 124.3" }
runner_p14: { verdict: "213 PASS / 0 FAIL, EXIT=0", scenarios: "dealFilesReal, staticGuard, legacyHazards, demoUnchanged, commLink, demoEmail", lanes: "real / dev / demo-open, product CSP default (enforce)", guards: "committed data/demo.db + control.db sha256 identical, real-lane public/ tree hash identical, git status -- data public clean" }
runner_p13: { enforce: "894 PASS / 4 FAIL (EXIT=1)", report_only: "894 PASS / 4 FAIL (EXIT=1) - the same four checks", gaps: "G-3 (slideSpellings@real, mediaUpload@real: stale /uploads URL-shape assertions) and G-4 (demoWalk@demo-open: admin tab system, 2 lines)", violations_where_readable: 0, canary_hits: 0, previous: "Phase 13 final 877 PASS / 8 FAIL (G-1, G-2 since closed by 13)" }
phase9_walk: { normal: "350 PASS / 0 FAIL", demo_open: "18 PASS / 0 FAIL" }
phase10_walk: { result: "693 PASS / 2 FAIL (Phase 13 final 689 / 6; Phase 12 final 695 / 0)", gap: "G-5: authz-phase11 'every read key true' counts Phase 14's new customLane access key (demoShowcaseUnchanged@dev karen, pmo)" }
smoke: { visits: 18, with_errors: 0, csp_violations: 0, axe_critical_plus_serious: 57, note: "informational (D-12-08); three new pages admin-settings, comm-link, deal-slide-overlay at 1440 and 390" }
needs_user_confirmation: ["Portable IMO App Package card removal (D-14-08 a): the one visible change in a logged-in demo build - default PROCEED", "How to dispose of G-3 / G-4 / G-5: each is a one-assertion amendment of a Phase 10 / 13 scenario (orchestrator gap closure), or the PRD wording"]
gaps: ["G-2 evidence directory 3,632 KB du vs the 2,500 KB cap (3,140 KB before 14-10: 14-08 2,512 KB, 14-02 600 KB)", "G-3 Phase 13 review-remediation.js real-lane assertions expect legacy /uploads URLs (2 checks)", "G-4 Phase 13 demoWalk@demo-open expects the External services panel that 13-QUICK-egress-panel-403 no longer fetches for an anonymous visitor (2 lines)", "G-5 Phase 10 authz-phase11.js access-map assertion does not know the customLane key (2 checks)"]
signed: 2026-10-12
plan: 14-10
---

# Phase 14 - Validation (Deal Files, Limits & Legacy Hazards)

Signed against the written contract: `.planning/reviews/v3.0/PHASE-14-PRD.md` (acceptance 1-7), ROADMAP Phase 14 success
criteria SC1-SC3, requirements SAFE-04 / SAFE-05 / SAFE-08, the locked decisions D-14-01..08 and the planner decisions
PD-1..PD-25 recorded in plans 14-01..14-10 (with the plan checker's W-/I- amendments). Every PASS names a test file (and
test name, with its line on this tree) or an evidence file with the line to look for. Anything not proven is stated in
"Gaps found by the final-tree runs" and "Open items". **No budget, threshold, existing scenario, script, test or product
file was changed by plan 14-10** (PD-24, threat T-14-102): its only changes are the four new scenario modules, three
smoke entries, the evidence directory, this file and `14-CARRY-INS.md` (`git diff --stat 23288e0..HEAD` is in
`14-10-SUMMARY.md`).

Evidence directory: `.planning/phases/14-deal-files-limits-legacy-hazards/evidence/` (`README.md` maps every file to its
acceptance item and gives the regeneration commands). Line numbers below are those of the committed logs.

## Evidence results on the final tree (this plan, 2026-10-12)

**Headline.** Every Phase 14 control is proven on the final tree: all server-side tests, 213 browser checks of the Phase 14
runner across the three lanes, the 20x suite gate (third attempt), soak, the Phase 12 budgets (on a quiet host), smoke,
both Phase 9 walks. The Phase 13 runner (894 PASS in each CSP mode, zero CSP violations, zero canary hits) and the Phase 10
runner (693 PASS) each carry only assertions that predate a deliberate change (G-3, G-4, G-5): none is a Phase 14 product
defect, and they are recorded, not edited (threat T-14-102: scripts, thresholds and product files are frozen in this plan).
The host was loaded for most of the session, so three things needed retries - the budgets, the gate, and the load-sensitive
tests inside it - and every failed attempt is kept.

| Evidence | Result | File (line) |
|----------|--------|-------------|
| Phase 12 budgets, `npm run perf -- --assert` | **PERF PASS** (attempt 3, load 3-4): write 12.8 / 5.8 ms, list reads p95 106.8 / 108.6 / 114.7, load-40 p99 96.2 / 88.6 / 87.7, pack 9.2 ms + 429 | `perf.log` (PERF SUMMARY), `perf-summary.md` |
| Same on a loaded host | attempts 1 and 2: write + list reads PASS, load-40 OVER (3/3), one pack round OVER on attempt 1; the Phase 13 head fails load-40 identically | `perf-attempt1-fail.log` (102, 107), `perf-attempt2-fail.log`, `perf-phase13-head-baseline.log` (97), `perf-load40-cpuprof.txt` |
| Phase 14 runner, all scenarios x all lanes | **213 PASS / 0 FAIL**, EXIT=0 | `p14-all.log` (246) |
| `npm run smoke` | exit 0; 18 visits, 0 with errors, 0 failed requests, 0 console errors; axe 57 informational | `smoke.log` |
| Full suite 20x, no soak | **GATE PASS runs=20** (third attempt), 1,876 pass / 0 fail / 5 skipped per run, isolation PASS | `gate.log` (last lines) |
| Gate attempts 1 and 2 | run 16: `WR-A06 ... < 100 ms` 164.4 ms (bound 100) at load 63; run 10: soak-correlator 2-process smoke "1 of 2 server processes never became ready within 15s" - both known load-sensitive tests, kept, not reused as proof | `gate-attempt1-fail.log`, `gate-attempt2-fail.log` |
| `npm run soak` | **PASS**; 10,488 acknowledged, 0 missing, audit 1:1, 0 refused, chain verifies at 11,481 rows | `soak.log` |
| phase13-xss, `--csp-mode enforce` (explicit) | 894 PASS / **4 FAIL** (G-3 x2, G-4 x2) | `p13-enforce.log` (939) |
| phase13-xss, `--csp-mode report-only` (rollback proof) | 894 PASS / **4 FAIL** (the same four) | `p13-report-only.log` (939) |
| Phase 9 walk | **350 PASS / 0 FAIL** | `phase9-walk.log` (353) |
| Phase 9 walk `--demo-open` | **18 PASS / 0 FAIL** | `phase9-walk-demo-open.log` (21) |
| Phase 10 runner, all lanes | 693 PASS / **2 FAIL** (G-5) (Phase 13 final 689 / 6; Phase 12 final 695 / 0) | `phase10-walk.log` (710) |
| One more full suite (record) | 1,881 tests, 1,876 pass, 0 fail, 5 skipped, 38.0 s | `suite-final.log` |
| committed `data/demo.db` / `data/control.db` | sha256 unchanged by every run (runner guards + gate snapshot); `git status --porcelain -- data public` empty | `p14-all.log` (243-244), `p13-enforce.log` (936-937), `phase10-walk.log` (707-708), `gate.log` (isolation) |

Per scenario of the Phase 13 runner (both CSP modes identical): `ilWalk@real violations=0 endpoint=0 inpage=0` 53 checkpoints
(69); `egress@real requests=278 thirdPartyAttempts=0 violations=0`; `caching@real|dev statuses=200,401,403,404,409
pageLoads=10 violations=0`; `storedXss@real|dev|demo-open violations=0 canaryHits=0`; `demoWalk@dev violations=0 endpoint=0
inpage=0` 48 checkpoints, `failedSteps=0`; `demoWalk@demo-open violations=0 endpoint=0 inpage=0` 45 checkpoints, `failedSteps=1`
(G-4); `urlFields@real|dev violations=0`. Phase 13's earlier G-1 (`localStorage` marker after logout) and G-2 (demo-open
violation list read 403) no longer fail on this tree, and neither does Phase 13's G-3 (non-admin `/admin.html` egress 403).

### Gaps found by the final-tree runs (measured verbatim; nothing was edited to make them pass)

| # | What failed | Measured | Cause (read from the tree, not changed) | Effect on the contract | Fix lives in |
|---|-------------|----------|------------------------------------------|------------------------|--------------|
| G-1 | Phase 12 budgets on a loaded host | `load-40` p99 110.9 / 108.6 / 115.2 ms and 108.5 / 121.6 / 204.2 ms (budget 100) and one pack round 59.6 ms (budget 50) on attempts 1 and 2 (`perf-attempt1-fail.log` 102-107, `perf-attempt2-fail.log`); **identical failure on the unmodified Phase 13 head** under the same load: 108.9 / 145.9 / 124.3 ms (`perf-phase13-head-baseline.log` 97). **CLOSED**: attempt 3 on a quiet host, PERF PASS with the budgets unchanged | CPU saturation of the Phase 12 store read path by the 40-client profile on a shared host (`perf-load40-cpuprof.txt`: server idle 169 ms of 30,766 ms; `sqliteTransaction` 26.6 %, `readProjection` 15.5 %; Phase 14 code < 0.4 %) = 12-CARRY-INS #9 | none: budgets held on the final tree; the margin is thin (96.2 ms on run 1) | closed; re-run on an idle host before release |
| G-2 | evidence size cap | `du -sk` of the Phase 14 evidence directory **3,632 KB** vs the plan's 2,500 KB. It was 3,140 KB before 14-10 added anything (14-08: 2,512 KB of nine full-page JPEGs; 14-02: 600 KB); 14-10 added ~490 KB of logs and **no screenshot** (its JPEGs went to a scratch directory) and deleted nothing it did not create | 14-08 and 14-02 committed their JPEGs full-page / at quality 60 | none (documentation); acceptance 7's "admin console screenshots at 1440/768/390" is the committed `14-08/` set | orchestrator at merge: drop or down-scale `14-08/*.jpg`, or accept the cap as exceeded |
| G-3 | `slideSpellings@real` "the probe slide uploads (200, /uploads/slides/<name>.html)" and `mediaUpload@real` "POST /api/media with a PNG answers 200 and a /uploads/<name>.png URL" in both CSP modes | status 200, URL is now `/api/files/slides/slidefile_<id>.html` / `/api/files/media/media_<id>.png` (`p13-enforce.log` 176, 203; `p13-report-only.log` 176, 203). Every behavioural neighbour in the same scenarios PASSES: the slide is served 200 with the exact sandbox CSP before and after 15 spellings, all spellings 404, the PNG is served 200 `image/png`, DELETE removes it, the media list returns to baseline (177-196, 204-208) | `scripts/uat/phase13-scenarios/review-remediation.js` lines 452 and 541 assert the legacy `/uploads/...` URL in the real lane, whose sessions are deal-bound; D-14-04 / 14-03 / 14-04 deliberately return deal-store URLs. 14-04 amended `slide-sandbox.js` but not this module (plan-check I-3 named only slideSandbox) | none on the product: the assertion is stale, the behaviour is the designed one (acceptance 1, 5) | scenario amendment (real lane accepts `/api/files/slides|media/...`, as 14-04 did for slideSandbox) - orchestrator gap closure |
| G-4 | `demoWalk@demo-open` "admin tab `system` opens" (`waitForSelector('#egress-panel #egress-youtube')` timed out) and its roll-up "no walk step failed" in both CSP modes | `p13-enforce.log` 748, 755 (`failedSteps=1` of 45). All 44 other steps PASS, `violations=0 endpoint=0 inpage=0`. **Diagnostic**: a scratch clone of `23288e0` with ONLY commit `0d40675` (13-QUICK-egress-panel-403) reverted passes `demoWalk@demo-open` 56 PASS / 0 FAIL (`diag-demowalk-demo-open-egress-fix-reverted.log`) | `public/js/admin.js` `loadEgressPanel()` (13-QUICK-egress-panel-403, closing Phase 13's own G-3) fetches `/api/admin/egress` only for a verified admin, so an anonymous demo-open visitor never gets the panel the Phase 13 scenario waits for. Not a Phase 14 change | none on Phase 14; the demo-open showcase Settings tab renders without the External services panel by Phase 13's design | Phase 13 scenario (`csp-walks.js` line 144: do not require the panel when the visitor is not an admin) |
| G-5 | Phase 10 runner `demoShowcaseUnchanged@dev` karen and pmo: "/api/auth/me access map on the demo store: configWrite false, timeTravel true, every read key true (the showcase reads stay open)" | `phase10-walk.log` 497, 530 (`configWrite false, timeTravel true`; the admin actor, whose `customLane` is true, passes) | `scripts/uat/phase10-scenarios/authz-phase11.js` lines 895-897 take every access key except `configWrite` / `helpdesk` / `timeTravel` as a "read key" that must be true; Phase 14 (PD-22) added the server-computed `customLane` boolean, false for a non-admin. 14-08 amended the same pin in `test/client-authz-hiding.test.js` (WR-C06) but not this Phase 10 runner assertion | none on the product: `customLane` is an advisory capability, false is the designed value for these roles | scenario amendment (exclude `customLane` from the read-key set beside `configWrite` / `helpdesk` / `timeTravel`) - orchestrator gap closure |

## Needs user confirmation

1. **Portable-card removal (D-14-08 a, PRD "User confirmation needed", default PROCEED).** The "Portable IMO App Package"
   card disappears from the logged-in demo console too (the only visible change in a demo build; the DEMO_OPEN showcase
   and DEMO-RUNBOOK never used it). It is mandated by SAFE-08 / SC3 because the card's only action was the deleted
   whole-tree `download-zip`. Reversible by restoring the markup block removed in commit `d74fc9b`.
2. **How to dispose of G-3, G-4 and G-5.** Each is a one-assertion amendment of a Phase 10 / Phase 13 scenario that
   this plan may not edit (frozen); the alternative is to read the PRD wording as already covering them. G-4 belongs to Phase 13
   (its own quick fix against its own scenario); G-3 and G-5 are Phase 14 behaviour changes whose follow-through into older
   scenarios was missed by the plans.
3. Phase 13's open items (W-2 `frame-ancestors 'self'`, W-3 logout marker key) are not re-litigated here. Phase 14's
   overlay and comm popups frame / open same-origin documents under the shipped `frame-ancestors 'self'` and pass; no Phase 14
   scenario touches the logout marker.

## PRD acceptance

| # | Acceptance | Verdict | Proof |
|---|------------|---------|-------|
| 1 | Real lane, IL in deal A: comm send gives `/api/files/communications/<id>.html`, file under `<MA_DATA_DIR>/deals/<A>.files/` (0600/0700); GET 200 with exactly the D-14-02 headers (literal CSPs, no ETag, `Range` is a full 200); `public/` hash unchanged; no cookie 401; employee 403; IL bound to B 404; `COMM_...`, `%2e%2e%2f...`, `..%5c...`, `<id>.HTML`, `<id>.html.` 404 with an outside canary unread; real-mode non-deal writes/deletes 409 `dealRequired` | PASS | `test/deal-files-route.test.js` ("real lane: an IL bound to deal A sends a comm; the file exists only in the per-deal store and the record points at the gated route" 135, "GET and HEAD of the stored URL by the IL: exact D-14-02 headers, stored bytes, Range ignored" 160, "the public/ tree is byte-identical after the real-lane run" 200, "real lane callers: no cookie 401; employee of A 403 role-read; IL2 bound to B (a member of A) 404; unbound session 404" 209, "real lane: an unbound comm send is refused 409 with exactly the dealRequired body and writes nothing" 237, "in-process: wrong-case, encoded-traversal and Windows-ish spellings are 404 and never reach the outside canary" 386); `test/deal-files-comms.test.js` ("real mode, non-deal resolution: send and DELETE answer 409 exactly DEAL_REQUIRED_BODY..." 284); browser: `p14-all.log` `dealFilesReal@real` (33-62: 0600/0700 34, headers 37-40, Range 41, 404/401 matrix 44-51, comm roles 52-58, unbound 409 83-88) and `commLink@real` (6-32, the `target=_blank` click carries the session at 1440 and 390) |
| 2 | First read = 1 `deal-file-read`; 99 more in 15 min = +0; after the window the folded row (count 99) + a new row; busy audit gives 503 with zero body bytes; demo-store reads and unknown-id 404s = 0 rows | PASS | `test/deal-file-read-audit.test.js` ("route: first read -> 1 row; 99 more inside 15 min -> 0; the first read after the window writes the folded row then a new row" 272, "route: a busy audit write answers the central 503 with the JSON body only - zero file bytes - and the retry writes the row" 306, "route: unknown-id, wrong-deal and demo-store reads write 0 rows" 330, unit rows 76-222); `test/deal-files-route.test.js` ("the first read wrote exactly one control-plane deal-file-read row..." 182) |
| 3 | Real mode: `/sent_emails/comm_1783454326531.html`, `/SENT_EMAILS/...`, `/%73ent_emails/...`, `/js/../sent_emails/...`, `//sent_emails//...`, `/sent_emails./...`, `/uploads`, `/uploads/slides/<f>`, `/uploads/foo`, a symlink alias give 404 text/plain, never bytes or index.html; dev/demo: the tracked e-mail is anonymous 200, byte-identical | PASS | `test/static-guard.test.js` ("real mode: every spelling of /sent_emails and /uploads is a fixed 404 text/plain `Not found` (GET and HEAD, anonymous)" 183, "real mode: a symlink alias of public/sent_emails answers 404 (identity, not spelling)" 209, "dev and demo-open serve the tracked e-mail anonymously, byte-identical to its committed blob" 89); browser: `p14-all.log` `staticGuard@real` (24 spellings x GET + HEAD 108-155, 48/48 refused 156, signed-in 157-158, positive controls 159-160, browser documents 161-162), `staticGuard@dev` (204-208) and `@demo-open` (238-242): bytes equal `git show HEAD:public/sent_emails/comm_1783454326531.html` (4,965 bytes). The symlink alias is a unit/HTTP row (it needs a symlink inside `public/`; the scenario never writes the repository) |
| 4 | archive -> seal -> export -> retention (test clock) -> purge removes `<id>.files/`, event first; deal DELETE removes `<id>.db` + `<id>.files/`; reruns record nothing; route = CLI; simulated EBUSY gives 503, deal still registered | PASS | `test/deal-files-lifecycle.test.js` (10 tests: "delete (tracer): <id>.files/ is removed BEFORE <id>.db..." 194, "delete: EBUSY while removing the files -> fixed busy 503..." 251, "purge (route)..." 363, "purge (CLI)..." 418, "purge (route, EBUSY once)..." 445, "purge (CLI, EBUSY once)..." 475, "purge: a deal with files but no audit partition..." 551, structural 572); companions `test/audit-lifecycle-routes.test.js`, `test/audit-lifecycle.test.js`, `test/deal-lifecycle.test.js`, `test/busy-503-contract.test.js`. Windows EBUSY is simulated (carry-in #1) |
| 5 | Media `.svg/.html/.txt/.exe`, type mismatch, bad magic give 415; 10 MiB+1 or over quota 413; none writes. 2 MiB+1 to a non-allowlisted route 413 `body-too-large` + no-store, no stack log; Save-all recomputed from a demo.db snapshot (200; 4x <= default); 16 MiB+1 allowlisted 413; anonymous/employee 15 MiB `POST /api/media` 401/403 with the large parser never invoked; the inventory pins exactly three large-body routes; Phase 13 slide tests unchanged | PASS | `test/media-upload-safety.test.js` (the `P14 unit / tracer / lanes / quota / real 409 / ...` rows, 15 appended); `test/body-limits.test.js` ("tracer: admin POST /api/i18n with a 2 MiB + 1 byte body -> fixed 413, no-store, no stack line" 111, "allowlist: app.LARGE_BODY_ROUTES is exactly the three upload routes..." 198, "refused callers: an anonymous / employee / hrbp 15 MiB upload is answered 401/403 after <= 64 KB, the large parser never runs" 214, "admin: a 16 MiB + 1 byte body to POST /api/media is the fixed 413 from the large parser" 252, "Save-all: the Translations body recomputed from a demo.db copy..." 344 = 310,234 B, "org import: a 500-row paste..." 370); `test/slide-upload-safety.test.js` green unedited. Browser: `p13-enforce.log` `mediaUpload@real` refusals 198-202 (415 x4, nothing stored) |
| 6 | download-zip 404 for every role/mode; real new-ma/migrate-db 404 for every caller/spelling; dev deal-bound new-ma, migrate-db, projects writes, `settings {demoMode}` 403 demo-only, deal DB byte-unchanged; demo-store new-ma (live, temp dir) keeps `comm_1783454326531.html`; real console shows no pill/custom/migration card; no mode shows the Portable card | PASS | `test/legacy-hazards.test.js` (67, 94, 113, 129, 178, 205, 254, 280); `test/legacy-hazards-client.test.js` (17 rows); browser: `p14-all.log` `legacyHazards@real` (90-98 download-zip + new-ma/migrate-db x 10 spellings x 3 callers, LAYOUT 99-107), `@dev` (170-203: demo-only 403 x6 at 178-183, deal DB + -wal byte-identical 184, showcase still served 185, console LAYOUT x6 at 186-203), `@demo-open` (234-237); `evidence/14-08/p14-admin-console.log` + nine JPEGs; smoke `admin-settings` @1440/@390 |
| 7 | Suite 20x green; soak; Phase 9 walk (+ --demo-open), Phase 10 runner (all lanes, demoShowcaseUnchanged), Phase 13 runner (both CSP modes), Phase 14 scenarios pass; committed DB hashes unchanged; smoke green, 0 CSP violations; the deal-store slide opens in the sandboxed overlay WITH the session at 1440/390; admin console screenshots at 1440/768/390 | PARTIAL | PASS: suite 20x (`gate.log`, attempt 3), soak (`soak.log`), Phase 9 walks 350/0 and 18/0, Phase 14 scenarios 213/0 (`p14-all.log`), committed DB hashes unchanged (every run), smoke 18 visits 0 errors (`smoke.log`), overlay with the session at 1440 and 390 (`p14-all.log` 63-81; `evidence/14-04/p13-slide-sandbox-real.log`), admin console at 1440/768/390 (`p14-all.log` 99-107, 186-203; `evidence/14-08/`), perf budgets (`perf.log`, quiet host). NOT PASS as written: the Phase 13 runner (894 PASS / 4 FAIL in both modes: G-3 x2, G-4 x2) and the Phase 10 runner (693 PASS / 2 FAIL: G-5) - each failing assertion is stale against a deliberate change (see the gap table), none a Phase 14 product defect |

## ROADMAP success criteria

| SC | Statement | Verdict | Proof |
|----|-----------|---------|-------|
| 1 | Deal files unreachable without a session; a member of A cannot fetch B's file; legacy `/sent_emails/*` and `/uploads/*` not mounted in real-deal mode (demo keeps them); each read audited; the DATA-04 purge removes a deal's files | PASS | acceptance 1, 2, 3, 4 above |
| 2 | Default body limit from the measured largest legitimate non-upload body with 4x headroom; only media, slide upload and RAG upload accept large bodies; the demo and IL walks still pass | PASS (G-4 / G-5 noted) | acceptance 5 (`test/body-limits.test.js`); walks: `phase9-walk.log` 350/0, `phase9-walk-demo-open.log` 18/0, Phase 13 `ilWalk@real` 53 checkpoints `failedSteps=0` and `demoWalk@dev` `failedSteps=0` (`p13-enforce.log` 69, 425), Phase 10 IL lanes; the two non-passing assertions (G-4, G-5) are not walk regressions |
| 3 | "Reset custom M&A" cannot touch real deals' files; the whole-tree download route is gone | PASS | acceptance 6 (`test/legacy-hazards.test.js` 178, 205, 280; browser `legacyHazards@*`) |

## Requirements

| Requirement | Verdict | Proof |
|-------------|---------|-------|
| SAFE-04 deal files per deal, outside the static tree, served only through an authenticated, membership-checked, audited route; legacy mounts absent in real mode; removed by the DATA-04 purge | PASS | acceptance 1-4 and D-14-01..05 below |
| SAFE-05 per-route body limits, default from the measured largest legitimate non-upload body with 4x headroom, allowlist exactly media / slide upload / RAG upload | PASS | acceptance 5; `test/body-limits.test.js` |
| SAFE-08 demo-era hazards removed from real-deal mode (reset cannot touch real deals' files, `download-zip` gone) | PASS | acceptance 6; `test/legacy-hazards.test.js`, `test/legacy-hazards-client.test.js` |

## Locked decisions

| Decision | Verdict | Proof |
|----------|---------|-------|
| D-14-01 deal file store, lane by RESOLVED STORE, no new table, real mode never touches `public/` | PASS | `test/deal-files-store.test.js` (65, 82, 289, 337), `test/deal-files-route.test.js` (135, 200, 237), `test/deal-files-comms.test.js` (284), `test/media-upload-safety.test.js` P14 real 409, `test/deal-files-slides.test.js` (266); browser `dealFilesReal@real` 33-36, 83-89; committed DB hashes unchanged (`p14-all.log` data-integrity) |
| D-14-02 authenticated route, minted names, per-kind regex, exact headers, no Range / ETag | PASS | `test/deal-files-route.test.js` (160, 334, 386, 430, 451, 461, 502); `dealFilesReal@real` 37-41, 53, 58, 60 |
| D-14-03 read rule + windowed `deal-file-read` audit before bytes | PASS | `test/deal-files-route.test.js` (209, 484 drift), `test/deal-file-read-audit.test.js` (76-346) |
| D-14-04 writes: comm file-then-record, media checker per kind in every mode, slides per-deal quota + `deal-file-created` | PASS | `test/deal-files-comms.test.js` (188-446), `test/media-upload-safety.test.js` P14 rows, `test/deal-files-slides.test.js` (105-407) |
| D-14-05 end of life = DATA-04 purge path + deal delete, event first | PASS | `test/deal-files-lifecycle.test.js` (10 tests) |
| D-14-06 one static guard (identity, not spelling; Phase 15 seam named) | PASS | `test/static-guard.test.js` (17 tests); `p14-all.log` `staticGuard@*`; guard cost: `perf-load40-cpuprof.txt` (1.0 ms of 30,766 ms) |
| D-14-07 body limits: 2 MiB default, three 16 MiB routes after auth, urlencoded removed, fixed 413 / 415 | PASS | `test/body-limits.test.js` (14 tests); `test/caching-safe07.test.js`, `test/csp-report.test.js` (amended, see register) |
| D-14-08 legacy hazards: download-zip + card deleted, real unmount, custom-lane switches demo-only, narrowed reset, client controls | PASS | `test/legacy-hazards.test.js`, `test/legacy-hazards-client.test.js`; `legacyHazards@*`; `evidence/14-08/` |

## Planner decisions

| PD | Decision (short) | Verdict | Proof |
|----|------------------|---------|-------|
| PD-1 | path building only in `dbFiles.dealFilesDir()`; one store module; no new table | PASS | `test/deal-files-store.test.js` "dealFilesDir: builds <DEALS_DIR>/<id>.files[/<kind>]; throws for a bad id or an unknown kind, never sanitises" (65) |
| PD-2 | server-minted names, case-sensitive per-kind regex after decoding | PASS | `test/deal-files-route.test.js` (386, 502 path.win32 matrix); `dealFilesReal@real` 46-51 |
| PD-3 | publish: temp 0600 `wx`, fsync, no-overwrite link, 0700 dirs, isolation guard | PASS | `test/deal-files-store.test.js` (82, 112); `dealFilesReal@real` 34 |
| PD-4 | one `serveDealFile(kind)`: regex, deal kind, record, `openDealFile`, audit, headers, stream; fixed 404 | PASS | `test/deal-files-route.test.js` (334, 372, 430, 451, 461) |
| PD-5 | auditor semantics: windowed rows, folded row, sweep, cap, no swallow | PASS | `test/deal-file-read-audit.test.js` (76, 91, 110, 119, 130, 145, 154, 179, 205, 222) |
| PD-6 | READ rows beside their owners + DEPLOYMENT.md rows in the same commit | PASS | `test/deal-files-route.test.js` "drift" (484); `test/deployment-role-matrix.test.js`; `test/read-policy-coverage.test.js` |
| PD-7 | `demoLaneDir(kind)` + dev/demo override mounts | PASS | `test/deal-files-store.test.js` (289, 337); `test/media-upload-safety.test.js` P14 override mount; `demoUnchanged@demo-open` (225-233) |
| PD-8 | `test/helpers/deal-files-server.js` child-server fixture | PASS | used by `deal-files-route`, `deal-files-slides`, `legacy-hazards*`, `static-guard`, `deal-files-comms`; all green |
| PD-9 | deal-lane comm record keeps today's fields + `htmlEmailPath`, `fileBytes`, `fileSha256`; demo lane unchanged | PASS | `test/deal-files-route.test.js` (135); `test/deal-files-comms.test.js` (327); `demoUnchanged@demo-open` 225 |
| PD-10 | browser STOP gate: SameSite=Strict session on the `target=_blank` navigation | PASS | `p14-all.log` `commLink@real` 8-29 (4 runs); `evidence/14-02/p14-comm-link.log` |
| PD-11 | new Phase 14 runner modelled on phase13-xss.js; lanes; guards | PASS | `p14-all.log` lane headers + data-integrity rows; scenario auto-discovery found all six |
| PD-12 | deal-lane media record carries no original name | PASS | `test/media-upload-safety.test.js` "P14 tracer"; `dealFilesReal@real` 33, 35 |
| PD-13 | media POST order: lane -> one checker with lane dir -> write -> record; cleanup; quota only with `dir` | PASS | `test/media-upload-safety.test.js` P14 lanes / quota / delete order / failed record write; `test/busy-503-contract.test.js` |
| PD-14 | deal-lane slides: per-deal quota, `deal-file-created`, busy rethrow, record delete frees the file | PASS | `test/deal-files-slides.test.js` (105, 159, 180, 207, 334, 358, 380, 407) |
| PD-15 | overlay session proof rides the amended Phase 13 slideSandbox real lane | PASS | `evidence/14-04/p13-slide-sandbox-real.log` (40 checks); `p13-enforce.log` 249 `slideSandbox@real checks=40 failed=0` (enforce, whole run); `p14-all.log` `dealFilesReal@real` 63-81 (overlay at 1440 and 390: navigation carries `ma_session`, 200, exact CSP, non-blank frame) |
| PD-16 | `windowsFoldedForms` + identity step | PASS | `test/static-guard.test.js` (250, 279, 392, 413) |
| PD-17 | real mode: no `/uploads/slides` mount, no legacy slide move | PASS | `test/static-guard.test.js` (438, 480) |
| PD-18 | large-body predicate beside the parsers; `bodyParserFailure` mapping | PASS | `test/body-limits.test.js` (198, 204, 235, 298) |
| PD-19 | download-zip deleted AND tombstoned in the pre-gate table | PASS | `test/legacy-hazards.test.js` (67, 94, 113, 129); `legacyHazards@*` download-zip rows |
| PD-20 | one `UNMOUNTED_API_ROUTES` table + DEMO_ONLY rows + `demoMode` refusal | PASS | `test/legacy-hazards.test.js` (178, 205, 254); `legacyHazards@real` 96-98, `@dev` 178-183 |
| PD-21 | narrowed demo-store reset | PASS | `test/legacy-hazards.test.js` "demo-store new-ma deletes only the unreferenced files..." (280) |
| PD-22 | `customLane` server-computed + default-hidden controls + handler guards | PASS (G-5 noted) | `test/legacy-hazards-client.test.js` (129-456); `legacyHazards@dev` 186-203 (pill/migration present only for the unbound dev admin); G-5 is the older Phase 10 assertion that does not know the key |
| PD-23 | purge/delete removal inside `purgePartition`; distinct `finished-removal` rerun | PASS | `test/deal-files-lifecycle.test.js` (363, 418, 445, 475, 514, 551, 572) |
| PD-24 | never fix in the evidence plan | PASS | no budget / scenario / test / product file edited (`14-10-SUMMARY.md` diff stat); G-2..G-5 recorded as gaps, G-1 as a closed gap |
| PD-25 | smoke entries `admin-settings`, `comm-link`, `deal-slide-overlay` (last; restores the unbound session) | PASS | `scripts/smoke/pages.js`; `smoke.log` rows at 1440 and 390 (deviation: `comm-link` drives `/admin.html`, the deal home has no comms list - see 14-02 SUMMARY deviation 1) |

## Deliberate test amendments

Every existing test, scenario, constant or helper edited by Phase 14 (none by 14-10), the plan that edited it, and the
intent it keeps. Each was recorded in its plan SUMMARY and re-run green on the final tree (suite and gate above). Two
amendments the plans did NOT make are listed as gaps G-3 and G-5.

| Plan | File | What changed | Intent kept |
|------|------|--------------|-------------|
| 14-03 | `test/busy-503-contract.test.js` | `MA_DEMO_MEDIA_DIR=<TMP>/media` joined the MA_* block; the `finally` that unlinked `busy-503-contract-probe*` from the repo's `public/uploads` became an assertion that the temp media dir holds no probe (the PNG probe was already shipped) | the asserted 503 contract (fixed body, Retry-After) is unchanged; no write to the real `public/uploads` |
| 14-03 | `test/media-upload-safety.test.js` | rows appended only (15 `P14` rows); no existing row, constant or helper edited | every shipped refusal body and row |
| 14-04 | `scripts/uat/phase13-scenarios/slide-sandbox.js` | real lane only: deal-store URL regex, presence by GET with the author cookie, frame-log filter by returned path, deal-store listing, iframe-navigation session assertion; every branch guarded by `isReal` | every probe assertion (fetch /api/auth/me, document.cookie, parent.document, localStorage, canary beacon, opaque origin); dev / demo-open / dev-defaultdir unchanged |
| 14-06 | `test/caching-safe07.test.js` | `jsonParser` layer lookup (no `urlencodedParser` layer remains), oversize row is exactly the 413 `body-too-large` body, literal `limit: '2mb'` anchor | "no-store precedes every parser" and the 429 / 413 / 415 status set |
| 14-06 | `test/csp-report.test.js` | the WR-A01 spy finds the `jsonParser` layer and splices after it (+ "layer is gone" assertion) | every asserted status (415 / 413 / 429) |
| 14-07 | `test/db-artifact-exclusion.test.js` | three tests that parsed the download-zip `-x` list became ONE "no archive export exists" test; the data/real and data/audit tests lose only their zip half | every `.gitignore` assertion |
| 14-07 | `test/deal-resolver.test.js` | WR-03 keeps revoke-sessions + `/api/admin/audit` control-plane and asserts download-zip is NOT a control-plane path | the control-plane precedent |
| 14-07 | `test/no-get-mutates.test.js` | zip stub / archive allowance removed; the filesystem negative control now treats EVERY fs write during a GET as a violation | stricter than before |
| 14-07 | `test/role-enforcement.test.js` | the two CR-02 rows target `GET /api/admin/audit` | same 403 admin-only-read proof |
| 14-07 | `test/path-canonical-gate.test.js` | live enumeration sanity names `/api/admin/audit`; the pure `isAdminPath` loop keeps the path | route enumeration finds the admin GETs |
| 14-07 | `test/clearance-write-paths.test.js` (B-2) | custom lane switched through the store API after one 403 / byte-unchanged assertion | every finding / convert / matrix assertion and both `runWriteMatrix` calls |
| 14-07 | `test/optimistic-locking-contract.test.js` (B-2) | `enableCustomMode(base, token, dealId)`: same 403 + byte-unchanged assertion, same store-API switch | every custom*-table / version / 409 assertion |
| 14-08 | `test/client-authz-hiding.test.js` | (1) zip-card / link mapping and the `zipCard.hidden` assertion removed; (2) WR-C06's served set adds `customLane` | the `btnResetCustomMa` / `dbMigrationForm` guarded-handler rows; the exact-served-set pin |
| 14-01 / 14-09 | `DEPLOYMENT.md` -> `test/deployment-role-matrix.test.js` | three READ rows (same commit as the policy rows); 14-09 corrected the `/api/admin` row's Why | the test compares prefix and roles row for row, still 6 / 6, unedited |

## PRD readings

* **PD-6 READ rows moved with the policy**: `test/deployment-role-matrix.test.js` is order-sensitive, so the three DEPLOYMENT.md
  rows landed in the same commit as `lib/readPolicy.js` (14-01); 14-09 owns all other prose.
* **PD-19 download-zip tombstone**: deleting the route alone leaves anonymous callers 401 and non-admins 403 from the gate's
  admin-prefix rule, so "404 for every caller" needed a pre-gate row; probes of the old URL also stay out of the denial audit.
* **PD-23 purge rerun**: a purge whose file removal failed busy is finished by a rerun that is its own `finished-removal`
  outcome (route 200 `{ success: true, purged: false, finishedRemoval: true, files }`, CLI exit 0 `FINISHED-REMOVAL`), with ONE
  `rerun-finish` event and no refusal row; a rerun with nothing left stays the unchanged `no-partition` refusal.
* **PD-12 no original names in deal-lane media records**: the record is `{ id, kind, url, fileBytes, fileSha256, timestamp }`;
  D-14-02 says original names never reach URLs, disk, headers, logs or audit (`dealFilesReal@real` 33, 35).
* **PD-14 deal-lane slide delete frees quota**: a deal-bound record delete removes the deal-store file when it is the last
  reference (a shared URL survives) and reclaims only deal-store URLs - legacy `/uploads/slides/` URLs are not touched from a
  deal lane because that library is per-instance.
* **14-03 tightened the shipped media stored-name rule** in place (`MEDIA_STORED_NAME_RE`: must end in `.` + alphanumerics,
  and reserved Windows device names are refused); every name the demo lane mints still matches and unit (e) is unchanged.
* **Demo-mode differences the PRD's demo contract does not list** (checker I-4; both locked by D-14-07):
  1. `express.urlencoded` is removed in demo mode too (no form posts exist; a form-encoded POST is answered as an empty body,
     never a 5xx - `test/body-limits.test.js` 329);
  2. the 2 MiB default body limit applies in demo mode too (the measured Save-all is 310,234 B; only the three upload
     routes accept up to 16 MiB), and an oversize body is a fixed 413 `body-too-large`, not a logged 500.
  Everything the PRD does list is proved: Portable card + download-zip gone (`legacyHazards@*`), the reset spares the showcase
  e-mail and still-referenced files (`test/legacy-hazards.test.js` 280), media limits in every mode (`demoUnchanged@demo-open`
  229-231 keeps the legacy `/uploads/<name>` layout and the file name in the demo-lane record), custom-lane switches refused
  only when deal-bound (`test/legacy-hazards.test.js` 254: the unbound demo-store admin keeps them).
* **Phase 13 whole-run attestation (the host rule asks for it).** One stable tree (`23288e0`), the whole runner, all scenarios
  and lanes, both modes: `phase13-xss.js --csp-mode enforce` **894 PASS / 4 FAIL**; `--csp-mode report-only` **894 PASS / 4
  FAIL**; the four are G-3 x2 and G-4 x2 and no other check fails; `violations=0` and `canaryHits=0` wherever the violation
  list is readable (`p13-enforce.log`, `p13-report-only.log`). Phase 13's earlier failures G-1 and G-2 pass on this tree;
  its G-3 (non-admin egress 403) passes in the Phase 10 runner (`phase10-walk.log` 147, 153: hrbp `/admin.html` "no 401/403
  raised by the page load").

## Open items

1. **G-2 evidence size** (above): the directory is over its cap by the earlier plans' JPEGs; 14-10 added logs only.
2. **G-3, G-4, G-5**: three one-assertion scenario amendments for the orchestrator (or the user's decision that the PRD
   wording covers them). Until then a whole-run attestation of the Phase 13 and Phase 10 runners reads "pass except these".
3. **Windows live smoke** of the static guard and `/api/files` spellings, EBUSY / EPERM on a real handle: simulated here;
   the win32-gated live rows are skipped on darwin (`14-CARRY-INS.md` #1).
4. **Load-sensitive tests**: attempts 1 and 2 of the 20x gate failed on `WR-A06 ... < 100 ms` (wall-clock) and the
   soak-correlator 2-process smoke (15 s readiness) at host load average 63 (1-minute) and 22.6 (5-minute) respectively; both are known intermittents from Phase 13 and the
   Phase 14 plan summaries, none involves Phase 14 code. 21 consecutive green runs were obtained once the host was quieter
   (`14-CARRY-INS.md` #16). The first-run unidentified failures noted in the 14-03 and 14-09 summaries were not reproduced in
   47 full-suite runs here (16 + 10 + 20 gate runs and the final record).
5. **Perf margin**: load-40 run 1 was 96.2 ms against a 100 ms budget on a quiet host; the single-record write path / cheaper
   ETag (12-CARRY-INS #9) would widen it.
6. **axe**: smoke reports 57 critical + serious findings (informational, D-12-08); the Settings tab (`admin-settings`) shows
   `button-name` (2 nodes) beside the usual `color-contrast` / `select-name` / `label-title-only`; not compared with the Phase
   13 head (the harness is informational) - owner Phase 19 (accessibility).
7. **Chromium only**: the overlay, comm popups and every browser check ran in Chromium; no Firefox / WebKit run.
8. **Stale managed prose**: two `.claude/CLAUDE.md` lines (zip utility, 50 MB PDF limit) and "50 MB parsers" comments in
   `server.js` / `test/csp-report.test.js` (`14-CARRY-INS.md` #12, #13).
9. **File modes**: the suite tightens the committed `data/control.db` / `demo.db` to 0600 (bytes unchanged; 12-CARRY-INS #10),
   and leaves empty `-wal` / `-shm` sidecars next to `control.db` after a loaded run; both are ignored by the runner's guard rule
   and by git.
