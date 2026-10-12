---
phase: 14-deal-files-limits-legacy-hazards
plan: 08
subsystem: admin-console client / access map
tags: [security, legacy-hazards, access-map, client-gating, playwright-evidence, SAFE-08]

requires:
  - phase: 14-deal-files-limits-legacy-hazards
    provides: "14-01 test helper test/helpers/deal-files-server.js (real/dev child servers + bound/unbound session tokens)"
  - phase: 11-authz
    provides: "server-computed access map on /api/auth/me, window.maCan/maCanReady (transitions.js)"
provides:
  - "access.customLane on GET /api/auth/me (server-computed, boolean)"
  - "data-custom-lane-only default-hidden markup + revealCustomLaneControls() in admin.js and pmo.js"
  - "Portable IMO App Package card removed from the admin console in every mode"
  - "test/legacy-hazards-client.test.js (17 rows) + nine-LAYOUT multi-width evidence"
affects: [14-07, 14-09, 14-10]

plan_head_before: a7a5744c53346ca3c1243111a00728397a2ecc8a
plan_head_after: 5647223fa04df548134db090ab80738df78635d4

actuals:
  tokens: 13000    # chars/4 over the added lines of the realized diff (JPEG evidence excluded)
  tasks: 3
  commits: 5       # MEASURED: git rev-list --count a7a5744..5647223 (excludes this SUMMARY commit)

tech-stack:
  added: []
  patterns:
    - "default-hidden markup (data-custom-lane-only + inline display:none) revealed on a server-granted capability"
    - "server-computed advisory capability beside the write table (timeTravel precedent)"

key-files:
  created:
    - test/legacy-hazards-client.test.js
    - .planning/phases/14-deal-files-limits-legacy-hazards/evidence/14-08/p14-admin-console.log
    - .planning/phases/14-deal-files-limits-legacy-hazards/evidence/14-08/p14-admin-console-{real,dev-deal,dev-unbound}-{1440,768,390}.jpg
  modified:
    - public/admin.html
    - public/pmo.html
    - public/js/admin.js
    - public/js/pmo.js
    - server.js
    - test/client-authz-hiding.test.js

key-decisions:
  - "customLane = !IS_REAL_MODE && !sess.dealId && roleAllowedForWrite(role, '/api/settings/new-ma', 'POST') (PD-22)"
  - "data-custom-lane-only carries the reveal display value (flex / block); the custom-M&A card uses 'mode' and is revealed only by its existing demo/custom toggle (syncCustomMaCard), never by the lane grant alone"
  - "Reveal needs customLane AND configWrite; handlers early-return on customLane beside (not instead of) the configWrite guard"

requirements-completed: [SAFE-08]   # client side; the server half (refusal / unmount) is 14-07

status: complete
completed: 2026-10-12
---

# Phase 14 Plan 08: Legacy-hazard client controls (Portable card gone, custom-lane controls gated) Summary

**The "Portable IMO App Package" card is deleted from every console, and the DEMO/CUSTOM pill, custom-M&A reset card and DB-migration card now ship hidden and appear only when `/api/auth/me` grants the new server-computed `customLane` (unbound dev session, non-real instance, role allowed to POST `/api/settings/new-ma`) AND `configWrite` - proven by 17 unit/server/vm rows and by a three-lane x three-width browser run with nine measured `LAYOUT ... PASS` lines.**

## Performance

- **Tasks:** 3 of 3
- **Commits:** 5 code/test/evidence commits + this SUMMARY
- **Files:** 6 modified, 1 test created, 10 evidence files; +562 / -44 lines
- **Full suite at the end (loaded host, indicative):** `node --test` => **1789 tests, 1787 pass, 0 fail, 2 skipped** (base 1772/1770/0/2; +17 tests from this plan). The only run was at the Task 2 boundary; no code changed afterwards (Task 3 added evidence only). `git status --porcelain -- data public` empty.

## What shipped

