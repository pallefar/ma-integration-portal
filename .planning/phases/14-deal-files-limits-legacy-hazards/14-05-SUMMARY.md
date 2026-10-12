---
phase: 14-deal-files-limits-legacy-hazards
plan: 05
subsystem: static-serving / legacy-file-hazards
tags: [security, static-guard, sent-emails, uploads, windows-spellings, symlink-identity, real-mode, tracer]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "14-01 deal store + gated /api/files route, test/helpers/deal-files-server.js child-server fixture"
  - phase: 13-content-safety
    provides: "windowsAmbiguousPath first middleware (CR-A01), slideUpload.migrateLegacySlidesAtBoot, the /uploads/slides mount"
provides:
  - "lib/staticGuard.js createStaticGuard({publicDir, rules}) -> {middleware, judge}, rulesForMode(isReal), REAL_MODE_RULE"
  - "lib/requestPath.js windowsFoldedForms(rawPath) - comparable Windows/POSIX folded spellings of a request path"
  - "real mode: /sent_emails and /uploads (every spelling, alias and Windows quirk) answer 404 text/plain 'Not found' before the session gate"
  - "real mode: no legacy slide boot move, no /uploads/slides mount - public/ is never read, moved or served"
  - "the Phase 15 seam named in lib/staticGuard.js (rule table + moduleAllows(forms) + /api/files kind mapping), no Phase 15 code"
affects: [14-03, 14-04, 14-09, 14-10, 15]

plan_head_before: a7a5744c53346ca3c1243111a00728397a2ecc8a
plan_head_after: cb25609637121b905bc66d7d28ed47e3006b0a57

actuals:
  tokens: 10200    # chars/4 over the added lines of the realized diff (40,873 chars)
  tasks: 2
  commits: 4       # MEASURED: git rev-list --count a7a5744..cb25609 (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "judge file IDENTITY (fs.realpathSync.native), not only spelling; rules exist only in real mode, otherwise a bare next() with zero fs calls"
    - "two independent Windows layers (first-middleware predicate + guard's own folding) each tested alone"
    - "child-process raw-path HTTP matrix (node:http, literal path bytes, no client normalisation)"

key-files:
  created:
    - lib/staticGuard.js
    - test/static-guard.test.js
  modified:
    - lib/requestPath.js
    - server.js

key-decisions:
  - "One guard, mounted once, directly after the credential-lockdown middleware (before the /api no-store middleware, parsers, '/', slides, terminal .html, asset stamper, public static)"
  - "Prefix match on spelling applies to every method; the identity (realpath) step applies to GET/HEAD outside /api only; /api forms are left to the gate"
  - "Real mode: legacy slide move and the four /uploads/slides registrations skipped; sweepStaleTmp stays (works outside public/)"

requirements-completed: [SAFE-04]   # D-14-06 slice; SAFE-04 as a whole also needs 14-02..14-04, 14-09, 14-10

coverage:
  - id: D1
    description: "Real mode answers every spelling of /sent_emails and /uploads 404 text/plain 'Not found' (GET+HEAD, anonymous and authenticated)"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/static-guard.test.js#static-guard real mode: every spelling of /sent_emails and /uploads is a fixed 404 text/plain `Not found`"
        status: pass
    human_judgment: false
  - id: D2
    description: "Dev and demo-open: the tracked e-mail serves anonymously, byte-identical to its git blob; no rule, zero fs calls"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/static-guard.test.js#static-guard tracer: dev and demo-open serve the tracked e-mail anonymously, byte-identical to its committed blob"
        status: pass
      - kind: unit
        ref: "test/static-guard.test.js#static-guard dev rules: judge never refuses and makes ZERO fs calls over 1,000 requests"
        status: pass
    human_judgment: false
  - id: D3
    description: "Identity: symlink alias, file symlink, symlinked ruled tree, file-system Unicode case-fold are refused by identity alone"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/static-guard.test.js (identity rows + HTTP symlink / U+017F rows)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Windows spellings refused by the guard alone and by the Phase 13 first middleware alone; win32-gated live row present"
    requirement: SAFE-04
    verification:
      - kind: unit
        ref: "test/static-guard.test.js#static-guard windows: each spelling is refused by the guard on its own AND by the Phase 13 first-middleware predicate on its own"
        status: pass
      - kind: integration
        ref: "test/static-guard.test.js#static-guard windows (live)"
        status: skipped   # win32-only; skipped on this darwin host by design
    human_judgment: false
  - id: D5
    description: "Real mode never touches public/: planted legacy slide stays byte-identical and unserved with the boot move opted in; no slides mount"
    requirement: SAFE-04
    verification:
      - kind: integration
        ref: "test/static-guard.test.js#static-guard real mode: no /uploads/slides mount and no legacy slide move"
        status: pass
      - kind: structural
        ref: "test/static-guard.test.js#static-guard structural (mount order; slides gate)"
        status: pass
    human_judgment: false

