---
phase: 13-content-safety
plan: 14
subsystem: verification / evidence
tags: [validation, perf, gate, soak, smoke, playwright, csp, content-safety, sign-off]
requires:
  - phase: 13-content-safety
    provides: "13-01..13-13 (sanitizer, egress, slides, caching, migration, MASafeHtml, report-only + enforced CSP, proof runner) and the review / quick-fix work merged after them"
provides:
  - "evidence/ on the FINAL tree d25bcfc: perf.log + perf-summary.md + migration-002-timing.log, gate.log, soak.log, smoke.log, p13-enforce.log, p13-report-only.log, phase9-walk*.log, phase10-walk.log, README.md"
  - "13-VALIDATION.md: PRD acceptance 1-6, SC1-5, SAFE-01/02/03/06/07, D-13-01..07, PD-1..PD-46, sink + supply-chain tables, open items"
affects: [phase-13 close-out, ROADMAP Phase 13 sign-off, Phase 14 (deal files, body limits), Phase 19 (panel translations)]
key-files:
  created:
    - .planning/phases/13-content-safety/13-VALIDATION.md
    - .planning/phases/13-content-safety/evidence/perf-summary.md
    - .planning/phases/13-content-safety/evidence/gate.log
    - .planning/phases/13-content-safety/evidence/gate-attempt1-fail.log
    - .planning/phases/13-content-safety/evidence/soak.log
    - .planning/phases/13-content-safety/evidence/smoke.log
    - .planning/phases/13-content-safety/evidence/p13-enforce.log
    - .planning/phases/13-content-safety/evidence/p13-report-only.log
    - .planning/phases/13-content-safety/evidence/phase9-walk.log
    - .planning/phases/13-content-safety/evidence/phase9-walk-demo-open.log
    - .planning/phases/13-content-safety/evidence/phase10-walk.log
  modified:
    - .planning/phases/13-content-safety/evidence/README.md
    - .planning/phases/13-content-safety/evidence/perf.log
    - .planning/phases/13-content-safety/evidence/migration-002-timing.log
requirements-completed: [SAFE-01, SAFE-02, SAFE-03, SAFE-06, SAFE-07]
actuals:
  tokens: 21000   # chars/4 over the files this plan wrote (13-VALIDATION.md, README.md, perf-summary.md, this SUMMARY; logs and JPEGs excluded)
  tasks: 3
  commits: 3      # measured: git rev-list --count d25bcfc..9b839b1 at SUMMARY write; the SUMMARY commit is the 4th
commits: 3
plan_head_before: d25bcfc34e5e13f6757b15d934ce0fb908f392c4
plan_head_after: 9b839b13078e4e2362170ba83b7ed2a0186a2400
duration: 54min
completed: 2026-10-12
status: complete
---

# Phase 13 Plan 14: Final-tree evidence and validation sign-off Summary

**Every evidence command was re-run from scratch on the final Phase 13 tree `d25bcfc`: perf, the 20x suite gate, soak,
smoke and both Phase 9 walks are green with budgets untouched, while the browser runners measured three gaps (a
localStorage flag after logout, a demo-open violation-list read, and a 403 on non-admin `/admin.html` loads) that are
recorded, not fixed, in a 13-VALIDATION.md signed "with gaps".**

## Outcome by task

| Task | Result | Commit |
|------|--------|--------|
| 1 (tracer) Phase 12 budgets with `--assert` + migration 002 timing | **PERF PASS**; write raid 13.7 / task 5.2 ms (Phase 12: 13.4 / 5.0), list-reads p95 103.2 / 104.1 / 101.8 ms (115.2 / 108.4 / 103.5), load-40 p99 88.0 / 85.9 / 91.0 ms on fresh deals (93.9 / 89.7 / 90.8; budget 100), pack worst 6.6 ms + 429 (9.6); migration 002 21.0 ms clean / 75.7 ms with 200 dirty values | `e8c1b64` |
| 2 Gate x20, soak, smoke, phase13-xss x2 modes, Phase 9 walks, Phase 10 runner | gate PASS (second attempt), soak PASS, smoke exit 0, Phase 9 walks 350 / 0 and 18 / 0; phase13-xss 877 PASS / 8 FAIL in each mode; Phase 10 runner 689 PASS / 6 FAIL | `358069d` |
| 3 `13-VALIDATION.md` | signed `signed-off-with-gaps`: PRD acceptance 1-6, SC1-5, SAFE-01/02/03/06/07, D-13-01..07, PD-1..PD-46, sink + supply-chain tables, gaps and open items; full suite recorded once more | `9b839b1` |

