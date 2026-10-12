# Phase 13 evidence - final-tree proof (plan 13-14)

Tree: `d25bcfc` (v3.0.0-rc.1 + one docs commit) - the final Phase 13 tree. Every log below was produced by this plan on that
tree; none of the earlier 13-12 / 13-13 logs is reused as proof of the final tree (they are kept as history, see the end).
Every log ends `EXIT=<code>`; `0` = every check PASS. No real names, addresses or secrets: accounts and deals are
synthetic, generated passwords are redacted, and a host path that a tool printed was replaced by a placeholder before
commit (text substitution only, no verdict line was touched).

Host: macOS arm64 (18 CPUs), Node v22.23.3, Playwright 1.63.0 + Chromium revision 1243 (cached), axe-core 4.13.0 - read-only
host installs that belong to another project; nothing was installed into, or copied into, this repo (`PLAYWRIGHT_PATH`,
`AXE_CORE_PATH`). This is a different machine from the one that produced the earlier Phase 13 logs. Docker owns port 3000
on this host and was not touched; every server started here binds an ephemeral loopback port.

## Files produced by this plan

| File | Command | PRD acceptance | Verdict on the final tree (line) |
| ---- | ------- | -------------- | -------------------------------- |
| `perf.log` | `npm run perf -- --assert` | 6 (Phase 12 budgets unchanged) | `PERF PASS`, `EXIT=0` (line 99); write raid 13.7 / task 5.2 ms, list-reads p95 103.2 / 104.1 / 101.8 ms, load-40 p99 88.0 / 85.9 / 91.0 ms, pack worst 6.6 ms + 429 |
| `perf-summary.md` | - | 6 | budget table beside the Phase 12 final values |
| `migration-002-timing.log` | `node scripts/perf/migration-002-timing.js` | 1 (D-13-01 cost) | 21.0 ms clean volume deal, 75.7 ms with 200 dirty values; `EXIT=0` |
| `gate.log` | `node scripts/test-gate.js --runs 20 --no-soak` (wrapped) | 6 | `GATE PASS runs=20` (line 215): 1,727 pass / 0 fail / 1 skipped of 1,728 tests in every run, 31.4 - 34.0 s each; isolation PASS (line 213) |
| `gate-attempt1-fail.log` | same, first attempt | 6 (history) | `GATE FAIL at run 6`: runs 1-5 green, run 6 failed `soak harness: a real 2-process smoke run passes every D-15 check (exit 0)` (a known load-sensitive test); `EXIT=1`. Not reused as proof |
| `suite-final.log` | the same wrapper, `--runs 1` | 6 | `GATE PASS runs=1` (line 43): 1,728 tests, 1,727 pass, 0 fail, 1 skipped (the win32-only `slide-upload-safety (k)`), 39.7 s; isolation PASS; `EXIT=0` |
| `soak.log` | `npm run soak` (committed defaults: 3 processes, 120 s) | 6 | `soak: PASS` (line 39): 10,389 acknowledged, 0 missing, audit 1:1, 0 refused, conflict lane 990 acknowledged / 2,075 x 409, hash chain verifies at 11,381 rows; `EXIT=0` |
| `smoke.log` | `npm run smoke` | 6 | 12 page x width visits, 0 with errors, axe critical + serious 37 (informational), committed DBs unchanged (lines 61-62); `EXIT=0` |
| `p13-enforce.log` | `node scripts/uat/phase13-xss.js --out <E>` (CSP_MODE=enforce, the default) | 1-5 | **877 PASS, 8 FAIL, `EXIT=1`** (line 921). Real / dev / dev-defaultdir lanes: storedXss `violations=0 canaryHits=0`, ilWalk `violations=0 endpoint=0 inpage=0`, demoWalk@dev `violations=0 endpoint=0 inpage=0`, egress@real `requests=278 thirdPartyAttempts=0`, slideSandbox 34 + 34 + 33 checks `failed=0`, clientCorpus `vectors=316 clean=316`. The 8 FAILs are two gaps, below |
| `p13-report-only.log` | `... --csp-mode report-only --out <E>` (the rollback pair) | 1-5 | **877 PASS, 8 FAIL, `EXIT=1`** (line 921) - the same 8 checks, same numbers |
| `phase9-walk.log` | `node scripts/uat/phase9-walk.js` | 6 | `350 PASS, 0 FAIL`, `EXIT=0` (line 353) |
| `phase9-walk-demo-open.log` | `node scripts/uat/phase9-walk.js --demo-open` | 6 | `18 PASS, 0 FAIL`, `EXIT=0` (line 21) |
| `phase10-walk.log` | `node scripts/uat/phase10-walk.js --out <scratch>` (all six lanes, Phase 11 / 12 scenarios, `demoShowcaseUnchanged`) | 6 | **`689 PASS, 6 FAIL`, `EXIT=1`** (line 710; Phase 12 final was 695 / 0). Gap 3 below |
| `p13-*.jpg` | screenshots from the two Phase 13 runs | 1-2 | 30 JPEG, same names as before (overwritten) |

