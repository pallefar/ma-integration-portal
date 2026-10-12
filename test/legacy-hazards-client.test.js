// SAFE-08 client side (Phase 14, plan 14-08, D-14-08).
//
// The server half (plan 14-07) refuses / unmounts the legacy admin routes. These rows prove
// the CLIENT never offers them:
//   * the "Portable IMO App Package" card (whole-tree zip download) is gone in every mode;
//   * the DEMO/CUSTOM pill, the custom-M&A reset card and the DB-migration card ship hidden
//     (data-custom-lane-only + inline display:none) and are revealed only where the server's
//     `access.customLane` AND `access.configWrite` allow it; their handlers do nothing without
//     customLane.
//
// Static scans use comment-stripped source; behaviour rows run the REAL function source in
// node:vm against a recording fake DOM (the pattern of test/client-authz-hiding.test.js). The
// server rows boot the real app against isolated MA_* temp stores, never data/*.db.
//
// node:test - run via `node --test test/legacy-hazards-client.test.js`.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { listenLocal } = require('./helpers/listen-local');
const { startFilesServer } = require('./helpers/deal-files-server');

// In-process app against isolated MA_* temp stores (never data/*.db) - the preamble of
// test/client-authz-hiding.test.js.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-legacy-hazards-client-'));
process.env.MA_CONTROL_DB_PATH = path.join(TMP, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(TMP, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(TMP, 'demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(TMP, 'audit.db');
process.env.MA_DEALS_DIR = path.join(TMP, 'deals');
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'DEMO_OPEN', 'ADMIN_TOKEN']) delete process.env[key];

const { runMigration } = require('../scripts/migrate-db-json-to-sqlite.js');
const SOURCE_DB_PATH = path.join(TMP, `legacy-source-${crypto.randomBytes(4).toString('hex')}.db`);
runMigration(path.join(__dirname, '..', 'db.json'), SOURCE_DB_PATH);
const { runSplit } = require('../scripts/split-db-into-control-demo-deals.js');
runSplit({ sourcePath: SOURCE_DB_PATH, outDir: TMP });

const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const app = require('../server.js');
const { createDealFixture, demoSession } = require('./helpers/deal-fixture');

const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

const PUBLIC = path.join(__dirname, '..', 'public');
const readPublic = (...segs) => fs.readFileSync(path.join(PUBLIC, ...segs), 'utf8');
const ADMIN_HTML = readPublic('admin.html');
const PMO_HTML = readPublic('pmo.html');
const ADMIN_SRC = readPublic('js', 'admin.js');
const PMO_SRC = readPublic('js', 'pmo.js');

/** Markup without HTML comments (a removed card must not survive as a comment either). */
const stripHtmlComments = (html) => html.replace(/<!--[\s\S]*?-->/g, '');

// ================================================== Task 1: the Portable card is gone
test('D-14-08 (a): admin.html carries no Portable package card and no whole-tree download link', () => {
  for (const [name, src] of [['admin.html (raw)', ADMIN_HTML], ['admin.html (no comments)', stripHtmlComments(ADMIN_HTML)]]) {
    assert.ok(!/Portable IMO App Package/i.test(src), `${name}: card heading`);
    assert.ok(!/download-zip/.test(src), `${name}: /api/admin/download-zip reference`);
    assert.ok(!/Download Portable App Zip/i.test(src), `${name}: button label`);
    assert.ok(!/start\.command/.test(src), `${name}: the zip's run instructions`);
  }
});

test('D-14-08 (a): admin.js no longer looks the zip link up, in code or in a comment', () => {
  assert.ok(!/download-zip/.test(ADMIN_SRC), 'no /api/admin/download-zip reference left in admin.js');
  assert.ok(!/zipLink|zipCard/.test(ADMIN_SRC), 'no leftover zip-card variable');
});

test('D-14-08 (a): no served client file references the whole-tree package route', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === 'vendor' || ent.name === 'node_modules') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(full); continue; }
      if (!/\.(html|js|css)$/.test(ent.name)) continue;
      if (/download-zip/.test(fs.readFileSync(full, 'utf8'))) offenders.push(path.relative(PUBLIC, full));
    }
  };
  walk(PUBLIC);
  assert.deepStrictEqual(offenders, []);
});

