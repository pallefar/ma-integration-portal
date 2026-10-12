// Phase 14 plan 14-10 - legacyHazards: PRD acceptance 6 (D-14-08, SAFE-08) in a REAL
// Chromium, per lane.
//
//   every lane   GET /api/admin/download-zip is a 404 for every caller and spelling (the
//                route is deleted and tombstoned before the gate); never a zip.
//   real         POST /api/settings/new-ma and /api/admin/migrate-db are 404 for every
//                caller and spelling (not mounted in real-deal mode). The admin console
//                at 1440 / 768 / 390 shows no DEMO/CUSTOM pill, no custom-M&A card, no
//                database-migration card and no "Portable IMO App Package" text.
//   dev          a DEAL-BOUND admin gets 403 with the exact demo-only body on every
//                custom-lane switch (new-ma, migrate-db, project create / activate /
//                delete, `settings {demoMode}`) and the deal database file (+ -wal) is
//                byte-identical; the console of that session shows none of the three
//                controls; an UNBOUND dev admin (a fresh login of the published demo
//                admin) still sees the pill and the migration card; no console shows the
//                Portable card.
//   demo-open    download-zip only: the open showcase has no admin console (IN-C07).
//
// new-ma is only ever called with a deal-bound session (refused before the handler) and
// the dev children run with the runner's temp MA_DEMO_SENT_EMAILS_DIR, so no call can
// reach the repository's tracked public/sent_emails.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const NOT_FOUND = { error: 'Not found' };
const DEMO_ONLY_BODY = { error: 'This showcase-only feature is unavailable inside a real deal.' };

const ZIP_SPELLINGS = [
  '/api/admin/download-zip',
  '/api/admin//download-zip',
  '/api/Admin/download-zip',
  '/api/admin/download-zip/',
  '/api/admin/%64ownload-zip',
];
const NEW_MA_SPELLINGS = [
  '/api/settings/new-ma',
  '/api/settings//new-ma',
  '/api/Settings/new-ma',
  '/api/settings/new-ma/',
  '/api/settings/%6eew-ma',
];
const MIGRATE_SPELLINGS = [
  '/api/admin/migrate-db',
  '/api/admin//migrate-db',
  '/api/Admin/migrate-db',
  '/api/admin/migrate-db/',
  '/api/admin/%6digrate-db',
];
const WIDTHS = [[1440, 900], [768, 1024], [390, 844]];

function sha256File(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch (e) { return null; }
}

// Browser-side probe (visibility by computed style + client rects; no source scanning).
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
        offenders.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' right=' + Math.round(r.right * 10) / 10);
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
    scrollWidth: de.scrollWidth,
    clientWidth: de.clientWidth,
    overflowing: offenders.length,
    offenders: offenders.slice(0, 3),
    scanned,
  };
}