duration: ~1.5h wall (loaded host)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 05: Legacy file-tree static guard Summary

**One identity-based static guard, mounted once at the edge, makes `/sent_emails` and `/uploads` not exist in real-deal mode under any spelling, symlink alias, case-fold or Windows quirk (fixed 404 `text/plain` `Not found`), while dev and demo-open keep the legacy mounts byte-for-byte and real mode no longer moves or serves anything under `public/`.**

## What shipped

### Task 1 (tracer) - the guard
- `lib/staticGuard.js` (new): `createStaticGuard({ publicDir, rules })` -> `{ middleware, judge(rawPath, method) }`, `rulesForMode(isReal)`.
  Real mode has one rule, `real-mode-legacy-file-mounts`, prefixes `/sent_emails` and `/uploads`; dev/demo have none, so `middleware` is a bare `next()` and `judge` returns before any fs call. `judge` layers: (1) spelling - every `windowsFoldedForms` form against the prefixes; (2) the Phase 13 `windowsAmbiguousPath` predicate re-judged on its own (non-/api); (3) identity - for GET/HEAD outside /api, `fs.realpathSync.native` of the file the public static would serve, refused when it lies under a ruled prefix (inside the root: relative path compared lowercased; outside the root: against the real path of each ruled tree). Refusal = `X-Content-Type-Options: nosniff` + 404 `text/plain` `Not found`.
- `lib/requestPath.js`: `windowsFoldedForms(rawPath)` beside `windowsAmbiguousPath` (PD-16): decode once (undecodable -> raw only), `\` -> `/`, per-segment `:`-stream cut and trailing dot/space strip (not for exact `.`/`..`) BEFORE `path.posix.normalize`, `//` collapsed, trailing `/` dropped, each also lowercased, de-duplicated.
- The header of `lib/staticGuard.js` states the mitigation (identity, not spelling) and names the Phase 15 seam exactly: module page/asset rules and the `/` fallback join this rule table; `moduleAllows(forms)` joins gatePolicy before the isOpenMode short-circuit; `/api/files/<kind>/` maps communications -> comms, media/slides -> cms. No Phase 15 code path exists in the file.

### Task 2 - real mode never touches public/
- `server.js`: `if (!dbFiles.IS_REAL_MODE) slideUpload.migrateLegacySlidesAtBoot();` and the four `/uploads/slides` registrations wrapped in `if (!dbFiles.IS_REAL_MODE) { ... }` (constants outside; `sweepStaleTmp()` unchanged). `[security]` comment explains: real mode serves slides only through `/api/files`.

## Contract for later plans

- **Guard**: `require('./lib/staticGuard')` -> `createStaticGuard`, `rulesForMode`, `REAL_MODE_RULE`. `server.js` holds the instance as `staticGuard` (`staticGuard.judge(rawPath, method)` is usable by tests). Adding a Phase 15 module rule = another `{ id, prefixes }` entry in `rulesForMode`'s table.
- **Real mode has no `/uploads` and no `/sent_emails` of any kind.** 14-03 (media) and 14-04 (slides) MUST NOT mount `/uploads/...` URLs in real mode; deal files are `/api/files/<kind>/<name>` only. In real mode the existing slide upload / media upload routes still return `/uploads/...` URLs until 14-03/14-04 rework the lanes - those URLs are 404 now (by design; scripts/uat/phase13-xss.js real lane is the 14-04 amendment noted in 14-PLAN-CHECK I-3).
- **14-10 perf budgets**: real mode costs one `realpath` per non-/api GET/HEAD (T-14-55, accepted); dev/demo cost nothing.
- `windowsFoldedForms()` is the shared folded-spelling helper for any later prefix rule.

## Every spelling tested and what was observed per lane

Real child (anonymous; GET and HEAD each; `Content-Type: text/plain; charset=utf-8`, body `Not found`, HEAD no body; `nosniff` on guard-answered ones). The same status/body is returned to a bound Integration Lead and to an admin.