test('D-14-08 (a): admin.html stays balanced after the card block is removed', () => {
  const html = stripHtmlComments(ADMIN_HTML);
  const opens = (html.match(/<div[\s>]/g) || []).length;
  const closes = (html.match(/<\/div>/g) || []).length;
  assert.strictEqual(opens, closes, '<div> / </div> balance');
  // the neighbours of the removed card are still there, in order
  const ted = html.indexOf('TE TEd Bypass');
  const rag = html.indexOf('AI RAG PDF Trainer');
  assert.ok(ted > 0 && rag > ted, 'TEd card then the RAG trainer card, nothing between them but markup');
});

// ============================================== Task 2: the customLane access key (server)
const MEMBERS = [
  { username: 'lh-admin', role: 'admin' },
  { username: 'lh-hrbp', role: 'hrbp' },
  { username: 'lh-pmo', role: 'pmo' },
  { username: 'lh-emp', role: 'employee' },
];

async function withServer(fn) {
  const server = await listenLocal(app);
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function me(base, cookie) {
  const res = await fetch(`${base}/api/auth/me`, cookie ? { headers: { cookie } } : undefined);
  return { status: res.status, json: await res.json() };
}

test('D-14-08 (c) server: customLane is true only for an UNBOUND dev admin; a deal-bound session and every other role get false', async () => {
  const fx = createDealFixture({ controlConn, runtimeConn, dealId: 'deal_lhlane', members: MEMBERS });
  await withServer(async (base) => {
    // bound to a deal: false for every role (the custom lanes live on the demo store only)
    for (const m of MEMBERS) {
      const { access } = (await me(base, fx.cookie(m.username))).json;
      assert.strictEqual(access.customLane, false, `deal-bound ${m.role}`);
    }
    // unbound (the demo store): true for the admin only - the same write table the gate enforces
    for (const role of ['admin', 'hrbp', 'pmo', 'employee']) {
      const cookie = demoSession({ controlConn, runtimeConn, username: 'lh-unbound-' + role, role });
      const { access } = (await me(base, cookie)).json;
      assert.strictEqual(access.customLane, role === 'admin', `unbound ${role}`);
      for (const [k, v] of Object.entries(access)) assert.strictEqual(typeof v, 'boolean', `${role}.${k} stays a boolean`);
    }
    // the key agrees with the gate: an unbound hrbp's new-ma POST is refused by the write table
    const hrbp = demoSession({ controlConn, runtimeConn, username: 'lh-unbound-hrbp2', role: 'hrbp' });
    const res = await fetch(`${base}/api/settings/new-ma`, { method: 'POST', headers: { cookie: hrbp } });
    assert.strictEqual(res.status, 403);
  });
});

test('D-14-08 (c) server: demo-open and no-session /api/auth/me carry no access map (unchanged)', async () => {
  await withServer(async (base) => {
    process.env.DEMO_OPEN = '1';
    try {
      assert.deepStrictEqual((await me(base)).json, { authEnabled: false, user: null });
    } finally {
      delete process.env.DEMO_OPEN;
    }
    assert.deepStrictEqual((await me(base)).json, { authEnabled: true, user: null });
  });
});

async function childLane(mode, expectations) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gsd-lh-${mode}-`));
  const s = await startFilesServer({ dir, mode });
  try {
    const got = {};
    for (const tok of Object.keys(expectations)) {
      const r = await s.request('/api/auth/me', { token: tok });
      assert.strictEqual(r.status, 200, `${mode}/${tok}: /api/auth/me`);
      assert.strictEqual(typeof r.body.access.customLane, 'boolean', `${mode}/${tok}: boolean`);
      got[tok] = r.body.access.customLane;
    }
    assert.deepStrictEqual(got, expectations);
  } finally {
    await s.stop();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

test('D-14-08 (c) server (real child): no real-mode account is ever granted customLane, bound or not', async () => {
  await childLane('real', { admin: false, adminA: false, il: false, il2: false, pmo: false, emp: false });
});

test('D-14-08 (c) server (dev child): the unbound admin is granted it, the same admin bound to a deal is not', async () => {
  await childLane('dev', { admin: true, adminA: false, il: false, pmo: false, emp: false });
});

// ====================================================== Task 2: markup ships default-hidden
function openingTag(html, id) {
  const m = new RegExp(`<[a-zA-Z0-9]+\\s[^>]*\\bid="${id}"[^>]*>`).exec(html);
  assert.ok(m, `could not find #${id} in the markup`);
  return m[0];
}
const inlineDisplay = (tag) => {
  const style = /\bstyle="([^"]*)"/.exec(tag);
  assert.ok(style, `no inline style on ${tag.slice(0, 60)}`);
  const d = /(?:^|;)\s*display\s*:\s*([a-z-]+)/.exec(style[1]);
  return d ? d[1] : null;
};

