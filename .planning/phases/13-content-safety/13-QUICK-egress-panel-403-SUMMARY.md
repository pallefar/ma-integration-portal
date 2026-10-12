---
phase: 13-content-safety
plan: QUICK-egress-panel-403
subsystem: client
tags: [admin-console, egress-switch, authz, refused-responses, tdd, gap-closure, G-3]
status: complete
requires: [13-08 (External services panel), 13-14 evidence run (689 PASS / 6 FAIL), 11-07 (maAccessReady / access map)]
key-files:
  modified:
    - public/js/admin.js
    - test/egress-client.test.js
  created:
    - .planning/phases/13-content-safety/evidence/gap-closure-g3-egress-panel/
actuals:
  tasks: 5
  commits: 3          # MEASURED rev-list base..HEAD at write time (RED, GREEN, evidence logs); this SUMMARY's own commit is the 4th
plan_head_before: 460a2fa9b650a0b19a6e15d9610a83d8e5399768
plan_head_after: e8802fa99588eda0595353d8a82a01c0b0ab1100
---

# Phase 13 Quick: stop the unconditional /api/admin/egress request (13-QUICK-egress-panel-403)

Gap G-3 from plan 13-14 is closed. `loadEgressPanel()` in `public/js/admin.js` now asks for
`GET /api/admin/egress` only after the server-verified identity says `role === 'admin'`. A non-admin,
the anonymous demo-open visitor, and a missing/failed identity probe all send **no** request, so
`/admin.html` raises zero refused (403) responses for them. The admin lane renders the External
services panel exactly as before. One client file and one test file changed; no server code.

## Root cause

Plan 13-08 added `loadEgressPanel()` and called it at page init (`// --- Initial runs ---`, the first
line of the loader block) with an unconditional `fetch('/api/admin/egress')`, rendering only when the
answer was ok. The route is admin-only on the server (`/api/admin` is admin-only for every method), so
every non-admin who opened `/admin.html` (hrbp, pmo, employee, the dev-lane `karen`) produced a 403
response. That is a refused response on page load, which the Phase 11 contract forbids and which the
Phase 10/11 runner asserts (`no 401/403 raised by the page load`). The panel code itself discarded the
403 correctly; the defect was only that the request was made at all. Plan 13-14's run showed it as
6 FAIL (`authzRoleMatrix@real` hrbp @1440 and @390, employee, pmo, hrbp; `demoShowcaseUnchanged@dev`
karen @1440), all the same request.

## RED (commit e8e47f6)

Four rows added to the existing `test/egress-client.test.js`, running the REAL `loadEgressPanel`
source in `node:vm` (extracted with the file's existing `extractBlock`; `renderEgressPanel` is stubbed
in the sandbox to record the snapshot; `window.maAccessReady` / `window.__portalUser` are the
identity inputs). No extraction of code from admin.js was needed - the function was already reachable
through the existing harness.

Command: `node --test --test-reporter=tap test/egress-client.test.js` (exit non-zero, 18 pass / 3 fail):

```
ok 1 - External services panel: createElement/textContent only, ...
ok 2 - panel renders effective state from a snapshot and posts only changed keys, ...
not ok 3 - G-3: a non-admin identity never requests /api/admin/egress (zero refused responses on page load)
  error: role "employee": no GET /api/admin/egress   -- 1 !== 0   (expected 0, actual 1)
ok 4 - G-3: an admin identity issues exactly one GET /api/admin/egress and still renders the panel
not ok 5 - G-3: a missing or failed identity fails closed - no request (demo-open anonymous, failed /api/auth/me probe)
  error: no __portalUser (auth off / demo-open anonymous / probe failed): no GET /api/admin/egress   -- 1 !== 0
not ok 6 - G-3: the request waits for identity resolution - it is not raced, and fires only after role admin is known
  error: nothing sent while identity is unresolved   -- 1 !== 0
ok 7 ... ok 21 (unchanged rows)
1..21   # tests 21, pass 18, fail 3
```

