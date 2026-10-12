---
phase: 14-deal-files-limits-legacy-hazards
plan: QUICK-stale-runner-assertions
subsystem: testing
tags: [uat-runner, playwright, phase13-xss, phase10-walk, deal-files, access-map]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "D-14-04 deal-store upload URLs (/api/files/slides|media/...), 14-08 access.customLane"
provides:
  - "Phase 13 review-remediation.js real-lane upload assertions that follow the deal-store URL shape (closes G-3)"
  - "Phase 10 authz-phase11.js read-key predicate that excludes customLane and pins it as a boolean (closes G-5)"
affects: [14-VALIDATION gap table (G-3, G-5), Phase 13 runner, Phase 10 runner]

actuals:
  tokens: 1800        # chars/4 over the realized scripts/ diff (~7,200 chars)
  tasks: 3            # G-3 amendment, G-5 amendment, evidence logs
  commits: 3          # MEASURED: git rev-list --count 04287084..HEAD at SUMMARY write; this SUMMARY's own docs commit follows it
plan_head_before: 04287084e04a6cd3ad1dc247fa1aab3b8b6b8147
plan_head_after: 39b64690731c9c9dc54e48c27da3308993e3bf9d

tech-stack:
  added: []
  patterns:
    - "lane-correct URL-shape assertion: real lane = deal lane (/api/files/...), dev lanes keep /uploads/... with the same name-charset strictness"
    - "non-read access keys are a named constant + a separate presence/type pin, never a silent filter"

key-files:
  created:
    - ".planning/phases/14-deal-files-limits-legacy-hazards/evidence/quick-stale-runner-assertions/p13-targeted-real-dev.log"
    - ".planning/phases/14-deal-files-limits-legacy-hazards/evidence/quick-stale-runner-assertions/p10-demoShowcaseUnchanged-dev.log"
    - ".planning/phases/14-deal-files-limits-legacy-hazards/evidence/quick-stale-runner-assertions/negative-controls.log"
  modified:
    - "scripts/uat/phase13-scenarios/review-remediation.js"
    - "scripts/uat/phase10-scenarios/authz-phase11.js"

key-decisions:
  - "Fix the assertions only: the product behaviour (deal-store URLs, customLane false for karen/pmo) is the designed one"
  - "customLane is excluded by NAME (one constant), not by a type filter, so every other key stays strictly true"
  - "The real-lane media DELETE check was vacuous against the new shape (the file never lived under public/uploads), so a deal-store existence + 404 check was added beside it, not instead of it"

requirements-completed: []

duration: 25min
completed: 2026-10-12
status: complete
---

# Phase 14 Quick Task: Stale runner assertions (G-3, G-5) Summary

**Two browser-runner assertions that predated deliberate Phase 14 changes now encode the lane-correct contract: real-lane uploads must answer `/api/files/slides|media/...` deal-store URLs, and `customLane` is a pinned boolean capability that is no longer miscounted as a "read key"; targeted runs are 92 PASS / 0 FAIL and 138 PASS / 0 FAIL.**

## What each stale assertion encoded

| Gap | Where | What it asserted | Why it was stale |
|-----|-------|------------------|------------------|
| G-3 | `scripts/uat/phase13-scenarios/review-remediation.js`, `slideSpellings@real` | the probe slide uploads with 200 and a `/uploads/slides/<name>.html` URL | every real-lane session is bound to the fixture deal; D-14-04 stores its slide in the deal file store and answers `/api/files/slides/slidefile_<id>.html` |
| G-3 | same file, `mediaUpload@real` | a PNG upload answers 200 and `/uploads/<name>.png` | same: a deal-bound upload answers `/api/files/media/media_<id>.png` |
| G-5 | `scripts/uat/phase10-scenarios/authz-phase11.js`, `demoShowcaseUnchanged@dev` karen and pmo | "every read key true": every `/api/auth/me` `access` key except `configWrite` / `helpdesk` / `timeTravel` must be `true` | 14-08 (D-14-08 c / PD-22) added the server-computed `customLane` key, false for karen and pmo by design (true only for admin) |

