---
phase: 14-deal-files-limits-legacy-hazards
plan: 10
subsystem: evidence / validation (proof tooling, browser scenarios, regression runs, sign-off)
tags: [evidence, validation, playwright, smoke, perf, gate, soak, carry-ins, SAFE-04, SAFE-05, SAFE-08]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "14-01..14-09: deal file store + gated /api/files, comm links, media + slide deal lanes, static guard, body limits, legacy hazards server + client, purge / delete removal, DEPLOYMENT.md"
  - phase: 13-content-safety
    provides: "the phase13-xss runner (enforce / report-only), slideSandbox, SLIDE_SANDBOX_CSP"
  - phase: 12-data-layer-integrity-performance
    provides: "the perf budgets (npm run perf -- --assert), the 20x gate, soak, smoke harness"
provides:
  - "four Phase 14 scenario modules (dealFilesReal, staticGuard, legacyHazards, demoUnchanged) auto-discovered by scripts/uat/phase14-files.js; 213 PASS / 0 FAIL across real / dev / demo-open"
  - "three smoke entries (admin-settings, comm-link, deal-slide-overlay) at 1440 / 390; npm run smoke exit 0, 0 errors"
  - "evidence directory: perf (3 attempts + Phase 13 head A/B + cpu profile), p14-all, smoke, gate (3 attempts), soak, p13 enforce + report-only, phase9 walks, phase10 runner, suite-final, README"
  - "14-VALIDATION.md (acceptance 1-7, SC1-3, SAFE-04/05/08, D-14-01..08, PD-1..PD-25, amendment register, PRD readings, gaps G-1..G-5)"
  - "14-CARRY-INS.md (19 rows, owner phases, incl. the Windows live smoke request for 21 / 23)"
affects: []

plan_head_before: 23288e0fdfe599e031ba17439a732ae77b3c3496
plan_head_after: 2ee88646acafc50f4eed7033b80633b2a72ac3df

actuals:
  tokens: 30200     # chars/4 over the authored (non-log) added lines: scripts + 14-VALIDATION + 14-CARRY-INS + README + perf-summary (120,768 chars); the 27-file diff incl. committed logs is 592,911 chars
  tasks: 3
  commits: 6        # MEASURED: git rev-list --count 23288e0..HEAD (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "scenario module = { name: async (ctx) } + __lanes, dropped into scripts/uat/phase14-scenarios/ (no runner edit)"
    - "raw request line through node:http for dot-segment / Windows spellings; page.goto for the browser-visible document"
    - "A/B on an unmodified earlier head in a scratch clone (git clone --shared + checkout), and a one-commit revert in a scratch clone, to isolate a failure without touching the repository"
    - "committed evidence is logs only, scrubbed of host paths; screenshots stay in a scratch directory"

key-files:
  created:
    - scripts/uat/phase14-scenarios/deal-files-real.js
    - scripts/uat/phase14-scenarios/static-guard.js
    - scripts/uat/phase14-scenarios/legacy-hazards.js
    - scripts/uat/phase14-scenarios/demo-unchanged.js
    - .planning/phases/14-deal-files-limits-legacy-hazards/14-VALIDATION.md
    - .planning/phases/14-deal-files-limits-legacy-hazards/14-CARRY-INS.md
    - .planning/phases/14-deal-files-limits-legacy-hazards/evidence/ (README.md, 17 logs, perf-summary.md, perf-load40-cpuprof.txt)
  modified:
    - scripts/smoke/pages.js

key-decisions:
  - "Nothing frozen was edited: no budget, threshold, scenario, script, test or product file; every failure is a recorded gap with its root cause read from the tree (PD-24)"
  - "The perf budgets were re-run on a quiet host rather than tuned; the loaded-host failures are kept and A/B'd against the unmodified Phase 13 head"
  - "The comm-link smoke entry drives /admin.html (the IL's own ledger) instead of /dashboard.html: the deal home renders no communications list for a deal-bound session (14-02 deviation 1)"
  - "Committed gate / suite logs are filtered to the verdict lines (raw TAP is ~23 MB per attempt)"

requirements-completed: [SAFE-04, SAFE-05, SAFE-08]   # signed in 14-VALIDATION.md; see the open gaps G-2..G-5 (proof-tooling items, not Phase 14 product defects)

duration: ~1 h 50 min wall (10:55-12:45; a loaded host for most of it; three gate attempts of ~12-20 min each, three perf runs, two Phase 13 runs)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 10: Evidence and validation Summary

