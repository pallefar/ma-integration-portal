---
phase: 13-content-safety
plan: QUICK-egress-panel-demo-open
subsystem: client
tags: [admin-console, egress-switch, demo-open, authz, regression, tdd, gap-closure, G-3-followup]
status: complete
requires: [13-QUICK-egress-panel-403 (0d40675, the G-3 gate this corrects), 13-08 (External services panel), 11-07 (maAccessReady / access map)]
key-files:
  modified:
    - public/js/admin.js
    - public/js/transitions.js
    - test/egress-client.test.js
  created:
    - .planning/phases/13-content-safety/evidence/gap-closure-egress-demo-open/
actuals:
  tokens: 3042       # chars/4 over the realized code diff (public/js + test): 12169 chars; evidence logs not counted
  tasks: 5
  commits: 3         # MEASURED rev-list base..HEAD at write time (RED, GREEN, evidence logs); this SUMMARY's own commit is the 4th
plan_head_before: 04287084e04a6cd3ad1dc247fa1aab3b8b6b8147
plan_head_after: 018215c16522be2433244f921d25032662854782
---

# Phase 13 Quick: show the External services panel in demo-open again (13-QUICK-egress-panel-demo-open)

The G-3 fix (13-QUICK-egress-panel-403, commit 0d40675) over-corrected. It stopped the 403 for signed-in
non-admins, but it also removed the "External services" card from the zero-install demo bundle, where
auth is off and nothing is ever refused. `loadEgressPanel()` now requests `GET /api/admin/egress` when
the single `/api/auth/me` handshake reported `authEnabled === false` (open demo) **or** the verified
identity is an admin session. A signed-in non-admin, and a failed/absent handshake with auth enabled,
still send no request, so the original G-3 defect stays fixed. Two client files and one test file
changed; no server code.

## Root cause

The G-3 fix gated the request on `window.__portalUser.role === 'admin'` after `window.maAccessReady`.
It treated "anonymous demo-open visitor" as "do not fetch" on the premise that the route is admin-only
and so could only answer 403. **That premise was wrong for demo-open, and the brief that drove the G-3
fix carried the same wrong fact** (that `GET /api/admin/egress` is refused for the anonymous open-demo
visitor). Verified against a running demo bundle (`DEMO_OPEN=1`, no `ADMIN_TOKEN`):

```
GET /api/auth/me            -> 200 {"authEnabled":false,"user":null}
GET /api/admin/egress       -> 200 {"mode":"dev","defaults":{...},"stored":{},"effective":{...}}   (anonymous; NOT 403)
```

Why: `server.js` `app.get('/api/admin/egress', ...)` has no inline admin check (only the POST re-checks
`isAdminRequest`), and in open mode the consolidated `/api` gate does not apply the session/role gate
(`isOpenMode(req)` short-circuit, `req.portalUser = null`). So in demo-open the GET succeeds for every
visitor and the card is a maintained part of the showcase. Because the handshake leaves
`__portalUser` unset when `authEnabled` is false, `admin.js` could not tell "open demo" (safe to fetch)
from "probe failed / pending with auth on" (must not fetch) - the information was dropped by the
handshake, which is why a small flag had to be exposed (see GREEN).

Symptoms in the Phase 13 evidence: `demoWalk@demo-open` step `admin tab "system" opens` timed out
waiting for `#egress-panel #egress-youtube` (`scripts/uat/phase13-scenarios/csp-walks.js:144`), and the
demo showcase lost a visible card.

## RED (commit 565a87a)

Extended the existing `test/egress-client.test.js` (vm-based; real `loadEgressPanel` source and the real
handshake IIFE from `transitions.js`). New rows:

- `demo-open: an anonymous visitor (authEnabled false, user null) issues exactly ONE request and renders the panel`
- `demo-open: the request still waits for the handshake to settle (flag read after maAccessReady, not raced)`
- `handshake exposes window.__portalAuthEnabled: false in demo-open, true with auth on, null (unknown) on a failed probe`
  (also asserts exactly one `/api/auth/me` probe - no second request)