| spelling (raw path as sent) | real |
|---|---|
| `/sent_emails/comm_1783454326531.html` | 404 |
| `...html?v=1` | 404 |
| `/SENT_EMAILS/...`, `/Sent_Emails/...` | 404 |
| `/%73ent_emails/...` | 404 |
| `/sent_emails%2F<name>` | 404 |
| `/js/../sent_emails/...` (sent raw) | 404 |
| `/js/%2e%2e/sent_emails/...` | 404 |
| `//sent_emails//...` | 404 |
| `/sent_emails./...`, `/sent_emails%20/...`, `/sent_emails%5C<name>` | 404 |
| `/sent_emails::$DATA/...`, `/SENT_E~1/...` | 404 |
| `/sent_emails`, `/sent_emails/` | 404 |
| `/uploads`, `/uploads/`, `/uploads/slides/1_aa_probe.html`, `/uploads/foo`, `/UPLOADS/foo`, `/%75ploads/slides/x.html`, `/js/../uploads/foo` | 404 |
| symlink alias `public/__p14_alias` -> `sent_emails` (`/__p14_alias/<name>`, `/__p14_alias`, HEAD) | 404 |
| `/%C5%BFent_emails/<name>` (U+017F; the APFS volume folds it to `s`) | 404 |
| planted `public/uploads/slides/1_aa_probe.html` with `MA_TEST_LEGACY_SLIDE_MOVE=1` | 404; file still in place, byte-identical, not in `<MA_DATA_DIR>/slides`; rest of `public/` hash unchanged |
| positive controls `/index.html`, `/js/transitions.js` | 200 |

Dev and demo-open children: the tracked e-mail answers anonymous 200 `text/html`, bytes equal `git show HEAD:public/sent_emails/comm_1783454326531.html`; `/uploads/foo` is the SPA fallback (200 html, not `Not found`); controls prove the bypasses are live without the guard (`/__p14_alias/<name>` 200, `/%C5%BFent_emails/<name>` 200). In-process: an `express.static` app answers 9 legacy spellings identically with and without the dev-rules guard (status, bytes, headers), and 1,000 judge + 1,000 middleware calls with dev rules record zero fs calls (spy positive control: real rules do call `realpath`).

Unit tables over a temp `public/` (real rules): 18 spellings refused, 9 pass (`/`, `/index.html`, `/js/app.js`, `/sent_emails_extra.html`, `/uploads-help.html`, `/some/page`, `/api/files/communications/comm_x.html`, `/api/uploads`, `/%zz`); `POST` on a ruled spelling refused; symlinked-alias / file symlink / out-of-root symlinked tree refused with `via: 'identity'`; a missing file through an alias has no identity (passes to static).

Windows two-layer table (each refused by `windowsAmbiguousPath()` alone AND by `judge()` alone): `/sent_emails./x`, `/sent_emails%20/x`, `/uploads%5Cslides%5Cx.html`, `/sent_emails::$DATA/x` (guard `via: spelling`), `/SENT_E~1/x` (guard `via: windows-spelling`). A `path.win32` simulation shows the first three name the legacy file under Win32. The `process.platform === 'win32'` live row exists and is skipped on this host.

## server.js regions edited (for the wave union-merge)

1. **Lines ~304-317**, directly after `app.use(lockdownMiddleware(credentialLockdown, ...))`: a `[security]` comment, the `require('./lib/staticGuard')`, `const staticGuard = createStaticGuard({...})`, `app.use(staticGuard.middleware);`. Hot spot (b) with 14-06's parser block (starts ~25 lines below, after the no-store middleware): textually disjoint.
2. **Lines ~485-532** (slides block): a 5-line `[security]` comment + `if (!dbFiles.IS_REAL_MODE)` on the `migrateLegacySlidesAtBoot()` line, and the four `/uploads/slides` registrations wrapped in `if (!dbFiles.IS_REAL_MODE) { ... }` with the 33 inner lines re-indented by two spaces (the only whole-line changes; their bodies are byte-for-byte). Hot spot (a): 14-03's `/uploads` mount lands ~25 lines below (next to the 14-01 `/sent_emails` override mount, which sits before `express.static(public)`), and nothing else touches these lines. If a sibling edited an inner line of that block, take its edit and re-apply the two-space indent.
3. Nothing else in server.js. No other file was modified.

## Deviations from Plan

### Auto-fixed / hardening

**1. [Rule 2 - Missing critical functionality] `:`-stream folding in `windowsFoldedForms`**
- **Found during:** Task 2 matrix design (`/sent_emails::$DATA/x`).
- **Issue:** PD-16's fold list has no NTFS-stream step; `/sent_emails::$DATA/x` only died via the `:` predicate, so the guard alone did not "refuse it by itself" through folding.
- **Fix:** cut each segment at its first `:` before stripping trailing dots/spaces. Only widens refusal (a ruled prefix with `:suffix` is refused).
- **Files:** lib/requestPath.js. **Commit:** dc9765c