**Phase 14 is proven on the final tree `23288e0` with 213 passing browser checks across the real / dev / demo-open lanes, three new smoke pages, a 20x green suite gate (third attempt), soak, the Phase 12 budgets (on a quiet host, unchanged) and a 14-VALIDATION.md that maps PRD acceptance 1-7, SC1-3, SAFE-04/05/08, D-14-01..08 and PD-1..PD-25 to tests and log lines - with four proof-tooling gaps (G-2 evidence size cap; G-3/G-4 in the Phase 13 runner; G-5 in the Phase 10 runner) recorded, not fixed, none a Phase 14 product defect.**

## Task results

| Task | Result | Commit |
|------|--------|--------|
| 1 (tracer) Phase 12 budgets with `--assert` | **PERF PASS on the third attempt (quiet host, load 3-4)**: write 12.8 / 5.8 ms, list reads p95 106.8 / 108.6 / 114.7, load-40 p99 96.2 / 88.6 / 87.7, pack worst 9.2 ms + 429. Attempts 1 and 2 on the loaded host failed load-40 (110-204 ms) - and so does the unmodified Phase 13 head under the same load (108.9 / 145.9 / 124.3); a `--cpu-prof` shows the server saturated in the Phase 12 store read path, Phase 14 code under 0.4 % | `617993a`, `402bfc0` |
| 2 Scenarios + smoke | `p14-all.log` **213 PASS / 0 FAIL**, EXIT=0 (commLink 27, dealFilesReal 51, staticGuard 65, legacyHazards 38, demoUnchanged 17, demoEmail 8, + guards); `smoke.log` **18 visits, 0 with errors**, EXIT=0 | `a239e31` |
| 3 Gate, soak, walks, runners, sign-off | gate **PASS runs=20** (attempt 3); soak **PASS**; Phase 9 walks **350/0** and **18/0**; Phase 13 runner **894 PASS / 4 FAIL** in both CSP modes; Phase 10 runner **693 PASS / 2 FAIL**; suite **1,881 / 1,876 pass / 0 fail / 5 skipped**; 14-VALIDATION.md + 14-CARRY-INS.md | `3178de0`, `d95b1e2`, `2ee8864` |

## Whole-run verdict lines (for Phase 13's acceptance 6 and Phase 10's evidence)

One stable tree (`23288e0`), complete runs, every scenario and lane, `PLAYWRIGHT_PATH` / `AXE_CORE_PATH` exported, screenshots to a scratch directory:

```
phase13-xss.js --csp-mode enforce      894 PASS, 4 FAIL.   EXIT=1   (p13-enforce.log 939)
phase13-xss.js --csp-mode report-only  894 PASS, 4 FAIL.   EXIT=1   (p13-report-only.log 939)   the same four checks
phase10-walk.js (all lanes)            693 PASS, 2 FAIL.   EXIT=1   (phase10-walk.log 710)
phase9-walk.js                         350 PASS, 0 FAIL.   EXIT=0   (phase9-walk.log 353)
phase9-walk.js --demo-open             18 PASS, 0 FAIL.    EXIT=0   (phase9-walk-demo-open.log 21)
phase14-files.js (all scenarios/lanes) 213 PASS, 0 FAIL.   EXIT=0   (p14-all.log 246)
npm run smoke                          18 visits, 0 with errors, EXIT=0
```

The four Phase 13 runner failures, identical in both modes, and `violations=0 canaryHits=0` wherever the violation list is readable:

1. `slideSpellings@real` "the probe slide uploads (200, /uploads/slides/<name>.html)" - status 200, the URL is now `/api/files/slides/slidefile_<id>.html` (G-3).
2. `mediaUpload@real` "POST /api/media with a PNG answers 200 and a /uploads/<name>.png URL" - status 200, the URL is now `/api/files/media/media_<id>.png` (G-3).
3. `demoWalk@demo-open` "admin tab `system` opens" - `#egress-panel #egress-youtube` never appears for the anonymous visitor (G-4).
4. `demoWalk@demo-open` "no walk step failed" - the roll-up of 3 (`failedSteps=1` of 45) (G-4).

Phase 13's earlier G-1 (logout marker key) and G-2 (demo-open violation list 403) no longer fail on this tree, and neither does its G-3 (non-admin `/admin.html` egress 403: `phase10-walk.log` 147, 153). The two Phase 10 failures: `demoShowcaseUnchanged@dev` karen and pmo "/api/auth/me access map ... every read key true" (G-5).

