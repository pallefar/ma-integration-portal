---
phase: 13-content-safety
plan: QUICK-runner-drift
subsystem: testing
tags: [uat-runner, playwright, localStorage, legacy-cleanup, x-admin-token, demo-open, gap-closure]
status: complete
requires: [13-14 evidence run (877 PASS / 8 FAIL), CR3-02 (2977845), CR3-03 (2977845, merged 4fa687e)]
key-files:
  modified:
    - scripts/uat/phase13-scenarios/caching.js
    - scripts/uat/phase13-scenarios/review-remediation.js
    - scripts/uat/phase13-xss.js
  created:
    - .planning/phases/13-content-safety/evidence/gap-closure-cr3-drift/
actuals:
  tasks: 4
  commits: 4          # MEASURED rev-list base..HEAD at write time; this SUMMARY's own commit is the 5th
plan_head_before: cea383dfb3a48048b20cbf83b6c1a3957cfea987
plan_head_after: 3670eacd8245b604fbfd424b4a586b8e1496abc5
---

# Phase 13 Quick: runner drift after CR3-02 / CR3-03 (13-QUICK-runner-drift)

Two test-harness drifts that the plan-13-14 enforce run exposed (8 FAIL) are fixed on the TEST side
only; targeted re-runs of exactly the 8 failing scenario/lane pairs are green (75 PASS + 168 PASS,
0 FAIL). No product file changed.

**This task did NOT re-run the full runner.** A FULL enforce + report-only runner re-run is still
required for the phase evidence.

## Root causes

### Class A - post-logout localStorage assertion (4 FAIL: caching@real, caching@dev, sessionEnd@real, sessionEnd@dev)

