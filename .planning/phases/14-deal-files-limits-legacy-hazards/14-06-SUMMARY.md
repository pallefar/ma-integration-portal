---
phase: 14-deal-files-limits-legacy-hazards
plan: 06
subsystem: request-body limits / content-safety
tags: [security, body-limits, express, body-parser, dos, tracer]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "14-01 test fixtures (route inventory, deal-fixture), consolidated /api gate unchanged in shape"
  - phase: 13-content-safety
    provides: "slide/media upload checkers (slide-too-large, media-too-large), CSP-report route-local 4 KB parser, caching-safe07 no-store-before-parser contract"
provides:
  - "2 MiB default express.json limit on /api only; urlencoded parser removed"
  - "LARGE_BODY_ROUTES + isLargeBodyRoute(forms, method) + bodyParserFailure(err) beside the parsers (server.js)"
  - "app.LARGE_BODY_ROUTES and app.largeBodyParser (16 MiB), parsed by the consolidated /api gate only after authorization"
  - "fixed 413 { error: 'This request is too large.', code: 'body-too-large' } and 415 body-encoding-unsupported bodies"
  - "test/body-limits.test.js: measured Save-all recompute from a demo.db copy"
affects: [14-07, 14-09, 14-10]

plan_head_before: a7a5744c53346ca3c1243111a00728397a2ecc8a
plan_head_after: 48944f61987bd4e18780a7e3fa4e5d339b902324

actuals:
  tokens: 7000     # chars/4 over the added lines of the realized diff (27,986 chars)
  tasks: 3
  commits: 6       # MEASURED: git rev-list --count a7a5744..48944f6 (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "default parser skips an allowlisted route; the gate parses it after auth (call-time lookup of app.largeBodyParser)"
    - "one body-parser error mapper shared by the app-wide error middleware and the gate's parser callback"
    - "byte-counter early-answer + spy call count to prove 'never read before authorization'"

key-files:
  created:
    - test/body-limits.test.js
  modified:
    - server.js
    - validators/settings.js
    - test/caching-safe07.test.js
    - test/csp-report.test.js

key-decisions:
  - "Default limit 2 MiB (2,097,152 B) on canonical /api requests only: measured Save-all 310,234 B x 4 = 1,240,936 B"
  - "Large-body allowlist is exactly POST /api/media, /api/slides/upload, /api/rag/upload, decided over every pathForms spelling (ANY form matches); parsed at 16 MiB (13,981,016 B base64 + envelope) after session, must-change, deal bind, demo-only and role checks (open mode: right before validation)"
  - "Literal limits stay inline ('2mb', '16mb') at the three express.json( call sites so the static pin and caching-safe07's literal anchor remain greppable"

requirements-completed: [SAFE-05]