### Task 1 (tracer) - the Portable card is gone
- `public/admin.html`: the whole "Portable Application Package Download Card" block (28 lines, heading, how-to list, `a[href="/api/admin/download-zip"]`) removed; `<div>` balance 237/237 retained.
- `public/js/admin.js`: the two zip-card lines of `applyConfigWriteGate()` removed.
- `test/client-authz-hiding.test.js` **amendment 1**: the item-8 harness no longer maps `a[href="/api/admin/download-zip"]` / `zipCard` and the `h.zipCard.hidden` assertion is gone (a comment above `adminGateHarness` records why). The `btnResetCustomMa` / `dbMigrationForm` guarded-handler rows are untouched.
- RED `3abdbed` (3 of 4 static rows failed), GREEN `d74fc9b`.

### Task 2 - `customLane` + default-hidden controls
- `server.js`: one key added to the `access` object of `app.get('/api/auth/me'` (see regions below).
- `public/admin.html` / `public/pmo.html`: `#demo-mode-switcher-container` (both pages) and `#admin-db-migration-card` now `display: none` + `data-custom-lane-only` (`flex` / `block`); `#admin-custom-ma-card` already `display: none`, now marked `data-custom-lane-only="mode"`.
- `public/js/admin.js`: `customLaneGranted()`, `revealCustomLaneControls()` (reveals the `flex`/`block` marked elements after `maCanReady('customLane')` AND `maCanReady('configWrite')`; absent map reveals), `syncCustomMaCard(isDemo)` (the existing demo/custom toggle, now additionally requiring the grant, and waiting on the access probe in the settings-load block); `if (...!window.maCan('customLane')) return;` added beside the existing configWrite guard in the switcher click, reset click and migration submit handlers.
- `public/js/pmo.js`: `revealCustomLaneControls()` for the pill; `canNow('customLane')` guard beside `canNow('configWrite')` in its click handler. The existing `canReady('configWrite').then(... hideSection(switcherContainer))` line is unchanged.
- `test/client-authz-hiding.test.js` **amendment 2**: WR-C06's exact served set is `READ_KEYS.concat('configWrite', 'helpdesk', 'timeTravel', 'customLane')` and the sanity list names `customLane` (comment records it).
- RED `05bf714` (11 of 17 rows failed; the positive-control row passed against the old code, proving the harness), GREEN `392d778`.

### Task 3 - multi-width proof (evidence only, nothing under `public/` changed)
`evidence/14-08/p14-admin-console.log` (ends `EXIT=0`) and nine JPEGs. The Settings tab was opened for each lane.

```
LAYOUT real 1440 scrollWidth=1440 clientWidth=1440 overflowing=0 PASS
LAYOUT real 768 scrollWidth=768 clientWidth=768 overflowing=0 PASS
LAYOUT real 390 scrollWidth=390 clientWidth=390 overflowing=0 PASS
LAYOUT dev-deal 1440 scrollWidth=1440 clientWidth=1440 overflowing=0 PASS
LAYOUT dev-deal 768 scrollWidth=768 clientWidth=768 overflowing=0 PASS
LAYOUT dev-deal 390 scrollWidth=390 clientWidth=390 overflowing=0 PASS
LAYOUT dev-unbound 1440 scrollWidth=1440 clientWidth=1440 overflowing=0 PASS
LAYOUT dev-unbound 768 scrollWidth=768 clientWidth=768 overflowing=0 PASS
LAYOUT dev-unbound 390 scrollWidth=390 clientWidth=390 overflowing=0 PASS
```
Visibility (computed style + client rects, identical at all three widths): real and dev deal-bound admin - pill, custom-M&A card, migration card all absent; dev unbound admin - pill and migration card present, custom-M&A card absent (demo mode, as designed); no lane contains the text "Portable IMO App Package" or an `a[href="/api/admin/download-zip"]`. `/pmo.html` at 1440: pill hidden for the real admin, shown for the dev unbound admin (`PMO-PILL ... PASS` x2).