test('D-14-08 (c) static: the pill, the custom-M&A card and the migration card ship display:none and marked data-custom-lane-only', () => {
  for (const [page, html, ids] of [
    ['admin.html', ADMIN_HTML, ['demo-mode-switcher-container', 'admin-custom-ma-card', 'admin-db-migration-card']],
    ['pmo.html', PMO_HTML, ['demo-mode-switcher-container']],
  ]) {
    for (const id of ids) {
      const tag = openingTag(html, id);
      assert.ok(/\bdata-custom-lane-only="[a-z]+"/.test(tag), `${page} #${id} carries data-custom-lane-only`);
      assert.strictEqual(inlineDisplay(tag), 'none', `${page} #${id} ships display:none`);
    }
    const marked = (html.match(/data-custom-lane-only=/g) || []).length;
    assert.strictEqual(marked, ids.length, `${page}: exactly the controls above are marked`);
  }
  // the reveal value the script restores is the one the control used to ship with
  assert.ok(/id="demo-mode-switcher-container"[^>]*data-custom-lane-only="flex"/.test(ADMIN_HTML));
  assert.ok(/id="admin-db-migration-card"[^>]*data-custom-lane-only="block"/.test(ADMIN_HTML));
  assert.ok(/id="demo-mode-switcher-container"[^>]*data-custom-lane-only="flex"/.test(PMO_HTML));
});

// ========================================================= Task 2: client behaviour (vm)
const TRANSITIONS_SRC = readPublic('js', 'transitions.js');

function handshakeSource() {
  const begin = TRANSITIONS_SRC.indexOf('// Real-login handshake');
  const end = TRANSITIONS_SRC.indexOf('/**\n * TE Connectivity M&A Integration Portal - Transitions Manager');
  assert.ok(begin >= 0 && end > begin, 'expected the handshake region in transitions.js');
  return TRANSITIONS_SRC.slice(begin, end);
}