Semantic assessment: the three failing rows are exactly the target rows and fail on the planned
assertions (`strictEqual(egressCalls.length, 0)` saw 1) - the request really is sent for a non-admin,
for an absent identity and before identity resolves. Row 4 (admin: exactly one request, panel
rendered) passes on the old code by design: it is the "must still work" control, and it stayed green
through GREEN. No syntax/load/fixture fault, zero-test discovery or unexpected green. (The
`ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING` line in that output belongs to the pre-existing
"runRealTransformersDownload: on" row, which still passes; it is unrelated noise.)

## GREEN (commit 0d40675)

Exact diff of `public/js/admin.js` (base 460a2fa..HEAD; the call site `loadEgressPanel();` is
untouched, the gate is inside the function):

```diff
@@ -3125,8 +3125,18 @@ document.addEventListener('DOMContentLoaded', () => {
   function loadEgressPanel() {
     const settingsCard = settingsForm && settingsForm.closest ? settingsForm.closest('.card') : null;
     if (!settingsCard || !settingsCard.parentNode) return;
-    fetch('/api/admin/egress')
-      .then((res) => (res.ok ? res.json() : null))
+    // G-3 (plan 13-14): ask only once the server-verified identity (transitions.js's
+    // /api/auth/me handshake) is known to be an admin session. A non-admin, an
+    // anonymous demo-open visitor and a failed/absent probe all mean "do not fetch" -
+    // the route is admin-only, so the request could only be a refused (403) response.
+    if (!window.maAccessReady || typeof window.maAccessReady.then !== 'function') return;
+    window.maAccessReady
+      .then(() => {
+        const user = window.__portalUser;
+        if (!user || user.role !== 'admin') return null;
+        return fetch('/api/admin/egress');
+      })
+      .then((res) => (res && res.ok ? res.json() : null))
       .then((snapshot) => {
```

Design notes:

- **Gate source.** `window.maAccessReady` (transitions.js) settles after the single `/api/auth/me`
  probe has been processed and `window.__portalUser` is final; it has its own `.catch`, so it never
  rejects. No second `/api/auth/me` request is made and there is no polling/timer race.
- **Fail closed.** `__portalUser` is only ever set for a real authenticated session
  (`me.authEnabled && me.user`). Under demo-open (`authEnabled:false`), on a failed probe, or with no
  helper on the page, the gate returns without fetching. A first version of the gate used
  `Promise.resolve(window.maAccessReady)` and fetched when the helper was absent but a user object
  existed; the "no maAccessReady helper" row of the test caught that, so the helper is now required.
- **Why `role === 'admin'` on `__portalUser`.** It is the same predicate the audit tab already uses
  (`pollPortalUserForAudit`) and the server route is admin-only, so no client-side role table is
  introduced; the capability map (`maCan`) is not used because the route is not keyed on a map entry
  that this change could verify.
- **Behavior for the admin** is unchanged: same request, same render. The only difference is timing -
  the request now goes out after the page's single `/api/auth/me` probe settles instead of
  immediately at init.

## Verification

| Check | Result |
|-------|--------|
| `node --test test/egress-client.test.js test/egress-settings.test.js test/client-authz-hiding.test.js test/client-render-paths.test.js` | 119 tests, 119 pass, 0 fail (before: 3 of the new rows failed) |
| Other test files that read admin.js (`client-xss-sinks`, `admin-users-ui`, `slide-sandbox-client`, `csp-report`, `settings-public-subset`, `launcher-mode`) | 60 tests, 60 pass, 0 fail |
| `grep 'loadEgressPanel|egress-panel'` in test/ | only `test/egress-client.test.js` references the loader |
| FULL `node --test` (once) | 1776 tests, 1771 pass, 3 fail, 2 skipped (see below) |
| `phase10-walk.js --scenario authzRoleMatrix --lane real` | 230 PASS, 0 FAIL (EXIT=0) |
| `phase10-walk.js --scenario demoShowcaseUnchanged --lane dev` | 135 PASS, 0 FAIL (EXIT=0) |
| `phase13-xss.js --scenario egress --lane real` | 40 PASS, 0 FAIL (EXIT=0): panel saves youtube+huggingface ON then OFF, 278 requests, 0 third-party attempts, 0 CSP violations |
| `git status --porcelain -- data` | empty; runner data-integrity rows PASS (committed demo.db / control.db sha256 unchanged) |