## Verdicts (plan success criteria, one line each)

| Check | Verdict |
|-------|---------|
| `npm run perf -- --assert` | **PASS** - `PERF PASS`, `EXIT=0`, Phase 12 budgets unchanged, every number printed beside the Phase 12 value (`evidence/perf.log`, `perf-summary.md`) |
| 20x suite gate, no soak, data files byte-identical | **PASS** - `GATE PASS runs=20` on the second attempt, 1,727 / 0 / 1 skipped of 1,728 tests per run (`evidence/gate.log`); attempt 1 failed at run 6 on the load-sensitive `soak harness: a real 2-process smoke run ...` test and is kept as `gate-attempt1-fail.log` |
| `npm run soak` unchanged | **PASS** - 10,389 acknowledged, 0 lost, audit 1:1, 0 committed-but-unaudited, chain verifies (`evidence/soak.log`) |
| `npm run smoke` | **PASS** - exit 0, 12 visits, 0 with errors, axe critical + serious 37 informational (`evidence/smoke.log`) |
| phase13-xss enforce (default) | **FAIL x8, 877 PASS** - G-1 (4) and G-2 (4); zero violations / canary hits / third-party requests wherever readable (`evidence/p13-enforce.log`, `EXIT=1`) |
| phase13-xss report-only | **FAIL x8, 877 PASS** - the same 8 checks (`evidence/p13-report-only.log`, `EXIT=1`) |
| Phase 9 walk, normal / `--demo-open` | **PASS** - 350 / 0 and 18 / 0 (`evidence/phase9-walk.log`, `phase9-walk-demo-open.log`) |
| Phase 10 runner, all lanes | **FAIL x6, 689 PASS** (Phase 12: 695 / 0) - G-3 (`evidence/phase10-walk.log`, `EXIT=1`) |
| committed `data/demo.db` / `data/control.db` hashes unchanged | **PASS** - guarded in every run; `git status --porcelain -- data` empty at every commit |
| Full suite once more (Task 3) | **PASS** - 1,728 tests, 1,727 pass, 0 fail, 1 skipped, 39.7 s (`evidence/suite-final.log`). Phase 12 final was 1,459; the orchestrator's baseline on this host was the same 1,728 / 1,727 / 1 / ~34 s |
| `13-VALIDATION.md` complete | **DONE** - signed-off-with-gaps; every row names a test or an evidence file + line |

## Needs user confirmation

1. **D-13-03 `frame-ancestors 'self'` instead of the PRD's literal `'none'` (PD-8 / plan-checker W-2).** The header that was
   already shipping is `'self'`; `'none'` would break the portal's own same-origin framing of the overview deck, deck slides
   and the playbook PDF (PRD acceptance 6, demo unchanged), and `'self'` still refuses every foreign framer. Asserted by
   `test/csp-policy.test.js` "strict policy, directive by directive (dev egress defaults)". The 2026-10-11 PRD addendum
   already records it as the locked value; it stays here because it differs from the literal locked text.