- `end to end on the real sources: demo-open handshake -> one request; non-admin handshake -> none`
- added fail-closed variants to the existing "missing or failed identity" row (flag `null`, flag `true`
  with no user, flag `true` with a non-admin, flag as the string `"false"`, flag `false` with no
  `maAccessReady` helper).

Kept unchanged: non-admin none (employee, hrbp, pmo, weird, undefined, null, ''), admin exactly one,
"waits for identity resolution". The only edit to an old row is its label/test title: the old
`'no __portalUser (auth off / demo-open anonymous / probe failed)'` described demo-open as a
no-request case, which is now false; with no flag set the row still asserts zero requests and is
relabelled `no __portalUser and the auth flag unknown (probe failed / never ran)`. No assertion was
weakened or removed.

Command: `node --test --test-reporter=tap test/egress-client.test.js` (exit 1; 25 tests, 21 pass, 4 fail):

```
not ok 7 - demo-open: an anonymous visitor (authEnabled false, user null) issues exactly ONE request and renders the panel
  error: exactly one GET /api/admin/egress (the demo bundle shows the card)   -- 0 !== 1 (expected 1, actual 0)
not ok 8 - demo-open: the request still waits for the handshake to settle (flag read after maAccessReady, not raced)
  error: one request once the handshake reported auth off                     -- 0 !== 1
not ok 9 - handshake exposes window.__portalAuthEnabled: false in demo-open, true with auth on, null (unknown) on a failed probe
  error: demo-open reports auth OFF                                           -- actual undefined, expected false
not ok 10 - end to end on the real sources: demo-open handshake -> one request; non-admin handshake -> none
  error: demo-open visitor: the panel is requested                            -- 0 !== 1
ok 3 .. ok 6  (G-3 non-admin / admin / fail-closed / waits-for-identity rows, unchanged and green)
```

Semantic assessment: the four failing rows are the target rows and fail on the planned assertions
(`egressCalls(s).length === 1` saw 0 for demo-open; `__portalAuthEnabled === false` saw `undefined`).
The old G-3 rows stay green, as they must. No syntax/load/fixture fault, zero-test discovery or
unexpected green. (The `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING` line from the pre-existing
`runRealTransformersDownload: on` row is unrelated noise.)

## GREEN (commit f0ef566)

Exact diff (`public/js/admin.js`, `public/js/transitions.js`):

```diff
--- a/public/js/admin.js
+++ b/public/js/admin.js
@@ -3164,15 +3164,21 @@ document.addEventListener('DOMContentLoaded', () => {
   function loadEgressPanel() {
     const settingsCard = settingsForm && settingsForm.closest ? settingsForm.closest('.card') : null;
     if (!settingsCard || !settingsCard.parentNode) return;
-    // G-3 (plan 13-14): ask only once the server-verified identity (transitions.js's
-    // /api/auth/me handshake) is known to be an admin session. A non-admin, an
-    // anonymous demo-open visitor and a failed/absent probe all mean "do not fetch" -
-    // the route is admin-only, so the request could only be a refused (403) response.
+    // G-3 (plan 13-14) + demo-open correction: ask only once the single
+    // /api/auth/me handshake (transitions.js) has settled, and only when the
+    // request cannot be a refused (403) response:
+    //   - auth is OFF (window.__portalAuthEnabled === false, the zero-install
+    //     demo-open bundle): nothing is refused, the card is part of the showcase;
+    //   - or the server-verified identity is an admin session.
+    // A signed-in non-admin, and a failed/absent probe with auth enabled
+    // (__portalAuthEnabled null/true with no admin), mean "do not fetch".
     if (!window.maAccessReady || typeof window.maAccessReady.then !== 'function') return;
     window.maAccessReady
       .then(() => {
         const user = window.__portalUser;
-        if (!user || user.role !== 'admin') return null;
+        const authOff = window.__portalAuthEnabled === false;
+        const isAdmin = !!user && user.role === 'admin';
+        if (!authOff && !isAdmin) return null;
         return fetch('/api/admin/egress');
       })
       .then((res) => (res && res.ok ? res.json() : null))
--- a/public/js/transitions.js
+++ b/public/js/transitions.js
@@ -1374,7 +1374,15 @@
   };
   // WR-C07: the deal this session is bound to (null on the demo store / demo-open).
   window.__portalDealId = null;
+  // What the single probe reported about auth itself: false = auth is OFF
+  // (zero-install demo-open: nothing can be refused), true = auth is ON, null =
+  // unknown (probe pending / failed). A page that must tell "open demo" from
+  // "signed-in non-admin" or "probe failed" reads this once maAccessReady settles
+  // (e.g. admin.js loadEgressPanel). It is set only from a boolean answer, so a
+  // failed or malformed probe never reads as "auth off".
+  window.__portalAuthEnabled = null;
   window.maAccessReady = fetch('/api/auth/me').then(r => r.json()).then(me => {
+    if (me && typeof me.authEnabled === 'boolean') window.__portalAuthEnabled = me.authEnabled;
     if (!me || !me.authEnabled) { forgetVerifiedRole(); return; }
     if (!me.user) { forgetVerifiedRole(); window.location.href = '/login.html'; return; }
     window.__portalUser = me.user;
```