The six previously failing rows now read, in `authzRoleMatrix-real.log`:
`hrbp /admin.html @1440` and `@390: no 401/403 raised by the page load :: []`, and
`employee|pmo|hrbp opens /admin.html: 0 refused (401/403) responses :: []`; in
`demoShowcaseUnchanged-dev.log` the `dev karen /admin.html @1440` row passes with the rest of the
135. The admin rows (`admin /admin.html @1440|@390`) still pass.

### Full-suite note

Baseline for this base was 1772 tests / 1770 pass / 0 fail / 2 skipped; this change adds 4 tests
(1776). The full run on this heavily loaded host (7 other executors) failed three multi-process rows
that are not related to this change; each file was re-run alone immediately afterwards and passed
(27 tests, 27 pass, 0 fail):

- `test/audit-lifecycle-routes.test.js` - `routes (d): purge refusal matrix in order, then a permitted purge records the event first and removes the partition`
- `test/audit-lifecycle.test.js` - `lifecycle (h, W-3): the recorded sha256 equals the file recomputed after EVERY connection (this process and a second one) has closed`
- `test/control-plane-serialization.test.js` - `control-plane-serialization (a): two processes concurrently adding a DIFFERENT member to the same deal - both survive`

None touches admin.js or the egress route. They are recorded as load-related intermittents (same
class as the known soak-harness row); the known `<100 ms` sanitizer rows did not trip this time. No
test was edited to make them pass.

## Evidence

Logs only, force-added (`*.log` is gitignored), in
`.planning/phases/13-content-safety/evidence/gap-closure-g3-egress-panel/`:
`authzRoleMatrix-real.log`, `demoShowcaseUnchanged-dev.log`, `phase13-egress-real.log` (each
terminated by `EXIT=0`). Screenshots went to a scratch directory outside the repo (the evidence cap is
already exceeded).

## Deviations from Plan

None - plan executed as written. One in-flight correction inside GREEN (the absent-helper case,
described under Design notes) was driven by the RED test itself, not a deviation.

## Residual (listed, not fixed)

Other `/api/admin/*` request sites in the admin console client, checked for unconditional page-load
requests:

- `public/js/admin.js` `loadAuditLog()` -> `GET /api/admin/audit`: already gated behind
  `pollPortalUserForAudit` (role === 'admin'); not a page-load refusal.
- `public/js/admin-users.js` -> `GET /api/admin/users`: only on the first click of the Users tab,
  after a mode probe; not at page load.
- `public/js/admin.js` `/api/admin/migrate-db`, `/api/admin/deals/:id[/archive]`,
  `/api/admin/users` POST/PATCH: user-initiated only.

No other unconditional `/api/admin/*` request on page load was found; the runner rows above show
0 refused responses for every role on `/admin.html`.

## Known Stubs

None.

## Threat Flags

None - the change removes a request and adds no new endpoint, auth path or file access.

## TDD Gate Compliance

RED `test(13-QUICK-egress-panel-403)` e8e47f6 precedes GREEN `fix(13-QUICK-egress-panel-403)` 0d40675.
The GREEN commit type is `fix` (a defect fix) rather than `feat`. No REFACTOR commit.

## Self-Check: PASSED

- FOUND: public/js/admin.js (gate present), test/egress-client.test.js (4 G-3 rows)
- FOUND: three evidence logs under evidence/gap-closure-g3-egress-panel/
- FOUND commits: e8e47f6 (RED), 0d40675 (GREEN), e8802fa (evidence)