coverage:
  - id: B1
    description: "2 MiB + 1 byte JSON body to a non-upload /api route (admin) and to the public login path answers the fixed 413 body-too-large with Cache-Control: no-store and no Unhandled route error line; 1.9 MiB is parsed"
    requirement: SAFE-05
    verification:
      - kind: integration
        ref: "test/body-limits.test.js#tracer: admin POST /api/i18n with a 2 MiB + 1 byte body -> fixed 413, no-store, no stack line"
        status: pass
      - kind: integration
        ref: "test/body-limits.test.js#tracer: an anonymous 2 MiB + 1 byte POST /api/auth/login is bounded too (public path, same fixed 413)"
        status: pass
    human_judgment: false
  - id: B2
    description: "app.LARGE_BODY_ROUTES is exactly the three upload routes, each a registered POST route; server.js has exactly three express.json( calls (2mb, 16mb, 4kb) and no urlencoded layer"
    requirement: SAFE-05
    verification:
      - kind: integration
        ref: "test/body-limits.test.js#allowlist: app.LARGE_BODY_ROUTES is exactly the three upload routes and each is a registered POST route"
        status: pass
      - kind: integration
        ref: "test/body-limits.test.js#static: exactly three express.json( call sites (2mb default, 16mb large parser, 4kb csp-report) and no urlencoded parser"
        status: pass
    human_judgment: false
  - id: B3
    description: "Anonymous / employee / hrbp 15 MiB uploads answered 401/403 after <= 64 KB sent; large parser spy count 0; admin 16 MiB + 1 -> 413; admin ~15 MiB slide -> slide-too-large; demo-open anonymous 3 MiB slide parsed then checker-refused"
    requirement: SAFE-05
    verification:
      - kind: integration
        ref: "test/body-limits.test.js#refused callers: an anonymous / employee / hrbp 15 MiB upload is answered 401/403 after <= 64 KB, the large parser never runs"
        status: pass
      - kind: integration
        ref: "test/body-limits.test.js#admin: a 16 MiB + 1 byte body to POST /api/media is the fixed 413 from the large parser"
        status: pass
      - kind: integration
        ref: "test/body-limits.test.js#admin: a ~15 MiB POST /api/slides/upload (valid base64, 11 MiB decoded) is parsed, then refused slide-too-large"
        status: pass
      - kind: integration
        ref: "test/body-limits.test.js#demo-open: an anonymous 3 MiB POST /api/slides/upload is parsed by the large parser and answered by the checker"
        status: pass
    human_judgment: false
  - id: B4
    description: "Spelling variants /api//media, /api/media/, /api/%6dedia are large-body for the predicate (parsed after auth, spy count 1 for admin, 0 for anonymous)"
    requirement: SAFE-05
    verification:
      - kind: integration
        ref: "test/body-limits.test.js#spelling variants of an upload route are large-body for the predicate (parsed after auth, not cut at 2 MiB)"
        status: pass
    human_judgment: false
  - id: B5
    description: "415 body-encoding-unsupported for charset/content-encoding, 400 malformed JSON unchanged, on the default parser and on the gate's parser callback (shared mapping)"
    requirement: SAFE-05
    verification:
      - kind: integration
        ref: "test/body-limits.test.js#encoding: an unsupported charset or content encoding is 415, malformed JSON stays 400 - on the default parser and on the gate"
        status: pass
    human_judgment: false
  - id: B6
    description: "Translations Save-all recomputed from a demo.db copy: 310,234 B, 4x <= 2 MiB, posts 200; 500-row org paste (273,546 B) not refused"
    requirement: SAFE-05
    verification:
      - kind: integration
        ref: "test/body-limits.test.js#Save-all: the Translations body recomputed from a demo.db copy is under a quarter of the default and is accepted (200)"
        status: pass
      - kind: integration
        ref: "test/body-limits.test.js#org import: a 500-row paste with long names and CJK titles is under the default and not refused 413"
        status: pass
    human_judgment: false
  - id: B7
    description: "caching-safe07 still proves no-store precedes every parser and pins the exact 413 body; csp-report WR-A01 spy follows the jsonParser layer; slide-upload-safety unchanged and green"
    requirement: SAFE-05
    verification:
      - kind: integration
        ref: "test/caching-safe07.test.js, test/csp-report.test.js, test/slide-upload-safety.test.js"
        status: pass
    human_judgment: false

duration: ~1.5h wall (loaded host)
completed: 2026-10-12
status: complete
---

# Phase 14 Plan 06: Per-route body limits (SAFE-05 / D-14-07) Summary

**Every `/api` request is now parsed at a measured 2 MiB; exactly three upload routes are parsed at 16 MiB and only after the caller passed session, must-change, deal bind, demo-only and role checks; oversize answers a fixed 413 `body-too-large` instead of a logged 500; `express.urlencoded` is gone.**

## Performance

- **Tasks:** 3 of 3 (Task 1 tracer, Task 2 tdd, Task 3 auto)
- **Commits:** 6 code commits + this SUMMARY
- **Files:** 5 (1 created, 4 modified), +504 / -35 lines (timings indicative only, loaded host)

## What shipped

### Task 1 - tracer (2 MiB default)
- `server.js` parser block: `express.json({ limit: '2mb', type })` where `type` = JSON content type AND not the csp-report path AND the canonical path is `/api` or under it AND (Task 2) not a large-body route. `express.urlencoded` deleted.
- `bodyParserFailure(err)`: `entity.too.large` -> 413 `{ error: 'This request is too large.', code: 'body-too-large' }`; `entity.parse.failed` -> 400 `{ error: 'Malformed JSON in request body.' }` (unchanged); `charset.unsupported` / `encoding.unsupported` -> 415 `{ error: 'Unsupported request body encoding.', code: 'body-encoding-unsupported' }`; anything else `null` (falls through to the existing handlers). The mapper writes no log line.
- `[security]` comment carries the measurement (310,234 B x 4 = 1,240,936 B -> 2 MiB) and the 16 MiB derivation.