Why `transitions.js` had to change (the brief allowed it only if no flag existed): the handshake only
exposed `__portalUser`, `__portalAccess`, `__portalDealId`; for `authEnabled:false` it hit
`forgetVerifiedRole(); return;` and published nothing, so no existing global distinguished "auth off"
from "probe failed". The new flag is the minimum: one `window` property, set from the SAME response
(no second `/api/auth/me`), only from a real boolean, so a failed/malformed probe stays `null` and is
never read as "auth off". The call site `loadEgressPanel();` is unchanged.

Fail-closed behavior kept: no `maAccessReady` helper -> no request (even with the flag); flag
`null`/`true` with no admin -> no request; non-admin user -> no request.

Cache-busting: no hand-maintained `?v=` stamp needs bumping. `lib/assetStamp.js` rewrites the stamp
at serve time from the sha256 of the served bytes (and `transitions.js` is hashed transitively), so a
browser holding the old `admin.js` / `transitions.js` fetches the new ones. Mixed old/new copies
degrade safely: new `admin.js` + old `transitions.js` (flag absent) -> no request (G-3 behavior); old
`admin.js` + new `transitions.js` -> old behavior.

## Verification

| Check | Result |
|-------|--------|
| `node --test test/egress-client.test.js test/egress-settings.test.js test/client-authz-hiding.test.js test/client-render-paths.test.js test/admin-token-bridge.test.js` | 131 tests, 131 pass, 0 fail |
| Other files that grep `loadEgressPanel\|egress-panel\|authEnabled` (`client-account-surfaces`, `legacy-hazards-client`) + `client-xss-sinks` | 48 tests, 48 pass, 0 fail |
| FULL `node --test` (once) | 1885 tests, 1880 pass, 0 fail, 5 skipped (EXIT=0). Baseline 1881 / 1876 / 0 / 5 + 4 new rows. No known flake tripped. |
| `git status --porcelain -- data` | empty; runner data-integrity rows PASS in every run |

### Chromium (targeted, ephemeral ports, scratch screenshots outside the repo)

Logs (force-added, host paths scrubbed) in
`.planning/phases/13-content-safety/evidence/gap-closure-egress-demo-open/`, each terminated by `EXIT=`:

| Run | Result |
|-----|--------|
| `phase13-xss.js --scenario demoWalk --scenario egress --scenario transformersImport --scenario storedXss --lane demo-open --lane dev --lane real` (`phase13-xss-demoWalk-egress-transformers-storedXss.log`) | **444 PASS, 0 FAIL, EXIT=0**. `demoWalk@demo-open: demo-open: admin tab "system" opens` PASS (was the timeout); `demoWalk@dev: admin tab "system" opens` PASS; `egress@real` 278 requests / 0 third-party / 0 violations; `egress@demo-open` 248 requests, showcase unchanged; `transformersImport@demo-open` and `storedXss@*` 0 violations. |
| `phase10-walk.js --scenario authzRoleMatrix --lane real` (`authzRoleMatrix-real.log`) | **230 PASS, 0 FAIL, EXIT=0**. hrbp `/admin.html` @1440 and @390 `no 401/403 raised by the page load :: []`; employee/pmo/hrbp opening `/admin.html`: 0 refused responses. The original G-3 defect stays fixed. |
| `phase10-walk.js --scenario demoShowcaseUnchanged --lane dev` (`demoShowcaseUnchanged-dev.log`) | **133 PASS, 2 FAIL, EXIT=1** - see below. `dev karen /admin.html @1440` stays on the page, `no 401/403 raised by the page load :: []`, no 5xx, no page error, not blank: PASS (the G-3 guard rows). |