In every case the behavioural neighbours already passed on the final tree (the slide serves with the exact sandbox CSP, 15 spellings 404, the PNG is served `image/png`, DELETE removes it). Only the URL-shape / key-set expectation was stale.

## Exact diffs

`git diff 04287084..HEAD -- scripts/` (two files, 58 insertions, 4 deletions):

**G-3, `review-remediation.js` `slideSpellings`** (commit `a08a846`): the one `ctx.check` is replaced by a lane switch. Real lane:
`/^\/api\/files\/slides\/slidefile_[a-z0-9]{1,64}\.html$/` (the exact `nameRe` of `db/dealFiles.js`, narrowed to `.html`, the same regex 14-04 put in `slide-sandbox.js`). Other lanes: the original `/^\/uploads\/slides\/[A-Za-z0-9._-]+\.html$/`, untouched. Check label is lane-specific; the failure detail now also carries the returned `url`.

**G-3, `mediaUpload`**: real lane `/^\/api\/files\/media\/media_[a-z0-9]{1,64}\.png$/`; other lanes the original `/^\/uploads\/[A-Za-z0-9_][A-Za-z0-9._-]*\.png$/`. `isReal` is a new const next to it.

**G-5, `authz-phase11.js`**: new module constants

```js
const NON_READ_ACCESS_KEYS = ['configWrite', 'helpdesk', 'timeTravel'];
const CUSTOM_LANE_ACCESS_KEY = 'customLane'; // 14-08 / D-14-08
const everyReadKeyTrue = (acc) => Object.keys(acc || {})
  .filter((k) => NON_READ_ACCESS_KEYS.indexOf(k) === -1 && k !== CUSTOM_LANE_ACCESS_KEY)
  .every((k) => acc[k] === true);
```

with a block comment citing 14-08 / D-14-08 c / PD-22, the formula that computes `customLane`, and why it is false for karen/pmo. The predicate line in `demoShowcaseUnchanged` now calls `everyReadKeyTrue(acc)`, and a NEW check follows it for every actor (admin, karen, pmo): `access.customLane` is present (`hasOwnProperty`) and `typeof === 'boolean'`. The helper is exported as `__everyReadKeyTrue` (metadata key, skipped by the runner, same pattern as `__languageOnlyStorage`) so the negative control can drive it.

## Later steps that also needed amending (listed per the task)

Read every follow-up step of both scenarios that uses the returned URL:

- `slideSpellings`: `rawGet(ctx.base, url, author)`, `path.basename(url)`, the `serve()` CSP/nosniff checks, the 15 spelling probes and the default-dir guards all work on the URL as returned. **No amendment needed.** Note for the reader: in the real lane the 15 spelling probes still target the legacy `/uploads/slides/<name>` mount, which never held a deal slide, so they now assert "the legacy mount cannot be coaxed into serving a deal slide" (still a valid no-leak claim, and `serve('before')` / `serve('after the spellings')` prove the file existed and was intact the whole time). Left as is, as instructed.
- `mediaUpload`: fetching `media.url` with the author cookie and the `public/uploads` listing before/after guards work unchanged. The DELETE step `!fs.existsSync(public/uploads/<basename>)` bakes in the legacy store location and was **vacuous** for the deal lane (it passed in the failing run only because the file was never there). It is kept verbatim; one real-lane check was ADDED after it (`real lane: DELETE removed the deal-store file and its /api/files/media url now answers 404`: the file under `<dataDir>/deals/<dealId>.files/media/` is gone and a GET of the url answers 404). This strengthens the scenario; nothing was weakened. Measured: `{"status":404,"stillOnDisk":false}`.

## Verification (targeted runs only, EXIT-terminated logs under `evidence/quick-stale-runner-assertions/`)