Screenshot review (supporting only): dev-unbound 1440 shows the header carrying the `DEMO` pill and the Settings tab carrying "Database Migration Hub" followed by PMO Diagnostics, TEd, RAG trainer, Assessment Archive with no gap where the Portable card was; real 390 shows the header with only the EDIT MODE pill, the Settings cards in one column, no migration/custom card, no horizontal overflow. In the full-page JPEGs the fixed left navigation appears stitched at an odd offset - a full-page capture artifact of `position: fixed`, not a layout defect (the measured LAYOUT lines are the verdict).

## Contract for later plans (14-09 / 14-10)

- `access.customLane` is a served boolean (key set on `/api/auth/me` is now `READ_KEYS + configWrite, helpdesk, timeTravel, customLane`). Any later plan that adds an access key must amend the same WR-C06 row.
- Nothing in the client references `/api/admin/download-zip` any more (pinned by test/legacy-hazards-client.test.js across all of `public/`, vendor excluded). The server route removal / 404 is 14-07's.
- Evidence layout: `.planning/phases/14-deal-files-limits-legacy-hazards/evidence/14-08/`.

## server.js regions edited (for the orchestrator's union merge)

Exactly one hunk: `@@ -1547,0 +1548,6 @@ app.get('/api/auth/me'` - six lines (5 comment lines + `customLane: ...,`) inserted immediately after the `timeTravel:` line inside the `access: Object.assign({}, readPolicy.accessSummaryFor(...), { configWrite, helpdesk, timeTravel, ... })` object. No other line of server.js touched; no hot spot from PLAN-CHECK I-1 (a)-(d) is in this region.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Playwright path from the plan does not exist on this host**
- **Found during:** Task 3 precondition
- **Issue:** `/Users/karstenhaldan/.cache/ma-playwright/node_modules/playwright` is absent here. The wave brief (rule 5) names the read-only install under the GTA Project tree and its cached Chromium rev 1243 for this host.
- **Fix:** used `PLAYWRIGHT_PATH="/Users/te451223/GTA Project/02-INITIAL-OUTCOME/4-build/GTA Intelligence app/node_modules/playwright"` (read-only, nothing installed or written there); no executablePath passed. The plan's STOP-and-report precondition was satisfied by the brief's corrected path.

**2. [Rule 1 - Bug, in my own test] switcher handler calls `window.location.reload()`**
- **Found during:** Task 2 RED run (positive-control row)
- **Fix:** the vm window stub gained `reload() {}`; no product change.

### Plan-text refinements (not deviations in behaviour)
- Task 3's script reuses `test/helpers/deal-files-server.js` (real/dev child + pre-bound/unbound session cookies) instead of bootstrapping and rotating an admin through the login flow as `scripts/smoke/run.js` does; the sessions are real server sessions in isolated temp stores (never data/*.db), and the real child is `MA_MODE=real`. This keeps the script small and removes a login-flow dependency from a layout proof.
- `syncCustomMaCard` / `customLaneGranted` / `revealCustomLaneControls` are named function declarations (not inline) so the vm rows run the real source.

### Mutation check
One single-point mutation (reveal ignoring `customLane`: `if (granted[1]) reveal();`) was applied to admin.js; the "customLane refused -> stays hidden" vm row failed as required, then the mutation was reverted before the GREEN commit.

## Needs user confirmation - default PROCEED