### The 2 FAIL rows in demoShowcaseUnchanged@dev (recorded verbatim, not fixed, not widened)

```
[demoShowcaseUnchanged@dev] FAIL - karen: /api/auth/me access map on the demo store: configWrite false, timeTravel true, every read key true (the showcase reads stay open) :: {"status":200,"configWrite":false,"timeTravel":true}
[demoShowcaseUnchanged@dev] FAIL - pmo: /api/auth/me access map on the demo store: configWrite false, timeTravel true, every read key true (the showcase reads stay open) :: {"status":200,"configWrite":false,"timeTravel":true}
```

Not caused by this change. The assertion (`scripts/uat/phase10-scenarios/authz-phase11.js:896-899`)
requires every access-map key other than `configWrite`/`helpdesk`/`timeTravel` to be `true`. Phase 14
(commit 392d778, `feat(14-08)`) added the `customLane` key to `GET /api/auth/me`
(`!IS_REAL_MODE && !sess.dealId && roleAllowedForWrite(role, '/api/settings/new-ma', 'POST')`), which is
`false` for the non-admin staff roles karen (hrbp) and pmo - exactly the two failing actors; admin
passes. The row's own detail shows the three keys it prints are as expected. The scenario filter
predates 14-08, and the G-3 run (base 460a2fa, before Phase 14) read 135 PASS / 0 FAIL. This change
touches no server or access-map code (`git diff 0428708..HEAD --stat`: `public/js/admin.js`,
`public/js/transitions.js`, `test/egress-client.test.js` only). This is the harness-assertion drift the
concurrent "harness-only assertion amendments" executor is expected to address; the scenario file was
deliberately not edited here.

## Deviations from Plan

None - plan executed as written. `transitions.js` was changed because no handshake-exposed flag
existed (the allowed conditional, justified above). The fail-closed row relabel is described under RED.

## Release note

The already-built release **rc.2 (built from commit 266dca9) ships the over-correction**: its demo
bundle has no External services card in the admin console (System tab). It must be rebuilt from a tree
containing commit f0ef566 to restore the card; no data or server change is needed.

## Residual (listed, not fixed)

- The flag is currently consumed only by `loadEgressPanel()`. Other `window.__portalUser`-gated
  surfaces (audit tab, Users tab button) behave as before and were not touched.
- In a dev/demo-open run with `ADMIN_TOKEN` set (the Phase 13 runner's demo-open lane), the anonymous
  GET still answers 200 (the GET has no inline admin check) and the card renders read-only; the POST
  is refused 403 for the anonymous visitor, unchanged and covered by `egress@demo-open`.

## Known Stubs

None.

## Threat Flags

None - one boolean on `window` derived from the existing `/api/auth/me` answer; no new endpoint, auth
path or file access. The request is made only where the server already answers it 200 (open mode) or
for a verified admin; the server gate stays the control.

## TDD Gate Compliance

RED `test(13-QUICK-egress-panel-demo-open)` 565a87a precedes GREEN `fix(13-QUICK-egress-panel-demo-open)`
f0ef566 (`fix` rather than `feat`: it repairs a regression). Evidence logs 018215c. No REFACTOR commit.

## Self-Check: PASSED

- FOUND: public/js/admin.js (authOff/isAdmin gate), public/js/transitions.js (`__portalAuthEnabled`), test/egress-client.test.js (4 new rows)
- FOUND: three evidence logs under evidence/gap-closure-egress-demo-open/, each ending in `EXIT=`
- FOUND commits: 565a87a (RED), f0ef566 (GREEN), 018215c (evidence)