**2. [Rule 2] Identity fallback when the ruled tree is itself a symlink outside the static root**
- **Issue:** if `public/sent_emails` is a symlink to an external directory, an alias into that directory resolves outside `realpath(public)` and the in-root relative comparison would not see it.
- **Fix:** when the resolved real path is outside the root, compare against `realpath(publicDir + prefix)` of each ruled tree. One extra realpath per ruled prefix only on that branch.
- **Files:** lib/staticGuard.js. **Commit:** dc9765c (test row in d24b330)

**3. [Observation] a real identity bypass exists on this host**
On the APFS case-insensitive volume `/%C5%BFent_emails/<name>` (U+017F LATIN SMALL LETTER LONG S) is served by express.static as `sent_emails/<name>` and no spelling form (lowercase, fold) names the prefix. Only the `realpathSync.native` identity step refuses it; the row is probe-gated so it skips on volumes that do not fold, and it is the test that justifies "identity, not spelling".

**4. [Test robustness] planted-legacy-slide row retries once**
`public/uploads/slides` is shared with `slide-upload-safety (d)`, whose dev boot (move opted in) sweeps every servable name there during the parallel full suite. The row distinguishes that (file found in `<repo>/data/slides`, never in the real child's own `<MA_DATA_DIR>/slides`) from a real-mode move, and retries once; a real-mode move still fails it deterministically (observed RED).

**5. [Plan flexibility, per plan text] guard directory constant**
The guard is created with `path.join(__dirname, 'public')` rather than `ASSET_STAMP_PUBLIC_DIR`, which is defined ~100 lines after the lockdown middleware (the plan allowed "an equivalent constant").

### Existing tests
No existing test was amended. `slide-upload-safety` (c) (structural order) and (d) (dev boot move) pass unchanged; `caching-safe07` and `path-canonical-gate` pass unchanged.

### Auth gates
None.

## TDD Gate Compliance

- **Task 1 (tracer)**: RED `21c5d55` (target `real mode answers the tracked e-mail 404` failed `200 !== 404`; the structural row failed because no guard existed; the dev/demo rows were already green by design - they assert the unchanged legacy contract), GREEN `dc9765c`.
- **Task 2 (tdd)**: RED `d24b330` - the `real mode: no /uploads/slides mount and no legacy slide move` row and the structural slides-gate row failed (the real boot moved the planted file); `check tdd-red-evidence` -> `RED_EVIDENCE_OK` (`target_test_failed`, TAP). Semantic assessment: the target executed and failed on the planned assertion for the intended reason. GREEN `cb25609`. The matrix rows (spellings, identity, Windows, dev zero-fs) were green on arrival because the guard shipped complete in Task 1; to prove they have teeth, 5 single-point mutations were run against `lib/staticGuard.js` and each was caught by at least one row: identity step removed (5 rows), spelling folded forms removed (3), Windows predicate layer removed (1), out-of-root fallback removed (1), rules returned in dev (6). The file was restored after each.

## Issues Encountered
- The host has no git identity; commits used per-command `GIT_AUTHOR_*`/`GIT_COMMITTER_*` env vars only (no config written).
- `git status --porcelain -- data public` was empty after every run; the alias symlink and planted slide are created and removed within their rows (`finally`).

## Verification
- `node --test test/static-guard.test.js test/slide-upload-safety.test.js`: 33 tests, 31 pass, 0 fail, 2 skipped (both win32-gated live rows).
- **Full suite at the end (loaded host, indicative timing): 1789 tests, 1786 pass, 0 fail, 3 skipped (the pre-existing skip + 14-01's win32 live row + this plan's win32 live row), ~126 s.** Baseline on the base commit was 1772 / 1770 / 0 / 2; +17 tests (this plan's file). The known soak/sanitizer intermittents did not fail.
- `git status --porcelain -- data public` empty.

## Known Stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-50..T-14-55); the guard removes surface. T-14-55 (per-request realpath, real mode only) is accepted as planned; 14-10 re-asserts budgets.

## Hand-offs / not done here (by design)
- Real-mode slide/media upload routes still hand back `/uploads/...` URLs until 14-04/14-03 switch them to the deal store; those URLs are 404 in real mode now.
- `DEPLOYMENT.md` prose for this guard belongs to 14-09.
- The Phase 15 module rules and the `/` fallback are NOT built; the seam is named in `lib/staticGuard.js`.

---
*Phase: 14-deal-files-limits-legacy-hazards*
*Completed: 2026-10-12*

## Self-Check: PASSED
- Files present: lib/staticGuard.js, lib/requestPath.js, server.js, test/static-guard.test.js.
- Commits reachable from HEAD: 21c5d55, dc9765c, d24b330, cb25609.