/** The REAL handshake against a stubbed /api/auth/me; resolves to the sandbox `window` once settled. */
async function bootWindow(meBody) {
  const store_ = {};
  const window = { location: { pathname: '/admin.html', href: '', reload() {} } };
  const el = () => ({ style: {}, addEventListener() {}, appendChild() {}, setAttribute() {} });
  const sandbox = {
    window, console, Promise, setTimeout,
    localStorage: { getItem: (k) => (k in store_ ? store_[k] : null), setItem: (k, v) => { store_[k] = String(v); } },
    document: { getElementById: () => null, querySelector: () => null, createElement: el, body: { appendChild() {} } },
    fetch: (url) => {
      if (url !== '/api/auth/me') return Promise.reject(new Error('unexpected fetch ' + url));
      return Promise.resolve({ json: () => Promise.resolve(meBody) });
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(handshakeSource(), sandbox);
  await window.maAccessReady;
  return window;
}

/** Brace-matching extractor that skips strings, template literals and comments. */
function extractBlock(src, header) {
  const start = src.indexOf(header);
  assert.ok(start >= 0, `could not find "${header}" in the client source`);
  assert.strictEqual(src.indexOf(header, start + 1), -1, `"${header}" must be unique`);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && n === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (c === '\'' || c === '"') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (c === '`') {
      for (i++; i < src.length; i++) {
        if (src[i] === '\\') { i++; continue; }
        if (src[i] === '`') break;
        if (src[i] === '$' && src[i + 1] === '{') {
          let d = 0;
          for (i++; i < src.length; i++) {
            if (src[i] === '{') d++;
            else if (src[i] === '}') { d--; if (d === 0) break; }
          }
        }
      }
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error(`unbalanced braces extracting "${header}"`);
}

/** A recording fake DOM element. */
function fakeEl(extra) {
  const attrs = {};
  const el = {
    style: {}, hidden: false, innerHTML: '', textContent: '', value: '', disabled: false, children: [],
    classList: { add() {}, remove() {}, toggle() {} },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener() {}, setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    closest() { return null; }, remove() {}, preventDefault() {},
  };
  return Object.assign(el, extra || {});
}

const ME = (access) => ({ authEnabled: true, user: { role: 'admin' }, dealId: null, access });
const ME_OPEN = { authEnabled: false, user: null };

function vmLoad(src, headers, globals, names) {
  const sandbox = Object.assign({ console, Promise, setTimeout, clearTimeout }, globals);
  vm.createContext(sandbox);
  vm.runInContext(`${headers.map((h) => extractBlock(src, h)).join('\n')}\n;__exports = { ${names.join(', ')} };`, sandbox);
  return sandbox.__exports;
}

/** A document whose [data-custom-lane-only] set is the admin.html controls (the card is mode-driven). */
function customLaneDom() {
  const pill = fakeEl({ id: 'demo-mode-switcher-container', style: { display: 'none' }, hidden: true });
  pill.setAttribute('data-custom-lane-only', 'flex');
  const mig = fakeEl({ id: 'admin-db-migration-card', style: { display: 'none' }, hidden: true });
  mig.setAttribute('data-custom-lane-only', 'block');
  const card = fakeEl({ id: 'admin-custom-ma-card', style: { display: 'none' }, hidden: true });
  card.setAttribute('data-custom-lane-only', 'mode');
  const all = [pill, mig, card];
  const document = {
    getElementById: (id) => all.find((e) => e.id === id) || null,
    querySelectorAll: (sel) => (sel === '[data-custom-lane-only]' ? all : []),
  };
  return { pill, mig, card, document };
}

async function adminReveal(meBody) {
  const win = await bootWindow(meBody);
  const dom = customLaneDom();
  const ex = vmLoad(ADMIN_SRC, ['function customLaneGranted(', 'function revealCustomLaneControls(', 'function syncCustomMaCard('],
    { window: win, document: dom.document }, ['revealCustomLaneControls', 'syncCustomMaCard']);
  await ex.revealCustomLaneControls();
  return Object.assign({ win, ex }, dom);
}

test('D-14-08 (c) vm admin.js: customLane refused -> pill, custom-M&A and migration cards stay hidden (even in custom mode)', async () => {
  const r = await adminReveal(ME({ configWrite: true, customLane: false }));
  for (const e of [r.pill, r.mig, r.card]) {
    assert.strictEqual(e.style.display, 'none', e.id);
    assert.strictEqual(e.hidden, true, e.id);
  }
  // the existing demo/custom toggle (settings load) must not reveal it either
  r.ex.syncCustomMaCard(false);
  assert.strictEqual(r.card.style.display, 'none', 'custom mode never reveals the reset card without customLane');
});

test('D-14-08 (c) vm admin.js: customLane granted but configWrite refused -> still hidden', async () => {
  const r = await adminReveal(ME({ configWrite: false, customLane: true }));
  for (const e of [r.pill, r.mig, r.card]) assert.strictEqual(e.style.display, 'none', e.id);
  r.ex.syncCustomMaCard(false);
  assert.strictEqual(r.card.style.display, 'none');
});

test('D-14-08 (c) vm admin.js: customLane + configWrite -> pill flex, migration card block, custom-M&A card only in custom mode', async () => {
  const r = await adminReveal(ME({ configWrite: true, customLane: true }));
  assert.strictEqual(r.pill.style.display, 'flex');
  assert.strictEqual(r.pill.hidden, false);
  assert.strictEqual(r.mig.style.display, 'block');
  assert.strictEqual(r.mig.hidden, false);
  assert.strictEqual(r.card.style.display, 'none', 'the reset card is not revealed by the lane grant alone');
  r.ex.syncCustomMaCard(true);
  assert.strictEqual(r.card.style.display, 'none', 'demo mode: hidden');
  r.ex.syncCustomMaCard(false);
  assert.strictEqual(r.card.style.display, 'block', 'custom mode: visible');
});

test('D-14-08 (c) vm admin.js: an absent map (demo-open) reveals the controls as today', async () => {
  const r = await adminReveal(ME_OPEN);
  assert.strictEqual(r.pill.style.display, 'flex');
  assert.strictEqual(r.mig.style.display, 'block');
  r.ex.syncCustomMaCard(false);
  assert.strictEqual(r.card.style.display, 'block');
  r.ex.syncCustomMaCard(true);
  assert.strictEqual(r.card.style.display, 'none');
});

/** Runs a `x.addEventListener('<ev>', ...)` handler block from admin.js against recorded globals. */
function handlerRun(win, opening, globalsFor) {
  const fetchCalls = [];
  const fetchImpl = (url, init) => {
    fetchCalls.push({ url: String(url), method: (init && init.method) || 'GET' });
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ demoMode: true, success: true }) });
  };
  let handler = null;
  const target = { addEventListener: (ev, cb) => { handler = cb; } };
  const varName = opening.split('.')[0];
  const sandbox = Object.assign({
    console, Promise, setTimeout, clearTimeout, window: win, fetch: fetchImpl,
    confirm: () => true, alert() {},
    setInterval: () => 0, clearInterval() {},
    document: { getElementById: () => fakeEl({ value: 'x' }), createElement: () => fakeEl(), querySelector: () => null },
    [varName]: target,
  }, globalsFor || {});
  vm.createContext(sandbox);
  vm.runInContext(extractBlock(ADMIN_SRC, opening) + ');', sandbox);
  assert.strictEqual(typeof handler, 'function', `${opening} registered a handler`);
  return { fire: (ev) => handler(ev || { preventDefault() {} }), fetchCalls };
}