## Gaps (verbatim from 14-VALIDATION.md; nothing was edited to pass)

| # | What failed | Root cause (read from the tree) | Fix lives in |
|---|-------------|---------------------------------|--------------|
| G-1 **CLOSED** | `load-40` p99 over 100 ms and one pack round over 50 ms on the loaded host, on the Phase 14 tree AND the unmodified Phase 13 head | host CPU saturation of the Phase 12 store read path (`perf-load40-cpuprof.txt`); passes on a quiet host with budgets unchanged | closed (thin margin: 96.2 ms) |
| G-2 | evidence directory `du -sk` 3,632 KB vs the plan's 2,500 KB | already 3,140 KB before 14-10 (14-08: 2,512 KB, 14-02: 600 KB); 14-10 added ~490 KB of logs and no screenshot | orchestrator at merge (drop / down-scale `14-08/*.jpg`) |
| G-3 | `slideSpellings@real`, `mediaUpload@real` URL-shape assertions (2 checks x 2 modes) | `scripts/uat/phase13-scenarios/review-remediation.js` lines 452, 541 expect legacy `/uploads/...` URLs; D-14-04 returns deal-store URLs to deal-bound sessions; 14-04 amended only `slide-sandbox.js` | scenario amendment (orchestrator gap closure) |
| G-4 | `demoWalk@demo-open` admin tab `system` (+ roll-up) x 2 modes | commit `0d40675` (13-QUICK-egress-panel-403) stops fetching `/api/admin/egress` for a non-admin / anonymous visitor; the scenario still waits for the panel. Diagnostic in a scratch clone with only that commit reverted: 56 PASS / 0 FAIL (`diag-demowalk-demo-open-egress-fix-reverted.log`) | Phase 13 scenario (`csp-walks.js` line 144) |
| G-5 | `demoShowcaseUnchanged@dev` karen, pmo: "every read key true" | `authz-phase11.js` lines 895-897 treat every access key but `configWrite` / `helpdesk` / `timeTravel` as a read key; Phase 14 (PD-22) added `customLane` (false for non-admin by design); 14-08 amended the sibling pin in `client-authz-hiding` only | scenario amendment (orchestrator gap closure) |

## Needs user confirmation