### Gaps measured on the final tree (nothing was edited to make a check pass; plan threat T-13-132)

1. **`caching` and `sessionEnd` x real, dev - 4 FAILs (`p13-enforce.log` lines 18, 151, 339, 520; the same in `p13-report-only.log`).**
   After logout / "End this session" the browser lands on `/login.html` with `localStorage` =
   `["employeeLanguage","ma.legacyCleanup.v1"]`, the scenario expects only the language key. Everything else in those
   scenarios passed: `caches.keys()` empty, `sessionStorage` empty, language value kept, no service-worker registration,
   `Clear-Site-Data: "cache", "storage"` sent, session revoked, `no-store` at 200/401/403/404/409, model cache survives ten
   loads. Cause (read, not changed): since the CR3-03 quick fix (`2977845`) `login.html` loads (and `change-password.html` already did)
   `/js/client-storage.js`, which runs `runLegacyCleanupOnce()` at load and re-writes its once-per-browser flag
   `ma.legacyCleanup.v1 = "1"` on the page the logout lands on. The flag is a constant `"1"` with no user data, but it is
   a non-language key present after logout, so the literal wording of PRD acceptance 5 is not met on this tree. The 13-13
   enforced `enf-caching.log` (43 PASS) predates that change. The unit tests do not navigate to the login page, so
   `node --test` is green.
2. **`demoWalk`, `egress`, `transformersImport`, `storedXss` x demo-open - 4 FAILs, each `scenario threw: csp-violations
   answered 403` (`p13-enforce.log` lines 745, 766, 776, 855).** Every in-page check of those scenarios PASSED (listed
   before each throw, e.g. `egress@demo-open` 20 checks, `transformersImport@demo-open` import + `WebAssembly.compile` +
   `eval-class reports = 2` recorded); what could not be completed is the lane's final read of the server-side violation
   list. Cause: the runner signs in as the published demo admin and sends `X-Admin-Token` together with that session
   cookie; CR3-02 (`2977845`, merged in `4fa687e`; session wins over the break-glass header) makes the header inert when a valid session
   exists, and in open mode that session has no `portalUser`, so the admin-only inline route answers 403. This is the
   documented 13-12 finding 2 meeting the CR3-02 precedence change: it is a proof-tool incompatibility, not a product
   leak. The same pages and data are read through the endpoint in the dev lane (`demoWalk@dev violations=0 endpoint=0
   inpage=0`, line 417; `storedXss@dev violations=0`, line 692).
3. **Phase 10 runner - 6 FAILs, one cause (`phase10-walk.log` lines 147, 153, 171, 192, 219, 519).** A non-admin
   (hrbp / employee / pmo, and the demo `karen` account) opening `/admin.html` raises `GET /api/admin/egress 403`;
   `authzRoleMatrix@real` (221 PASS / 5 FAIL) and `demoShowcaseUnchanged@dev` (131 PASS / 1 FAIL) assert "no 401/403 raised
   by the page load". Cause: `public/js/admin.js` `loadEgressPanel()` (plan 13-08) fetches the admin-only egress
   snapshot unconditionally on init. No Phase 10 runner result on a tree containing 13-08 was on record before this run (13-12 / 13-13 used the new
   Phase 13 runner). No data leaks (the response is the 403 body and the panel is not built); the effect is a refused
   request per non-admin visit to an admin page, i.e. the Phase 11 "no refused responses on a page load" contract.