const HANDLERS = [
  { name: 'the DEMO/CUSTOM switcher click', opening: "switcherContainer.addEventListener('click'", url: '/api/settings', globals: {} },
  { name: 'the reset custom M&A click', opening: "btnResetCustomMa.addEventListener('click'", url: '/api/settings/new-ma', globals: {} },
  {
    name: 'the DB-migration submit',
    opening: "dbMigrationForm.addEventListener('submit'",
    url: '/api/admin/migrate-db',
    globals: {
      migProviderSelect: fakeEl({ value: 'azure' }),
      btnMigrateDatabase: fakeEl(),
      migProgressPanel: fakeEl(), migProgressFill: fakeEl(), migProgressChecklist: fakeEl(),
    },
  },
];

test('D-14-08 (c) vm admin.js: with customLane refused the three handlers issue no request', async () => {
  for (const meBody of [ME({ configWrite: true, customLane: false }), ME({ configWrite: false, customLane: false })]) {
    const win = await bootWindow(meBody);
    for (const h of HANDLERS) {
      const run = handlerRun(win, h.opening, h.globals);
      run.fire();
      await new Promise((r) => setImmediate(r));
      assert.deepStrictEqual(run.fetchCalls, [], `${h.name}: no fetch`);
    }
  }
});

test('D-14-08 (c) vm admin.js: positive control - with customLane + configWrite each handler does issue its request', async () => {
  const win = await bootWindow(ME({ configWrite: true, customLane: true }));
  for (const h of HANDLERS) {
    const run = handlerRun(win, h.opening, h.globals);
    run.fire();
    await new Promise((r) => setImmediate(r));
    assert.ok(run.fetchCalls.some((c) => c.url === h.url), `${h.name}: fetch ${h.url} (saw ${JSON.stringify(run.fetchCalls)})`);
  }
});