2. **Disposition of gaps G-1, G-2, G-3** below (all outside this plan's frozen scope). G-1 in particular is a choice between
   changing the code (do not re-write the legacy-cleanup flag on the credential pages) and changing the wording /
   assertion (allow-list the non-sensitive `ma.legacyCleanup.v1` marker in acceptance 5 and the scenarios).

## Gaps measured on the final tree (recorded verbatim, nothing edited to pass - plan threat T-13-132)

- **G-1 (acceptance 5 / SAFE-07 / D-13-06(b)) - `caching` and `sessionEnd` x real, dev, both CSP modes (4 checks).** After
  logout / "End this session" the landing `/login.html` has `localStorage = ["employeeLanguage","ma.legacyCleanup.v1"]`.
  Everything else in those scenarios passes (`caches.keys()` empty, sessionStorage empty, language kept, no service
  worker, `Clear-Site-Data: "cache", "storage"`, session revoked, `no-store` at 200/401/403/404/409, model cache survives
  ten loads). Cause: since CR3-03 (`2977845`) `login.html` loads `client-storage.js`, whose load-time
  `runLegacyCleanupOnce()` re-writes its once-per-browser flag on the page logout lands on. No user data survives;
  the literal "storage cleared except language keys" wording is not met by one constant flag. Unit tests do not load the
  login page, so `node --test` cannot see it.
- **G-2 (acceptance 2 / 4 evidence) - demo-open lane, 4 scenarios `scenario threw: csp-violations answered 403`.** All
  in-page checks of `demoWalk`, `egress`, `transformersImport` and `storedXss` passed; only the closing server-side
  violation-list read failed. Cause: the runner signs in as the demo admin and also sends `X-Admin-Token`; CR3-02
  (`2977845`) makes the session win, and in open mode that session has no `portalUser`, so the inline admin route is 403.
  A proof-tool incompatibility with the intended CR3-02 precedence, not a leak; the dev lane reads the same pages clean.
- **G-3 (acceptance 6) - Phase 10 runner, 6 checks.** A non-admin (hrbp / employee / pmo, demo `karen`) opening
  `/admin.html` raises `GET /api/admin/egress 403` (`authzRoleMatrix@real` 5, `demoShowcaseUnchanged@dev` 1; "no 401/403
  raised by the page load"). Cause: `admin.js` `loadEgressPanel()` (13-08) fetches the admin-only snapshot
  unconditionally. No data returned; it is the Phase 11 "a page load raises no refused responses" contract. The node
  suites for Phases 9-12 are green, so only the browser runner sees it.
- **G-4 - evidence size.** The directory is 1,668 KB (`du -sk`; 1,573,612 B apparent) against the plan's 1,500 KB cap; it was
  1,280 KB before this plan from the retained 13-12 / 13-13 history and nothing may be deleted. Recorded, not trimmed.

## Deviations from Plan

**1. [Resume] Re-ran everything on the final tree on another host.** The earlier logs were stale (five merges later); see
13-VALIDATION.md "Deviations" 2. Host: macOS arm64, 18 CPUs, Node v22.23.3, Playwright 1.63.0 + Chromium 1243, axe-core
4.13.0, read-only installs belonging to another project (nothing installed or copied; their paths scrubbed from the
committed logs).
**2. [Rule 3 - environment] Gate attempt 1 failed on a load-sensitive test; the gate was re-run from run 1.** The first
attempt's wrapper also false-alarmed on the empty `-wal` / `-shm` sidecars a clean open leaves; corrected to the runners'
own comparison rules for attempt 2. Both logs are kept.
**3. [Evidence] Phase 10 runner screenshots went to a scratch directory** (about 1.1 MB; the evidence directory was
already above the cap), only its log is committed (Phase 12 precedent).
**4. [Evidence] Log hygiene.** Repo / scratch / tool paths printed by the tools were replaced with placeholders
(`<repo>`, `<scratch>`, `<tmpdir>`, `<host-local>`) before commit; no verdict line was touched.
**5. [Waiting] Background runs were awaited with an event-driven file watcher and the harness notifications** (no sleep, no
poll loop).

## Host-specific caveats

- A different Mac than the earlier Phase 13 evidence (18 CPUs vs 11); Docker owns port 3000 here and was not touched.
- Playwright 1.63.0 / axe-core 4.13.0 differ from the 1.58 - 1.62 used by 13-12 / 13-13; Chromium revision 1243.
- load-40 (85.9 - 91.0 ms against 100 ms) remains the thin Phase 12 budget and is met only on a quiet host (host load
  3.5 - 5.9 during the run).
- The only skipped test is the win32-only `slide-upload-safety (k)`.

## Known Stubs

None. No stubs, skipped tests (beyond the win32-only row) or unrun verifies; no `.planning/WINDOWS.md` entries.

## Threat Flags

None - evidence and documentation only. (G-3 is a behaviour observation on an existing route, not new surface.)

## Self-Check: PASSED

- Present: `13-VALIDATION.md`, `evidence/README.md`, `perf.log`, `perf-summary.md`, `migration-002-timing.log`, `gate.log`,
  `gate-attempt1-fail.log`, `suite-final.log`, `soak.log`, `smoke.log`, `p13-enforce.log`, `p13-report-only.log`,
  `phase9-walk.log`, `phase9-walk-demo-open.log`, `phase10-walk.log`.
- Commits `e8c1b64`, `358069d`, `9b839b1` are ancestors of HEAD; the SUMMARY is committed after this block.
- Only files under `.planning/phases/13-content-safety/` differ from `d25bcfc`; no STATE.md / ROADMAP.md edit; no deletion;
  `git status --porcelain -- data` empty.
- The self-check covers existence and commits only: the browser gaps G-1..G-3 and the size gap G-4 above are genuine open
  results, not self-check failures.