### Evidence size

`du -sk` of this directory: **1,668 KB** (block-granular); apparent bytes 1,573,612 (about 1,537 KiB): 30 JPEG screenshots
993,902 B + logs and markdown 579,710 B. The plan's cap is 1,500 KB; the directory already held 1,280 KB (du) of 13-12 / 13-13
history before this plan (nothing may be deleted by this plan, so the history stays). The Phase 10 runner's own
screenshots (about 1.1 MB) were written to a scratch directory and are not committed (Phase 12 precedent); only its log
is. Recorded as an open item, not trimmed.

## Re-run (host-local tools, nothing installed)

```
export PLAYWRIGHT_PATH=<a playwright (or playwright-core) package directory>
export AXE_CORE_PATH=<an axe-core package directory>
E=.planning/phases/13-content-safety/evidence

npm run perf -- --assert                                         # perf.log           (idle machine, one run at a time)
node scripts/perf/migration-002-timing.js                        # migration-002-timing.log
node scripts/test-gate.js --runs 20 --no-soak                    # gate.log (wrapped, see below)
npm run soak                                                     # soak.log
npm run smoke                                                    # smoke.log
node scripts/uat/phase13-xss.js --out "$E"                       # p13-enforce.log     (CSP_MODE=enforce, the default)
node scripts/uat/phase13-xss.js --csp-mode report-only --out "$E"   # p13-report-only.log (the documented rollback pair)
node scripts/uat/phase9-walk.js                                  # phase9-walk.log
node scripts/uat/phase9-walk.js --demo-open                      # phase9-walk-demo-open.log
node scripts/uat/phase10-walk.js --out "$E"                      # phase10-walk.log
```

Every long run was started in the background into a log terminated with `echo "EXIT=$?"`, one at a time (perf numbers
need an otherwise idle machine).

`gate.log` is `scripts/test-gate.js` wrapped by a small throw-away script (kept outside the repo; the plan freezes
`scripts/`): it keeps only the summary lines of the TAP stream (`run i/N`, `# tests`/`# pass`/`# fail`, any `not ok` with
its diagnostic block, `GATE ...`) and brackets the 20 runs with a before/after sha256 + size snapshot of
`data/audit.db*`, `data/runtime.db*`, `data/demo.db*`, `data/control.db*`. Schema-only sentinel files are created at
`data/audit.db` and `data/runtime.db` for the duration (both gitignored, absent on a fresh checkout) so "byte-identical"
compares real files rather than absence with absence; they and any empty sidecar a clean open leaves are removed
afterwards. Comparison rules are the runners' own: main files exact, `-wal` absent == empty, `-shm` ignored.

## History retained from plans 13-12 / 13-13 (not re-generated; they document the rollout, not the final tree)

| File | What it is |
| ---- | ---------- |
| `tracer-stored-xss.log` | 13-12 tracer: storedXss x dev, report-only |
| `ro-*.log` | 13-12 report-only rollout, one log per scenario (storedXss, clientCorpus, slideSandbox, egress, transformersImport, caching, demoWalk x dev / demo-open, ilWalk x real) |
| `enf-*.log` | 13-13 enforce flip, one log per scenario, the precondition run for making `enforce` the default |
| `gate-attempt1-fail.log` | the first 20x gate attempt of THIS plan on the final tree: runs 1-5 green, run 6 failed in `soak harness: a real 2-process smoke run passes every D-15 check (exit 0)`, the gate stopped there. Kept verbatim; see `gate.log` for the next attempt |
| `p13-stored-*.jpg`, `p13-walk-*.jpg` | screenshots written by the runner (JPEG, overwritten by this plan's runs) |

The per-scenario counts of those logs are tabulated in `13-12-SUMMARY.md` and `13-13-SUMMARY.md`.