Assertion: after sign-out `Object.keys(localStorage).every(k => k === 'employeeLanguage')`.
Actual: `["employeeLanguage","ma.legacyCleanup.v1"]`. CR3-03 made `login.html` load
`public/js/client-storage.js`; its once-per-browser legacy clean-up (`LEGACY_FLAG =
'ma.legacyCleanup.v1'`, value `'1'`, `runLegacyCleanupOnce`) runs on the post-logout login page and
writes its marker. The marker carries no data. The PRD sanctions exactly this ("ONE guarded legacy
clean-up, runs once per browser, flag in `localStorage`", PRD ~line 78).

### Class B - violation-list read in demo-open (4 FAIL: demoWalk, egress, transformersImport, storedXss @demo-open)

`scenario threw: Error: csp-violations answered 403` from `endpointViolations`. In the demo-open lane
it sent BOTH the admin session cookie (`adminCookie()`) AND `X-Admin-Token`. CR3-02 deliberately made
the resolved session identity win over the `X-Admin-Token` header (that precedence was the
vulnerability), so the cookie decided and the admin-only route answered 403. The runner header already
documents the intended contract: in demo-open the list is read "with a generated X-Admin-Token" (no
session).

## Changes (3 files, 2 code commits)

### Commit 9bd13f5 - Fix A (`caching.js`, `review-remediation.js`)

Each file gets the same small predicate, the in-page snapshot additionally reads the marker value, and
the check uses it:

```js
const LEGACY_MARKER = 'ma.legacyCleanup.v1';
function languageOnlyStorage(keys, marker) {
  return keys.every((k) => k === 'employeeLanguage' || k === LEGACY_MARKER)
    && (keys.indexOf(LEGACY_MARKER) === -1 || marker === '1');
}
```

- `caching.js`: `after` gains `marker: localStorage.getItem('ma.legacyCleanup.v1')`; check reworded to
  "localStorage holds only the language key and the legacy-cleanup marker (value "1")", detail now
  `{ local, marker }`; header comment updated; `__languageOnlyStorage` exported (a `__` key - the runner
  skips it, it is not a scenario).
- `review-remediation.js`: `snapshot()` gains `marker`; the `sessionEnd` "ending the CURRENT session"
  check uses `languageOnlyStorage(s2.local, s2.marker) && s2.lang === 'de'` (language value kept
  assertion unchanged); same `__languageOnlyStorage` export. Other sessionEnd checks untouched (the
  "ANOTHER session keeps its keys" check is a superset test and already tolerant).
- Strictness preserved: any other key (`session`, `p13-local-note`, `active_demo_role`, a differently
  cased language key) fails; the marker with a value other than `'1'` (or absent value) fails; the
  `sessionStorage` / `caches` / service-worker / Clear-Site-Data checks are unchanged.

### Commit fb9ec7a - Fix B (`phase13-xss.js` `endpointViolations`)

```js
const useToken = !!env.ADMIN_TOKEN && lane === 'demo-open';
const cookie = useToken ? null : await adminCookie();
const token = useToken ? { 'X-Admin-Token': env.ADMIN_TOKEN } : undefined;
const r = await api(cookie, 'GET', '/api/admin/csp-violations', undefined, token);
```

Demo-open sends the token and no cookie (and no longer logs in just to read the list). real/dev are
byte-for-byte the same request as before. The `status !== 200 || !r.json` -> throw requirement is
unchanged.

### Other cookie + token call sites (task step 2 sweep)

`grep -n "X-Admin-Token|adminCookie|api(" scripts/uat/phase13-xss.js scripts/uat/phase13-scenarios/`:
the ONLY place any extra header is ever passed to `api()` is `endpointViolations` (the 5th argument of
`raw()`); no scenario passes an `X-Admin-Token`. `adminCookie()` consumers outside it
(`createAccount`, `fixture()`, `egress.js:140` POST `/api/settings`, `client-corpus.js:128` GET
`/api/i18n`, `review-remediation.js:245` `sessionEnd`) send a cookie and NO token, so there is no second
cookie+token site; none changed. (`demo-open` fixture still signs the published demo admin in for
those cookie-only calls, as before.)

## Proof (targeted, isolated child servers on ephemeral ports; evidence dir `.planning/phases/13-content-safety/evidence/gap-closure-cr3-drift/`)

| Run | Command (enforce, default) | Verdict |
|---|---|---|
| a | `node scripts/uat/phase13-xss.js --scenario caching --scenario sessionEnd --lane real --lane dev --out <dir>` | **75 PASS, 0 FAIL, EXIT=0** (caching@real 20, caching@dev 20, sessionEnd@real 15, sessionEnd@dev 15) |
| b | `node scripts/uat/phase13-xss.js --scenario demoWalk --scenario egress --scenario transformersImport --scenario storedXss --lane demo-open --out <dir>` | **168 PASS, 0 FAIL, EXIT=0** (demoWalk 53, egress 21, transformersImport 12, storedXss 79) |

- Logs: `targeted-a-caching-sessionEnd-real-dev.log`, `targeted-b-demo-open.log` (each ends `EXIT=0`).
  `*.log` is gitignored repo-wide; the three logs were force-added to match the 22 evidence logs already
  tracked in this directory. Walk/stored screenshots from run b sit alongside.
- Observed marker state in run a (real and dev): `{"local":["employeeLanguage","ma.legacyCleanup.v1"],"marker":"1"}`
  after logout and `{"local":["employeeLanguage","ma.legacyCleanup.v1"],"lang":"de","marker":"1"}` after
  ending the current session - exactly the sanctioned marker with value `"1"`.
- Both runs' `[data-integrity]` rows PASS: committed `data/demo.db`/`control.db` (+ -wal) sha256
  unchanged and `git status --porcelain -- data public/sent_emails` clean. `git status --porcelain -- data`
  is empty in this worktree.
- Negative control (`predicate-negative-control.log`, `EXIT=0`, 18 asserted cases across both modules):
  `["employeeLanguage","ma.legacyCleanup.v1","session"]` with marker `'1'` -> **false**;
  `["ma.legacyCleanup.v1"]` with marker `'0'` -> **false**; marker `null` -> false;
  `["employeeLanguage","p13-local-note"]` -> false; `["EmployeeLanguage"]` -> false;
  `["employeeLanguage"]`, `["employeeLanguage","ma.legacyCleanup.v1"]`@`'1'`, `["ma.legacyCleanup.v1"]`@`'1'`
  -> true. No existing unit test clearly fit, so no test file was touched.

No other failures were observed in either run; nothing was widened to make a check pass.

## Deviations from the brief

1. **Evidence logs force-added** (`git add -f`): `*.log` is gitignored (`.gitignore:16`) but the brief
   requires the EXIT-terminated logs to be committed, and 22 sibling logs in the same directory are
   already tracked. Limited to those three paths. `.planning/` itself is not ignored.
2. `__languageOnlyStorage` exports were added to both scenario modules solely so the negative control can
   call the real predicate (runner ignores `__` keys). Not a product surface.
3. The predicate is duplicated in the two scenario files rather than shared, because the allowed-file list
   excludes `_shared.js`.

## Known Stubs

None.

## Needs user confirmation

- **(W-3) Post-logout localStorage contract.** The runner's contract now allows the PRD-sanctioned
  `ma.legacyCleanup.v1` marker (value exactly `'1'`) in addition to the language key after sign-out /
  end-session. PRD line ~78 explicitly sanctions "ONE guarded legacy clean-up (runs once per browser,
  flag in `localStorage`)", while acceptance (line ~106) reads "except language keys". This task treats
  the marker as covered by the first statement (it carries no data and is written by the sanctioned
  clean-up on the login page the logout lands on). **Please confirm that reading**; if the intent is
  that localStorage must be language-only even on the login page, the fix belongs on the product side
  (e.g. do not write the flag post-logout / keep it in a non-localStorage location) and this test change
  should be reverted.
- **Full re-run still owed.** A FULL enforce + report-only `phase13-xss.js` runner re-run (all scenarios,
  all lanes) is still required for the phase evidence and was NOT done by this task; only the 8 failing
  scenario/lane pairs were re-proved. The plan-13-14 evidence counts (877 PASS / 8 FAIL) must be
  superseded by a full run on the final tree.

## Self-Check: PASSED
- `scripts/uat/phase13-scenarios/caching.js`, `scripts/uat/phase13-scenarios/review-remediation.js`,
  `scripts/uat/phase13-xss.js` modified in commits `9bd13f5` and `fb9ec7a`; evidence logs in `e9b3a97` /
  `3670eac`; STATE.md / ROADMAP.md untouched; no product file, threshold or `data/*.db` changed.