test('D-14-08 (c) source: the customLane guard sits beside (never in place of) the configWrite guard, before each fetch', () => {
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  const body = (opening) => stripComments(extractBlock(ADMIN_SRC, opening));
  for (const [opening, needle] of [
    ["switcherContainer.addEventListener('click'", 'body: JSON.stringify({ demoMode: nextDemoMode })'],
    ["btnResetCustomMa.addEventListener('click'", "fetch('/api/settings/new-ma'"],
    ["dbMigrationForm.addEventListener('submit'", "fetch('/api/admin/migrate-db'"],
  ]) {
    const b = body(opening);
    const at = b.indexOf(needle);
    assert.ok(at > 0, `${needle} inside ${opening}`);
    const before = b.slice(0, at);
    assert.ok(before.includes("window.maCan('customLane')"), `${opening}: customLane guard`);
    assert.ok(before.includes("window.maCan('configWrite')"), `${opening}: configWrite guard kept`);
  }
});

// ----------------------------------------------------------------------- pmo.js
test('D-14-08 (c) vm+source pmo.js: the pill is revealed only on customLane AND configWrite, and its click never posts without customLane', async () => {
  const run = async (meBody) => {
    const win = await bootWindow(meBody);
    const pill = fakeEl({ id: 'demo-mode-switcher-container', style: { display: 'none' }, hidden: true });
    pill.setAttribute('data-custom-lane-only', 'flex');
    const ex = vmLoad(PMO_SRC, ['function revealCustomLaneControls('], {
      window: win,
      switcherContainer: pill,
      canReady: (k) => (typeof win.maCanReady === 'function' ? win.maCanReady(k) : Promise.resolve(true)),
      canNow: (k) => typeof win.maCan !== 'function' || win.maCan(k),
    }, ['revealCustomLaneControls']);
    await ex.revealCustomLaneControls();
    return pill;
  };
  for (const [meBody, shown] of [
    [ME({ configWrite: true, customLane: true }), true],
    [ME({ configWrite: true, customLane: false }), false],
    [ME({ configWrite: false, customLane: true }), false],
    [ME_OPEN, true],
  ]) {
    const pill = await run(meBody);
    assert.strictEqual(pill.style.display, shown ? 'flex' : 'none', JSON.stringify(meBody.access || 'open'));
    assert.strictEqual(pill.hidden, !shown);
  }
  const at = PMO_SRC.indexOf("switcherContainer.addEventListener('click'");
  assert.ok(at > 0);
  const handler = PMO_SRC.slice(at, PMO_SRC.indexOf('body: JSON.stringify({ demoMode: nextDemoMode })', at));
  assert.ok(handler.includes("canNow('customLane')"), 'customLane guard in the click handler');
  assert.ok(handler.includes("canNow('configWrite')"), 'configWrite guard kept');
});