### Task 2 - three large-body routes after auth
- `LARGE_BODY_ROUTES = Object.freeze(['/api/media', '/api/slides/upload', '/api/rag/upload'])`, `isLargeBodyRoute(forms, method)` (POST and ANY `pathForms` spelling in the list), `app.LARGE_BODY_ROUTES`, `app.largeBodyParser = express.json({ limit: '16mb' })`.
- `parseLargeBody(req, res, next, proceed)`: runs `app.largeBodyParser` (looked up at call time), maps parser errors through `bodyParserFailure`, forwards other errors to `next(err)`. Called from the consolidated `/api` gate in the open-mode branch (right before validation) and, guarded by `isLargeBodyRoute`, just before the gate's closing `validators.validationMiddleware(req, res, next);`.

### Task 3 - measured rows and amendments
- Save-all recomputed from a temp COPY of the committed `data/demo.db` line-for-line as `public/js/admin.js` builds it.
- Two deliberate test amendments (below) and a comment refresh in `validators/settings.js` (schema lines untouched).

## Measured numbers (re-run on every suite run)
| Body | Bytes | Note |
|---|---|---|
| Translations Save-all (1,076 keys x 4 languages) | **310,234** | 4 x = 1,240,936 <= 2,097,152 (2 MiB); POST answers 200 `success: true` |
| 500-row org paste, CJK titles/names (synthetic fixture) | **273,546** | below 2 MiB, POST `/api/org/positions/import` answers 201 |
| 10 MiB decoded slide (base64) | 13,981,016 | + JSON envelope < 16 MiB cap |
| Probe in test: 11 MiB decoded slide | ~15.4 MB (14.7 MiB) | admin: parsed, then `slide-too-large` 413 |

Observation (not a defect): `OrgImportRowSchema` allows 4,000-character cells, so a deliberately pathological 500 x 5 x 4,000-char CJK paste (tens of MB) would be refused 413 at 2 MiB. No legitimate paste approaches that; the realistic bound is the measured one above.

## Deliberate test amendments (single-owner, recorded)
1. `test/caching-safe07.test.js`: (a) `installProvocationRoutes()` keeps the `jsonParser` lookup and the "only the CSP-report limiter may sit between no-store and the parser" walk unchanged and adds "no `urlencodedParser` layer remains"; (b) the oversize row is now a 2 MiB + 1 KiB body asserted as exactly 413 with the exact `body-too-large` body (title `413(500)` -> `413`), 413 added to the required status set; (c) the static order test's literal became `app.use(express.json({\n  limit: '2mb',`, keeping no-store < limiter < json.
2. `test/csp-report.test.js`: the WR-A01 spy test finds the `jsonParser` layer (the `urlencodedParser` layer no longer exists) and splices after it, plus a "layer is gone" assertion. Every asserted status (415/413/429) is unchanged.
- `test/slide-upload-safety.test.js` NOT edited; green (the 13.33 MiB probe fits 16 MiB).

## server.js regions edited (for the orchestrator's union merge)
Line numbers are in THIS branch (base `a7a5744`); anchors by name are the reliable handle.
- **R1 - parser block, ~lines 349-440:** from the new `[security] SAFE-05 / D-14-07` comment + `LARGE_BODY_ROUTES` / `isLargeBodyRoute` / `bodyParserFailure` (inserted directly after the CSP-report limiter `app.use`, before the old `app.use(express.json({`), through the replaced `express.json` (limit `'2mb'`), the deleted `express.urlencoded`, `app.LARGE_BODY_ROUTES` / `app.largeBodyParser` / `parseLargeBody`, and the rewritten parse-error mapper (ends right before the "The app now starts on the M&A HR Integration Enablement overview" comment). The CSP-report limiter above it is untouched (its comments still say "50 MB parsers"; left alone to avoid widening the diff).
- **R2 - gate open-mode branch, ~line 1222:** inside `if (isOpenMode(req)) { req.portalUser = null; ...` the `return validators.validationMiddleware(...)` became `return parseLargeBody(req, res, next, () => validators.validationMiddleware(req, res, next));` (+ 2 comment lines).
- **R3 - gate tail, ~line 1292:** a `[security]` comment block and `if (isLargeBodyRoute(req.gatePathForms, req.method)) { return parseLargeBody(...); }` inserted immediately BEFORE the unchanged final `validators.validationMiddleware(req, res, next);\n  }, onResolverDenied);`.
- Hot-spot notes (PLAN-CHECK I-1): (b) 14-05's guard line after `lockdownMiddleware(...)` sits ~45 lines above R1's first hunk; (c) 14-07's `DEMO_ONLY_PREFIXES`/unmount block is ~120 lines above R3; (d) the `app.LARGE_BODY_ROUTES` / `app.largeBodyParser` seam assignments are in R1 (not the module.exports tail).