1. **Portable-card removal (default PROCEED).** The "Portable IMO App Package" card disappears from the logged-in demo console as well (the PRD's one visible change in a demo build; mandated by SAFE-08 / SC3; unused by the DEMO_OPEN showcase and DEMO-RUNBOOK). Reversible by restoring the markup block removed in `d74fc9b`.
2. **Disposition of G-3, G-4 and G-5**: three one-assertion amendments of older Phase 10 / 13 scenarios (frozen in this plan), or the user's reading that the PRD wording already covers them.
3. Already open from Phase 13 and not re-litigated: W-2 (`frame-ancestors 'self'` vs the literal `'none'`) and W-3 (logout marker key). Phase 14's overlay and comm popups pass under the shipped `'self'`; no Phase 14 scenario touches the logout marker.

## Deviations from Plan

### Auto-fixed / judgement calls

**1. [Rule 3 - Blocking] Host paths and tools.** The plan's `/Users/karstenhaldan/...` Playwright / axe-core paths do not exist on this host; the read-only installs named in the dispatch (`<PLAYWRIGHT_HOST_INSTALL>`, playwright 1.63.0, axe-core 4.13.0, Chromium rev 1243, no `executablePath`) were exported for every browser step. Not a skip, install or substitute package.

**2. [Rule 3 - Blocking] `comm-link` smoke entry path.** PD-25 says `/dashboard.html`; in a deal-bound session that page renders the deal home and no communications list (14-02 deviation 1). The entry drives `/admin.html` as the IL (hrbp may open it, D-02) and uses the `#comm-ledger-container` link exactly like the `commLink` scenario; widths, in-page send, `target=_blank` click and the 200 + comm CSP assertion are as planned.

**3. [Rule 3] Screenshots not committed.** The Phase 14 evidence tree was already over its cap (G-2), so the runner and smoke screenshots went to a scratch directory (`--out`), logs only were committed, and nothing was deleted. The measured `LAYOUT ... PASS` lines and the overlay metrics are in the logs; the admin console JPEGs at 1440 / 768 / 390 are the committed `14-08/` set.

**4. [Rule 1 - recorded, not fixed] Perf budgets on a loaded host.** Attempts 1 and 2 failed `load-40` (and one pack round). Per PD-24 nothing was tuned: I profiled (`--cpu-prof`), A/B'd the unmodified Phase 13 head on the same host (same failure), and re-ran when the host was quiet (PASS). All three attempts are committed (`perf-attempt1-fail.log`, `perf-attempt2-fail.log`, `perf.log`).

**5. [Rule 1 - recorded, not fixed] 20x gate needed three attempts.** Attempt 1 failed at run 16 (`WR-A06 ... < 100 ms` 164 ms at load 63), attempt 2 at run 10 (soak-correlator 2-process smoke not ready in 15 s); attempt 3 passed 20/20. All three are committed; failing logs are not reused as proof (the 13-14 precedent). The wrapper's isolation snapshot was made to follow the runner's own sidecar rule after attempt 1 flagged empty `-wal` / `-shm` files next to the committed `control.db` (bytes of every database identical).

**6. [Observation] Log filtering.** `scripts/test-gate.js` streams every child's full TAP (about 23 MB for 20 runs); the committed `gate*.log` / `suite-final.log` keep the run lines, TAP summary counters, every `not ok` block, GATE verdict, isolation and uptime, and say so in their first lines.

**7. [Observation] `phase13-xss.js` defaults to `--csp-mode enforce` in the code on this tree** (the plan says report-only); both modes were passed explicitly regardless.

**8. [Scope, additive evidence] Two diagnostic clones outside the repository.** A `git clone --shared` + checkout of `d25bcfc` (perf A/B) and of `23288e0` with `0d40675` reverted (G-4 isolation); nothing was written to the repository's git state, its `public/`, its `data/` or any other phase's evidence directory.

### Auth gates
None.

## Verification (final state)

- `git status --porcelain -- data public` empty after every run; the three other phases' evidence directories untouched (`git status --porcelain` of `.planning/phases/09-*`, `10-*`, `13-*` empty).
- `git diff --stat 23288e0..HEAD`: 27 files, +5,675, only the plan's own files (4 scenario modules, `scripts/smoke/pages.js`, the evidence directory, `14-VALIDATION.md`, `14-CARRY-INS.md`).
- Full suite on the final tree: 1,881 tests, 1,876 pass, 0 fail, 5 skipped (Phase 13 baseline 1,728; Phase 12 final 1,459).
- Committed DB hashes unchanged in every runner (`p14-all.log` 243-244, `p13-enforce.log` 936-937, `phase10-walk.log` 707-708) and in the gate snapshot.
- Side effects of the suite noted, not changed: `data/control.db` / `demo.db` tightened to mode 0600 (12-CARRY-INS #10); empty `control.db-wal` / `-shm` left after a loaded run (gitignored).

## Known Stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-100..T-14-105): committed DB / `public/` hashes and `git status` guards held in every run (T-14-100); no credential, token or MNPI in any committed log (synthetic names, generated passwords redacted by the runner, host paths scrubbed, `grep` for secret / password values clean) (T-14-101); nothing edited to pass (T-14-102); the `deal-slide-overlay` smoke entry restores `{ dealId: null }` in `finally` and is registered last, and the final smoke run completed with the admin unbound (T-14-103); the Playwright / axe-core installs are read-only host installs outside the repository (T-14-104); every other phase's walk / runner ran with `--out` into the scratch directory (T-14-105).

## Self-Check: PASSED
- Files present: `scripts/uat/phase14-scenarios/{deal-files-real,static-guard,legacy-hazards,demo-unchanged}.js`, `scripts/smoke/pages.js`, `.planning/phases/14-deal-files-limits-legacy-hazards/{14-VALIDATION.md,14-CARRY-INS.md}`, `evidence/{README.md,perf.log,perf-attempt1-fail.log,perf-attempt2-fail.log,perf-phase13-head-baseline.log,perf-load40-cpuprof.txt,perf-summary.md,p14-all.log,smoke.log,gate.log,gate-attempt1-fail.log,gate-attempt2-fail.log,soak.log,p13-enforce.log,p13-report-only.log,diag-demowalk-demo-open-egress-fix-reverted.log,phase9-walk.log,phase9-walk-demo-open.log,phase10-walk.log,suite-final.log}`.
- Commits reachable from HEAD: `617993a`, `a239e31`, `3178de0`, `402bfc0`, `d95b1e2`, `2ee8864`.
