# Phase 14 evidence (plan 14-10 + the wave-2 subdirectories)

Final tree: `23288e0` (main after plans 14-01..14-09; this plan changes only the proof tooling and documents). Host: macOS
arm64, 18 CPUs, Node v22.23.3, Playwright 1.63.0 + its cached Chromium rev 1243, axe-core 4.13.0 (read-only installs of
another project; nothing installed, no `executablePath`). The host was **not idle** (another VM / Docker stack and chat
clients, load average 5-16): every budget-bearing run carries `uptime` before and after.

Each `*.log` ends `EXIT=<code>` (`*.log` is gitignored repo-wide; these are force-added, as Phase 13's are). Host paths are
scrubbed to `<PLAYWRIGHT_HOST_INSTALL>`, `<REPO>`, `<SCRATCH>`, `<TMP>`, `<HOME>`; generated passwords and session
cookie values are never printed (the runner redacts them). Everything is synthetic.

**Screenshots are NOT committed by this plan.** The Phase 14 evidence tree was already ~3.1 MB by `du -sk` before 14-10
(14-08: 2,512 KB, 14-02: 600 KB) against the plan's 2,500 KB cap, so 14-10 added logs only, wrote its JPEGs to a scratch
directory outside the repository (`<SCRATCH>/p14-10-regression/`, one subdirectory per run) and deleted nothing it did not
create. The measured layout verdicts live in the logs (`LAYOUT ... PASS` lines); the admin console screenshots at
1440/768/390 are the committed `14-08/` JPEGs. See 14-VALIDATION.md gap G-2.

Regenerate (from the repository root, both tool paths exported, one heavy run at a time):

```
export PLAYWRIGHT_PATH=<dir>/node_modules/playwright AXE_CORE_PATH=<dir>/node_modules/axe-core
S=<a directory outside the repository>
node scripts/uat/phase14-files.js --out "$S/p14-all"            # p14-all.log
npm run smoke                                                    # smoke.log
( uptime; npm run perf -- --assert; uptime )                     # perf.log
```

## Task 1 - Phase 12 budgets (acceptance 7, SC2, D-14-06 guard cost, D-14-07 parser change)

| File | What it proves |
|------|----------------|
| `perf.log` | `npm run perf -- --assert` attempt 1 on the Phase 14 tree: write + list-reads PASS, load-40 OVER (3/3), pack-isolation one round OVER; `uptime` first and last line |
| `perf-rerun.log` | the same command again: write + list-reads PASS, load-40 OVER (3/3), pack-isolation PASS |
| `perf-phase13-head-baseline.log` | the UNMODIFIED Phase 13 head `d25bcfc` (a scratch clone, nothing in this repository touched) on the same host under the same load: load-40 OVER (3/3), everything else PASS - the load-40 failure is the host, not Phase 14 |
| `perf-load40-cpuprof.txt` | a 30 s `load-40` under `NODE_OPTIONS=--cpu-prof`: the server is CPU-saturated in the Phase 12 store read path; Phase 14 code paths < 0.4 % |
| `perf-summary.md` | budget x Phase 13 final x this tree x rerun x Phase 13 head, host load, verdict, gap G-1 |

## Task 2 - Phase 14 browser scenarios + smoke (acceptance 1, 3, 6, 7)

| File | What it proves |
|------|----------------|
| `p14-all.log` | `node scripts/uat/phase14-files.js` - every scenario in every lane, product CSP default (enforce): **213 PASS / 0 FAIL, EXIT=0**. `commLink@real` (27: the `target=_blank` link carries the session, 1440 and 390, IL B 404, anon 401, employee 403), `dealFilesReal@real` (51: media 0600/0700, exact headers, Range full 200, hostile spellings, comm roles, slide overlay at 1440 and 390 with the session and a non-blank sandboxed frame, unbound 409), `staticGuard@real` (55: 24 spellings x GET+HEAD 404 text/plain, browser plain-text document, positive controls) / `@dev` (5) / `@demo-open` (5), `legacyHazards@real` (12: download-zip, new-ma / migrate-db 404, console LAYOUT x3) / `@dev` (22: demo-only 403 x6 with the deal DB byte-identical, console LAYOUT x6) / `@demo-open` (4), `demoUnchanged@demo-open` (17), `demoEmail@dev` (3) / `@demo-open` (5), then the runner's data-integrity rows (committed DB sha256, `git status --porcelain -- data public` clean, real-lane public/ tree hash identical) |
| `smoke.log` | `npm run smoke`: **18 page x width visits, 0 with errors** (incl. `admin-settings`, `comm-link`, `deal-slide-overlay` at 1440 and 390), 0 failed requests, 0 console errors (so 0 CSP violations), committed `data/*.db` unchanged; axe critical + serious 57 (informational, D-12-08) |

## Wave-2 subdirectories (written by plans 14-02, 14-04, 14-08; unchanged here)

| Directory | File | Acceptance item |
|-----------|------|-----------------|
| `14-02/` | `p14-comm-link.log`, `p14-comm-link-*.jpg` | acceptance 1 (the PD-10 STOP gate: SameSite=Strict session on the popup) |
| `14-02/` | `p14-demo-email.log`, `p14-demo-email-*.jpg` | acceptance 3 (dev + demo-open tracked e-mail byte-identical), demo contract |
| `14-04/` | `p13-slide-sandbox-real.log`, `p13-slide-sandbox-dev.log` | acceptance 7 (deal-store slide opens in the sandboxed overlay WITH the session; every probe fails), PD-15 |
| `14-08/` | `p14-admin-console.log`, `p14-admin-console-{real,dev-deal,dev-unbound}-{1440,768,390}.jpg` | acceptance 6 / 7 (admin console at three widths, no pill / custom / migration / Portable card where refused) |

Task 3 files (gate, soak, Phase 9 / 10 / 13 runs) are listed at the end of this file.