## What later plans can rely on
- 14-07: the gate's closing `validators.validationMiddleware(req, res, next);` literal is intact (test/denial-audit.test.js locates the gate body by it); `gatePolicy` / `DEMO_ONLY_PREFIXES` untouched.
- 14-09 / 14-10: `app.largeBodyParser` is the one 16 MiB parser (wrap it to prove "not read before auth"); the 413 body is `{ error: 'This request is too large.', code: 'body-too-large' }`; urlencoded bodies are no longer parsed anywhere in the app; document in DEPLOYMENT.md that the demo too now has the 2 MiB default (PLAN-CHECK I-4).
- 14-03 / 14-04 media and slide routes receive `req.body` already parsed (16 MiB) by the gate before their handler; no handler change is needed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] gate tail edit broke an unrelated structural test's anchor**
- **Found during:** Task 3 (first full-suite run)
- **Issue:** `test/denial-audit.test.js` ("the gate has no raw 401/403 left") locates the gate body by the exact text `validators.validationMiddleware(req, res, next);\n  }, onResolverDenied);`; my first edit wrapped that call in `parseLargeBody(...)`, so the anchor vanished.
- **Fix:** kept the plain closing call as the last statement and made the large-body parse a guarded early `return` before it (behaviour identical). No change to the other plan's test file.
- **Files modified:** server.js
- **Commit:** 48944f6

### Observations (no code change)
- The full suite is load-sensitive on this host (7 executors): across three full runs the failing set changed each time (`audit-lifecycle*` fetch-failed, `control-plane-serialization (a)`, `slide-upload-safety (d)`); every one passes alone and the last full run was clean. None touches the parser block.
- Stale prose: three comments in server.js (CSP-report limiter block and the route's own header) and the csp-report test header still say "app-wide 50 MB parsers". Left untouched deliberately (outside this plan's regions; wording only).

### Auth gates
None.

## TDD Gate Compliance
- **Task 1 (tracer):** RED `bdbd5b5` - target tests failed on the planned assertions (`413` expected, `200` actual for the admin i18n body; `413` expected, `401` actual for login). GREEN `e3a01ae`. The 1.9 MiB row was green on arrival (it guards against over-tightening).
- **Task 2 (tdd):** RED `591eecf` - seven target tests failed for the intended reason (`app.LARGE_BODY_ROUTES` undefined / only two `express.json(` call sites / `app.largeBodyParser` not exposed); the 415/400 mapping row failed on `app.largeBodyParser must be exposed`. GREEN `3bfd78b`; closing fix `48944f6`.
- **Task 3:** rows were green on arrival by design (they measure existing behaviour once Tasks 1-2 landed); commit `bd5220d`.

## Verification
- `node --test test/body-limits.test.js test/caching-safe07.test.js test/csp-report.test.js test/slide-upload-safety.test.js` -> 71 tests, 70 pass, 0 fail, 1 skipped.
- Also green: `test/write-validation-coverage.test.js`, `test/auth-route-inventory.test.js`, `test/media-upload-safety.test.js`, `test/denial-audit.test.js`.
- **Full suite at the end: 1786 tests, 1784 pass, 0 fail, 2 skipped** (baseline 1772 / 1770 / 0 / 2; +14 tests, all in `test/body-limits.test.js`). Run under load: 73.7 s.
- `git status --porcelain -- data public` empty after every run.

## Known stubs
None.

## Threat Flags
None beyond the plan's threat model (T-14-60..T-14-64). Mitigations: T-14-60 (2 MiB default, large parser after auth, <= 64 KB-sent and 0-call spy rows), T-14-61 (fixed 413 mapped where raised, console.error spy row), T-14-62 (one predicate over every canonical form, three variant rows), T-14-63 (urlencoded removed, no-layer assertion), T-14-64 (Save-all recomputed each run with the 4x assertion, org import row).

## Self-Check: PASSED
- Files present: test/body-limits.test.js, server.js, validators/settings.js, test/caching-safe07.test.js, test/csp-report.test.js.
- Commits reachable from HEAD: bdbd5b5, e3a01ae, 591eecf, 3bfd78b, bd5220d, 48944f6.