- **Portable-card removal:** the "Portable IMO App Package" card disappears from the logged-in demo console as well (the PRD's one visible change in a demo build, D-14-08 a). Reversible by restoring the markup block in `public/admin.html` (commit d74fc9b).

## Threat model status

| Threat | Result |
|---|---|
| T-14-80 reset/migrate/demo toggle in a real console | controls hidden; the three handlers return before any fetch without customLane (vm rows with fetch recorder + positive control) |
| T-14-81 flash of demo controls | markup ships `display:none`; LAYOUT/visibility probe after the access probe settles in 3 lanes x 3 widths |
| T-14-82 client/server map drift | customLane computed server-side from `roleAllowedForWrite`; WR-C06 served-set pin amended |
| T-14-83 new inline code | no markup built, no inline handlers; csp-inline-free-pages, csp-strict-gate, client-render-paths green |

## Known stubs
None.

## Threat Flags
None - one advisory boolean on an authenticated endpoint, no new route or surface.

## One-off Task 3 script (scratchpad, not committed)

```js
// One-off (NOT committed): Phase 14 / plan 14-08 multi-width proof of the admin console.
// usage: PLAYWRIGHT_PATH=<playwright module dir> node p14-08-admin-console.js <repoRoot> <evidenceDir>
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = process.argv[2];
const E = process.argv[3];
if (!REPO || !E) { console.error('usage: node p14-08-admin-console.js <repoRoot> <evidenceDir>'); process.exit(2); }
if (!process.env.PLAYWRIGHT_PATH || !fs.existsSync(process.env.PLAYWRIGHT_PATH)) {
  console.error('BLOCKED: PLAYWRIGHT_PATH missing: ' + process.env.PLAYWRIGHT_PATH);
  process.exit(3);
}
const { chromium } = require(process.env.PLAYWRIGHT_PATH); // no executablePath: the cached Chromium is used
const { startFilesServer } = require(path.join(REPO, 'test', 'helpers', 'deal-files-server.js'));

const WIDTHS = [[1440, 900], [768, 1024], [390, 844]];

// Browser-side probe: visibility by computed style + client rects (no source scanning).
function probe() {
  const visible = (el) => {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).display === 'none') return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const vw = window.innerWidth;
  const hasText = (needle) => (document.body.innerText || '').includes(needle) || (document.body.textContent || '').includes(needle);
  const scopes = [document.querySelector('header'), document.getElementById('tab-system')].filter(Boolean);
  const offenders = [];
  let scanned = 0;
  for (const scope of scopes) {
    for (const e of scope.querySelectorAll('*')) {
      if (!visible(e)) continue;
      scanned++;
      const r = e.getBoundingClientRect();
      if (r.right > vw) {
        offenders.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') +
          (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '') +
          ' right=' + Math.round(r.right * 10) / 10);
      }
    }
  }
  const de = document.documentElement;
  return {
    pill: visible(document.getElementById('demo-mode-switcher-container')),
    customCard: visible(document.getElementById('admin-custom-ma-card')),
    migCard: visible(document.getElementById('admin-db-migration-card')),
    portableText: hasText('Portable IMO App Package'),
    zipLink: !!document.querySelector('a[href="/api/admin/download-zip"]'),
    scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, innerWidth: vw,
    overflowing: offenders.length, offenders: offenders.slice(0, 3), scanned,
  };
}

async function openAdmin(browser, base, token, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.addCookies([{ name: 'ma_session', value: token, url: base }]);
  const page = await ctx.newPage();
  await page.goto(base + '/admin.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.maAccessReady, null, { timeout: 15000 });
  await page.evaluate(() => window.maAccessReady);
  await page.locator('.admin-tab-btn[data-tab="system"]').click();
  await page.waitForFunction(() => {
    const t = document.getElementById('tab-system');
    return t && getComputedStyle(t).display !== 'none';
  }, null, { timeout: 15000 });
  await page.waitForTimeout(1200); // settings fetch + reveal + header rebuild settle
  return { ctx, page };
}

(async () => {
  fs.mkdirSync(E, { recursive: true });
  let failed = 0;
  const say = (s) => console.log(s);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p14-08-'));
  const realDir = path.join(tmp, 'real');
  const devDir = path.join(tmp, 'dev');
  fs.mkdirSync(realDir); fs.mkdirSync(devDir);
  say('# phase 14 plan 08 - admin console, three lanes x three widths');
  const real = await startFilesServer({ dir: realDir, mode: 'real' });
  const dev = await startFilesServer({ dir: devDir, mode: 'dev' });
  const browser = await chromium.launch({ headless: true });
  const LANES = [
    { name: 'real', srv: real, token: 'admin', want: { pill: false, migCard: false, customCard: false } },
    { name: 'dev-deal', srv: dev, token: 'adminA', want: { pill: false, migCard: false, customCard: false } },
    { name: 'dev-unbound', srv: dev, token: 'admin', want: { pill: true, migCard: true } },
  ];
  try {
    for (const lane of LANES) {
      for (const [w, h] of WIDTHS) {
        const { ctx, page } = await openAdmin(browser, lane.srv.base, lane.srv.tokens[lane.token], w, h);
        const r = await page.evaluate(probe);
        const problems = [];
        for (const [k, v] of Object.entries(lane.want)) if (r[k] !== v) problems.push(`${k}=${r[k]} expected ${v}`);
        if (r.portableText) problems.push('Portable IMO App Package text present');
        if (r.zipLink) problems.push('download-zip link present');
        if (r.scrollWidth > r.clientWidth) problems.push(`horizontal scroll ${r.scrollWidth}>${r.clientWidth}`);
        if (r.overflowing > 0) problems.push('element(s) past the viewport edge: ' + r.offenders.join('; '));
        const verdict = problems.length ? 'FAIL' : 'PASS';
        if (problems.length) failed++;
        say(`LAYOUT ${lane.name} ${w} scrollWidth=${r.scrollWidth} clientWidth=${r.clientWidth} overflowing=${r.overflowing} ${verdict}`);
        say(`  VIS ${lane.name} ${w} pill=${r.pill} customMaCard=${r.customCard} migrationCard=${r.migCard} portableText=${r.portableText} zipLink=${r.zipLink} scanned=${r.scanned} url=${new URL(page.url()).pathname}`);
        for (const p of problems) say(`  PROBLEM ${lane.name} ${w}: ${p}`);
        await page.screenshot({ path: path.join(E, `p14-admin-console-${lane.name}-${w}.jpg`), type: 'jpeg', quality: 60, fullPage: true });
        await ctx.close();
      }
    }
    // /pmo.html pill: real hidden, dev-unbound shown, at 1440
    for (const [lane, want] of [[LANES[0], false], [LANES[2], true]]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await ctx.addCookies([{ name: 'ma_session', value: lane.srv.tokens[lane.token], url: lane.srv.base }]);
      const page = await ctx.newPage();
      await page.goto(lane.srv.base + '/pmo.html', { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.maAccessReady, null, { timeout: 15000 });
      await page.evaluate(() => window.maAccessReady);
      await page.waitForTimeout(1200);
      const pill = await page.evaluate(() => {
        const el = document.getElementById('demo-mode-switcher-container');
        if (!el) return { exists: false, shown: false };
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { exists: true, shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 };
      });
      const ok = pill.shown === want;
      if (!ok) failed++;
      say(`PMO-PILL ${lane.name} 1440 exists=${pill.exists} shown=${pill.shown} expected=${want} ${ok ? 'PASS' : 'FAIL'}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await real.stop();
    await dev.stop();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  say(failed ? `RESULT FAIL (${failed})` : 'RESULT PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e && e.stack || e); process.exit(2); });
```

## Verification
- Task 1 verify: `node --test test/legacy-hazards-client.test.js test/client-authz-hiding.test.js test/csp-inline-free-pages.test.js test/client-render-paths.test.js test/csp-strict-gate.test.js` - 127/127.
- Task 2 verify: the same set + `test/egress-client.test.js` - 157/157; then the full suite 1789 / 1787 pass / 0 fail / 2 skipped.
- Task 3 verify conditions: log ends `EXIT=0`, 9 `LAYOUT ... PASS`, 0 FAIL, 9 JPEGs, `git status --porcelain -- data public` empty.

## Self-Check: PASSED
- Files present: test/legacy-hazards-client.test.js, public/admin.html, public/pmo.html, public/js/admin.js, public/js/pmo.js, server.js, test/client-authz-hiding.test.js, evidence/14-08/p14-admin-console.log + 9 JPEGs.
- Commits reachable from HEAD: 3abdbed, d74fc9b, 05bf714, 392d778, 5647223.