| Run | Command (shape) | Result | Log |
|-----|-----------------|--------|-----|
| a) Phase 13 runner | `node scripts/uat/phase13-xss.js --scenario slideSpellings --scenario mediaUpload --lane real --lane dev --lane dev-defaultdir --out <scratch>` (enforce) | **92 PASS / 0 FAIL, EXIT=0** | `p13-targeted-real-dev.log` |
| b) Phase 10 runner | `node scripts/uat/phase10-walk.js --scenario demoShowcaseUnchanged --lane dev --out <scratch>` | **138 PASS / 0 FAIL, EXIT=0** | `p10-demoShowcaseUnchanged-dev.log` |

Key lines (all PASS):

- `slideSpellings@real`: `the probe slide uploads (200, /api/files/slides/slidefile_<id>.html deal-store URL) :: url=/api/files/slides/slidefile_mv54r2169356c38c.html`
- `mediaUpload@real`: `POST /api/media with a PNG answers 200 and a /api/files/media/media_<id>.png deal-store URL :: url=/api/files/media/media_mv54r22g28bc1b0b.png`
- `slideSpellings@dev` / `@dev-defaultdir` and `mediaUpload@dev` still PASS their original `/uploads/...` shape (the non-real branches are unchanged), and the `data-integrity` guards (committed `demo.db` / `control.db` sha256, `git status -- data public/sent_emails`) PASS in both runs.
- `demoShowcaseUnchanged@dev`: admin, karen and pmo each PASS both "every read key true" and the new "`customLane` is served as a boolean" check (karen/pmo `configWrite false`, `timeTravel true`).

The `demoShowcaseUnchanged@dev` egress-panel check that belongs to the concurrent product fix did not fail in this run (0 FAIL), so nothing is recorded as owned by that fix.

Why only lane `dev` for run b: the amended predicate sits inside `if (ctx.lane === 'dev')`; `demo-open` never reaches it. Why `dev` and `dev-defaultdir` in run a: the lane switch shares the check, so the non-real branch was run to prove it still passes.

## Negative controls (`negative-controls.log`, `node -e`)

- The old predicate on a karen-shaped map with `customLane:false` returns `false` (reproduces G-5); the new one returns `true`.
- Strictness kept: a fabricated extra key `fabricatedReadKey:false` still returns `false`; a real read key flipped to `false` returns `false`; an extra key with a non-boolean value returns `false`; an admin-shaped map (`customLane:true`) returns `true`.
- The pin: `customLane` present boolean = true; key removed = false; the string `"false"` = false.
- URL shapes: legacy `/uploads/...` is rejected by both real-lane regexes; wrong extension, upper-case id, traversal in the name, wrong kind directory and an underscore in the id are all rejected.

## Deviations from Plan

None - plan executed exactly as written. (One scoped addition is documented above: the real-lane DELETE deal-store check, which is a strengthening of a vacuous step, not a weakening.)

## Boundaries kept

Only `scripts/uat/phase13-scenarios/review-remediation.js`, `scripts/uat/phase10-scenarios/authz-phase11.js`, the new evidence subdirectory (logs only, added with `git add -f`) and this SUMMARY changed. No product code, no `test/`, no thresholds, no `data/*.db`: `git status --porcelain -- data public` empty after both runs. STATE.md and ROADMAP.md were not touched, as instructed. Screenshots went to `mktemp -d` scratch directories outside the repo. Host paths in the committed logs are scrubbed to `<SCRATCH_OUT>`.

## Known Stubs

None.

## Threat Flags

None - no product code or trust boundary changed.

## Self-Check: PASSED

- `scripts/uat/phase13-scenarios/review-remediation.js` and `scripts/uat/phase10-scenarios/authz-phase11.js`: FOUND, `node --check` OK
- evidence logs (3): FOUND, each ends with `EXIT=0`
- commits `a08a846`, `092e204`, `39b6469`: FOUND in HEAD's history