async function consoleAt(ctx, label, cookie, want) {
  for (const [w, h] of WIDTHS) {
    const page = await ctx.newPage({ cookies: [cookie], width: w, height: h });
    await page.goto(ctx.base + '/admin.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.maAccessReady, null, { timeout: 15000 }).catch(() => { /* asserted via the probe */ });
    await page.evaluate(() => window.maAccessReady).catch(() => {});
    await page.locator('.admin-tab-btn[data-tab="system"]').click({ timeout: 15000 });
    await page.waitForFunction(() => {
      const t = document.getElementById('tab-system');
      return t && getComputedStyle(t).display !== 'none';
    }, null, { timeout: 15000 });
    await page.waitForTimeout(1200); // settings fetch + reveal + header rebuild settle
    const r = await page.evaluate(probe);
    const problems = [];
    for (const [k, v] of Object.entries(want)) if (r[k] !== v) problems.push(`${k}=${r[k]} expected ${v}`);
    if (r.portableText) problems.push('Portable IMO App Package text present');
    if (r.zipLink) problems.push('download-zip link present');
    if (r.scrollWidth > r.clientWidth) problems.push(`horizontal scroll ${r.scrollWidth}>${r.clientWidth}`);
    if (r.overflowing > 0) problems.push('element(s) past the viewport edge: ' + r.offenders.join('; '));
    ctx.say(`LAYOUT ${label} ${w} scrollWidth=${r.scrollWidth} clientWidth=${r.clientWidth} overflowing=${r.overflowing} ${problems.length ? 'FAIL' : 'PASS'}`);
    ctx.say(`  VIS ${label} ${w} pill=${r.pill} customMaCard=${r.customCard} migrationCard=${r.migCard} portableText=${r.portableText} zipLink=${r.zipLink} scanned=${r.scanned}`);
    ctx.check(`admin console ${label} @${w}: ${Object.keys(want).map((k) => k + '=' + want[k]).join(' ')}, no Portable card, no download-zip link, no horizontal overflow`,
      problems.length === 0, problems.length ? problems : { pill: r.pill, customCard: r.customCard, migCard: r.migCard });
    await ctx.shot(page, `p14-legacy-admin-console-${label}-${w}`, 55);
  }
}

async function zipEverywhere(ctx, callers) {
  for (const [who, cookie] of callers) {
    const bad = [];
    for (const spelling of ZIP_SPELLINGS) {
      const r = await ctx.api(cookie, 'GET', spelling);
      const type = String((r.headers && r.headers.get('content-type')) || '');
      const ok = r.status === 404 && !/zip|octet-stream/i.test(type) && !r.text.startsWith('PK');
      if (!ok) bad.push({ spelling, status: r.status, type });
    }
    ctx.check(`download-zip: ${who} GET is 404 (never a zip) on all ${ZIP_SPELLINGS.length} spellings`, bad.length === 0, bad.length ? bad : 'all 404');
  }
  const post = await ctx.api(callers[callers.length - 1][1], 'POST', '/api/admin/download-zip', {});
  ctx.check('download-zip: POST (any method) is 404 as well', post.status === 404, post.status);
}

async function legacyHazards(ctx) {
  const fx = await ctx.fixture();
  const u = fx.users;

  if (ctx.lane === 'demo-open') {
    await zipEverywhere(ctx, [['anonymous', null], ['admin session', u.admin.cookie]]);
    const gone = await ctx.api(null, 'GET', '/api/admin/download-zip', undefined, { 'X-Admin-Token': 'not-a-real-token' });
    ctx.check('download-zip: an anonymous caller with a made-up admin token header is 404 (route gone, not 401/403)', gone.status === 404, gone.status);
    return;
  }

  await zipEverywhere(ctx, [['anonymous', null], ['employee', u.emp.cookie], ['pmo', u.pmo.cookie], ['IL (hrbp)', u.il.cookie], ['admin', u.admin.cookie]]);

  if (ctx.lane === 'real') {
    const callers = [['anonymous', null], ['IL (hrbp)', u.il.cookie], ['admin', u.admin.cookie]];
    for (const [who, cookie] of callers) {
      const bad = [];
      for (const spelling of NEW_MA_SPELLINGS.concat(MIGRATE_SPELLINGS)) {
        const body = /migrate/i.test(spelling) ? { provider: 'postgres' } : {};
        const r = await ctx.api(cookie, 'POST', spelling, body);
        if (!(r.status === 404 && JSON.stringify(r.json) === JSON.stringify(NOT_FOUND))) bad.push({ spelling, status: r.status, body: r.text.slice(0, 60) });
      }
      ctx.check(`real: ${who} POST new-ma / migrate-db is 404 { error: 'Not found' } on all ${NEW_MA_SPELLINGS.length + MIGRATE_SPELLINGS.length} spellings`,
        bad.length === 0, bad.length ? bad : 'all 404');
    }
    await consoleAt(ctx, 'real-admin', u.admin.cookie, { pill: false, migCard: false, customCard: false });
    return;
  }

  // ---- dev ---------------------------------------------------------------
  const dealDb = path.join(ctx.dataDir, 'deals', fx.dealA + '.db');
  const warm = await ctx.api(u.admin.cookie, 'GET', '/api/settings');
  ctx.check('dev: the deal-bound admin session reads /api/settings (200) - deal connection warmed', warm.status === 200, warm.status);
  const hashes = () => ({ db: sha256File(dealDb), wal: sha256File(dealDb + '-wal') });
  const before = hashes();
  ctx.check('dev: the deal database file exists', before.db !== null, path.basename(dealDb));
  const calls = [
    ['new-ma', 'POST', '/api/settings/new-ma', {}],
    ['migrate-db', 'POST', '/api/admin/migrate-db', { provider: 'postgres' }],
    ['create project', 'POST', '/api/projects', { name: 'P14 custom lane probe' }],
    ['activate project', 'POST', '/api/projects/proj_demo/activate', {}],
    ['delete project', 'DELETE', '/api/projects/proj_p14_probe', undefined],
    ['settings { demoMode: false }', 'POST', '/api/settings', { demoMode: false }],
  ];
  for (const [label, method, urlPath, body] of calls) {
    const r = await ctx.api(u.admin.cookie, method, urlPath, body);
    ctx.check(`dev, deal-bound admin: ${label} is 403 with exactly the demo-only body`,
      r.status === 403 && JSON.stringify(r.json) === JSON.stringify(DEMO_ONLY_BODY), { status: r.status, body: r.text.slice(0, 120) });
  }
  const after = hashes();
  ctx.check('dev: the deal database file and its -wal are byte-identical after every refusal',
    after.db === before.db && after.wal === before.wal, { before, after });
  const showcase = await ctx.api(null, 'GET', '/sent_emails/comm_1783454326531.html');
  ctx.check('dev: the tracked showcase e-mail is still served (200) after the refusals', showcase.status === 200, showcase.status);

  await consoleAt(ctx, 'dev-deal-bound', u.admin.cookie, { pill: false, migCard: false, customCard: false });
  const unbound = await ctx.loginFull('admin', ctx.publishedDemoPassword());
  await consoleAt(ctx, 'dev-unbound', unbound.cookie, { pill: true, migCard: true });
}

module.exports = { legacyHazards, __lanes: ['real', 'dev', 'demo-open'] };
