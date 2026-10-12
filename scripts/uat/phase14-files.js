// Phase 14 (Deal Files, Limits & Legacy Hazards) browser proof runner - plan 14-02
// (D-14-02, D-14-03; the Phase 13 runner pattern, PD-11).
//
// Drives REAL Chromium against ISOLATED child servers, one per "lane". Scenario
// modules in scripts/uat/phase14-scenarios/*.js plug in WITHOUT editing this file
// (plan 14-10 adds its scenarios the same way). This is a developer / release-gate
// tool: it is export-ignored with the rest of scripts/uat and adds no dependency
// (Playwright is resolved from the host, never installed here).
//
// Why a separate runner (13/PD-23 precedent): older runners are never edited. This
// one copies scripts/uat/phase13-xss.js's approach (lanes, real-lane bootstrap,
// fixture creation through the admin APIs, sha256 guard, ctx API, exit codes).
//
// Lanes (what the child server is):
//   real       MA_MODE=real, MA_DATA_DIR = empty temp dir, first admin from
//              scripts/bootstrap-admin.js (generated password, rotated through the
//              real change-password route). Files live in the per-deal store.
//   dev        no MA_MODE; MA_*_PATH point at temp COPIES of the committed
//              demo/control databases (login required, published demo accounts).
//   demo-open  dev plus DEMO_OPEN=1 (anonymous showcase visitor) and a generated
//              ADMIN_TOKEN on this child only (runner-side reads).
//
// dev and demo-open children get a temp MA_DEMO_SENT_EMAILS_DIR and a temp
// MA_DEMO_MEDIA_DIR (plus a temp MA_SLIDES_UPLOAD_DIR), so no scenario ever writes
// into the repository's public/ tree.
//
// Guards around the WHOLE run: sha256 of the committed data/demo.db* and
// data/control.db* (main files exact; -wal absent == empty; -shm ignored); the
// public/ tree hash (the plan 14-01 publicTreeHash() algorithm: sorted relative
// path + sha256 of the bytes) around EVERY real-lane child; and
// `git status --porcelain -- data public` before == after. Any change is a FAIL.
// POST /api/settings/new-ma is never called (it deletes tracked
// public/sent_emails/*).
//
// A scenario module exports `{ name: async (ctx) => {} }` plus optional metadata
// (keys starting `__` are metadata):
//   __lanes: ['real', ...]              lanes for every scenario of the module
//   __lanes: { name: ['real', ...] }    lanes per scenario (the Phase 13 shape)
// default: ['dev'].
//
// ctx API (what a scenario receives):
//   lane, base, outDir, tmp, dataDir, browser, repoRoot
//   fixture()   real/dev: { lane, dealId (A), dealA, dealB,
//                 users: { admin, il, il2, pmo, emp } each { username, role, cookie } }
//               deal A members {il, il2, pmo, emp}; deal B members {il2};
//               il, pmo, emp, admin sessions are bound to A, il2 to B.
//               demo-open: users are anonymous (cookie null) except admin.
//   api(cookie, method, path, body, headers) -> { status, json, text, headers }
//   newPage({ cookies, width, height }) -> page with page.reqLog (every request of
//               the context incl. popups: { method, url, type, frame, status,
//               failed }, plus non-enumerable .req / .res Playwright objects so a
//               scenario can `await entry.req.allHeaders()`)
//   check(name, cond, detail) / pass / fail, shot(page, name), publicHash(),
//   gitShow(spec) -> Buffer (a committed blob), say(line), sleep(ms),
//   viewports { desktop, phone }
//
// Usage (BOTH env vars are exported by every invocation; a missing path is a
// STOP-and-report, never a skip or an install):
//   PLAYWRIGHT_PATH=/path/to/node_modules/playwright \
//   AXE_CORE_PATH=/path/to/node_modules/axe-core \
//     node scripts/uat/phase14-files.js [--scenario name]... [--lane name]...
//       [--out dir] [--headed] [--csp-mode enforce|report-only]
//
// `--csp-mode` is passed to the child as CSP_MODE only when given; unset = the
// product default (enforce since plan 13-13).
//
// Exit codes: 0 every check PASS, 1 any FAIL, 2 Playwright not resolvable.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const REPO_ROOT = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(REPO_ROOT, 'data');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const DEFAULT_SCENARIO_DIR = path.join(__dirname, 'phase14-scenarios');
const DEFAULT_OUT = path.join(REPO_ROOT, '.planning', 'phases', '14-deal-files-limits-legacy-hazards', 'evidence');

const LANES = ['real', 'dev', 'demo-open'];
const VIEWPORT_DESKTOP = { width: 1440, height: 900 };
const VIEWPORT_PHONE = { width: 390, height: 844 };
const MIN_FREE_BYTES = 512 * 1024 * 1024;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- argv
function parseArgs(argv) {
  const out = {
    scenarios: [], lanes: [], outDir: null, headed: false, cspMode: null, scenarioDir: null,
    chromium: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--chromium') out.chromium = argv[++i];
    else if (a === '--scenario') out.scenarios.push(argv[++i]);
    else if (a === '--lane') out.lanes.push(argv[++i]);
    else if (a === '--out') out.outDir = argv[++i];
    else if (a === '--csp-mode') out.cspMode = argv[++i];
    else if (a === '--scenario-dir') out.scenarioDir = argv[++i];
    else if (a === '--headed') out.headed = true;
  }
  return out;
}

// ---------------------------------------------------------------- playwright
// PLAYWRIGHT_PATH (a `playwright` OR `playwright-core` package directory - both
// expose `chromium`), then the same host search scripts/smoke/run.js performs.
// PLAYWRIGHT_CHROMIUM_EXECUTABLE (or --chromium) names a Chromium binary when the
// package's own browser revision is not in the host cache; neither extra is needed
// when the package's cached Chromium matches. Nothing is installed.
function resolvePlaywright() {
  const verify = (dir) => typeof require(dir).chromium === 'object';
  const envDir = process.env.PLAYWRIGHT_PATH;
  if (envDir) {
    const dir = path.resolve(envDir);
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if ((pkg.name === 'playwright' || pkg.name === 'playwright-core') && verify(dir)) {
        return { dir, version: pkg.name + '@' + (pkg.version || 'unknown'), source: 'PLAYWRIGHT_PATH' };
      }
    } catch (e) { /* fall through to the host search */ }
  }
  const { resolveTool } = require(path.join(REPO_ROOT, 'scripts', 'smoke', 'run.js'));
  const found = resolveTool('playwright', { verify });
  return found ? { dir: found.dir, version: 'playwright@' + found.version, source: found.source } : null;
}

// ---------------------------------------------------------------- utils
function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function hashCommittedData() {
  const out = {};
  ['demo.db', 'control.db'].forEach((n) => {
    const main = path.join(DATA_DIR, n);
    out[n] = fs.existsSync(main) ? sha256File(main) : 'absent';
    const wal = path.join(DATA_DIR, n + '-wal');
    out[n + '-wal'] = (fs.existsSync(wal) && fs.statSync(wal).size > 0) ? sha256File(wal) : 'absent-or-empty';
  });
  return out;
}

// The plan 14-01 publicTreeHash() algorithm (test/helpers/deal-files-server.js):
// every regular file under public/, sorted by path, `rel \0 sha256(bytes) \n`.
function publicTreeHash() {
  const files = [];
  (function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) files.push(p);
    }
  }(PUBLIC_DIR));
  const h = crypto.createHash('sha256');
  for (const f of files) {
    h.update(path.relative(PUBLIC_DIR, f).split(path.sep).join('/'));
    h.update('\0');
    h.update(sha256File(f));
    h.update('\n');
  }
  return h.digest('hex');
}

function gitStatusGuarded() {
  const r = spawnSync('git', ['status', '--porcelain', '--', 'data', 'public'], { cwd: REPO_ROOT, encoding: 'utf8' });
  return (r.stdout || '').trim();
}

// A committed blob's bytes: `git show <spec>` (e.g. HEAD:public/sent_emails/x.html).
function gitShow(spec) {
  const r = spawnSync('git', ['show', spec], { cwd: REPO_ROOT, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('git show ' + spec + ' failed: ' + String(r.stderr).slice(0, 200));
  return r.stdout;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function randomSecret(len) {
  return crypto.randomBytes(Math.ceil(len * 0.75) + 2).toString('base64url').slice(0, len);
}

// Generated passwords must never reach the log.
const secrets = [];
function redact(s) {
  let out = String(s);
  secrets.forEach((x) => { if (x) out = out.split(x).join('<redacted>'); });
  return out;
}

// ---------------------------------------------------------------- results
const results = [];
function say(line) { console.log(redact(line)); }
function record(scenario, step, status, detail) {
  const row = { scenario, step, status, detail: detail === undefined ? '' : detail };
  results.push(row);
  const d = row.detail === '' || row.detail === null ? '' : ' :: ' + (typeof row.detail === 'string' ? row.detail : JSON.stringify(row.detail));
  say(`[${scenario}] ${status} - ${step}${d}`);
}

// ---------------------------------------------------------------- lane setup
function copyWithSidecars(srcDir, destDir, names) {
  names.forEach((n) => {
    ['', '-wal'].forEach((suffix) => {
      const src = path.join(srcDir, n + suffix);
      if (fs.existsSync(src) && fs.statSync(src).size > 0) fs.copyFileSync(src, path.join(destDir, n + suffix));
    });
  });
}

function baseEnv() {
  const env = Object.assign({}, process.env);
  Object.keys(env).forEach((k) => { if (k.indexOf('MA_') === 0) delete env[k]; });
  ['DEMO_OPEN', 'ADMIN_TOKEN', 'ENABLE_HSTS', 'TRUST_PROXY', 'PUBLIC_BASE_URL', 'PORTAL_AUTH', 'CSP_MODE',
    'NODE_TEST_CONTEXT'].forEach((k) => { delete env[k]; });
  return env;
}

// Builds { env, dataDir, sentEmailsDir, mediaDir, slidesDir } for a lane. `tmp` is a fresh runner-owned dir.
function prepareLane(lane, tmp, cspMode) {
  const env = baseEnv();
  if (cspMode) env.CSP_MODE = cspMode;
  let dataDir;
  let sentEmailsDir = null;
  let mediaDir = null;
  if (lane === 'real') {
    dataDir = path.join(tmp, 'real-data');
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    env.MA_MODE = 'real';
    env.MA_DATA_DIR = dataDir;
  } else {
    dataDir = path.join(tmp, 'data');
    fs.mkdirSync(path.join(dataDir, 'deals'), { recursive: true });
    copyWithSidecars(DATA_DIR, dataDir, ['demo.db', 'control.db']);
    env.MA_DEMO_DB_PATH = path.join(dataDir, 'demo.db');
    env.MA_CONTROL_DB_PATH = path.join(dataDir, 'control.db');
    env.MA_RUNTIME_DB_PATH = path.join(dataDir, 'runtime.db');
    env.MA_AUDIT_DB_PATH = path.join(dataDir, 'audit.db');
    env.MA_DEALS_DIR = path.join(dataDir, 'deals');
    // The demo lane's file directories live in the runner's temp dir, never in
    // the repository's public/ tree (PD-11).
    sentEmailsDir = path.join(tmp, 'demo-sent-emails');
    mediaDir = path.join(tmp, 'demo-media');
    fs.mkdirSync(sentEmailsDir, { recursive: true });
    fs.mkdirSync(mediaDir, { recursive: true });
    env.MA_DEMO_SENT_EMAILS_DIR = sentEmailsDir;
    env.MA_DEMO_MEDIA_DIR = mediaDir;
    if (lane === 'demo-open') {
      env.DEMO_OPEN = '1';
      // Open mode skips the session gate, so the inline admin-only routes answer
      // 403 to everyone; the runner reads admin-only data with a generated
      // X-Admin-Token on this child only.
      env.ADMIN_TOKEN = randomSecret(24);
      secrets.push(env.ADMIN_TOKEN);
    }
  }
  const slidesDir = path.join(tmp, 'slides');
  fs.mkdirSync(slidesDir, { recursive: true });
  env.MA_SLIDES_UPLOAD_DIR = slidesDir;
  return { env, dataDir, sentEmailsDir, mediaDir, slidesDir };
}

// ---------------------------------------------------------------- server
async function startServer(port, env) {
  const childEnv = Object.assign({}, env, { PORT: String(port) });
  const child = spawn(process.execPath, ['server.js'], { cwd: REPO_ROOT, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  child.stdout.on('data', () => { /* drained */ });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('server exited early: ' + stderr.slice(0, 600));
    try {
      const res = await fetch(base + '/api/auth/mode');
      if (res.status === 200) return { child, base, getStderr: () => stderr };
    } catch (e) { /* not up yet */ }
    await sleep(150);
  }
  child.kill('SIGKILL');
  throw new Error('server did not become ready within 60s: ' + stderr.slice(0, 600));
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((resolve) => {
    const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* gone */ } }, 4000);
    child.once('exit', () => { clearTimeout(t); resolve(); });
    try { child.kill('SIGTERM'); } catch (e) { clearTimeout(t); resolve(); }
  });
}

// ---------------------------------------------------------------- api client
function makeApi(base) {
  async function raw(cookie, method, urlPath, body, extraHeaders) {
    const res = await fetch(base + urlPath, {
      method,
      headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}, extraHeaders || {}),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let json = null;
    let text = '';
    try { text = await res.text(); json = JSON.parse(text); } catch (e) { /* non-JSON body */ }
    return { status: res.status, json, text, headers: res.headers };
  }
  function cookieOf(headers) {
    const m = /ma_session=([^;]+)/.exec(headers.get('set-cookie') || '');
    return m ? 'ma_session=' + m[1] : null;
  }
  // The login throttle is 8/min per IP: on a 429 wait and retry (up to ~100 s).
  async function loginFull(username, password) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const r = await raw(null, 'POST', '/api/auth/login', { username, password });
      if (r.status === 429) { await sleep(10000); continue; }
      if (r.status !== 200) throw new Error(`login failed for ${username}: ${r.status}`);
      const cookie = cookieOf(r.headers);
      if (!cookie) throw new Error('login returned no ma_session cookie for ' + username);
      return { cookie, user: r.json.user, mustChangePassword: r.json.mustChangePassword === true };
    }
    throw new Error('login throttled for ' + username + ' (429 after retries)');
  }
  return { api: raw, loginFull, cookieOf };
}

// The published demo password is read from the shipped login.js (its single
// client-side home), never hard-coded here.
function publishedDemoPassword() {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'public', 'js', 'login.js'), 'utf8');
  const m = /var\s+DEMO_PASSWORD\s*=\s*'([^']+)'/.exec(src);
  if (!m) throw new Error('could not read DEMO_PASSWORD from public/js/login.js');
  return m[1];
}

// ---------------------------------------------------------------- lane run
async function runLane(lane, scenarioNames, registry, args, outDir, browser) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'phase14-files-' + lane + '-'));
  const laneTag = 'lane:' + lane;
  let server = null;
  const contexts = [];
  let publicBefore = null;
  try {
    const { env, dataDir, sentEmailsDir, mediaDir, slidesDir } = prepareLane(lane, tmp, args.cspMode);
    if (lane === 'real') publicBefore = publicTreeHash();
    const port = await freePort();
    server = await startServer(port, env);
    const { base } = server;
    const { api, loginFull, cookieOf } = makeApi(base);
    const mode = await api(null, 'GET', '/api/auth/mode');
    record(laneTag, `server booted (CSP_MODE=${env.CSP_MODE || 'product default'}), /api/auth/mode answers`,
      mode.status === 200 ? 'PASS' : 'FAIL', mode.json);

    // --- accounts -------------------------------------------------------
    const sessions = new Map(); // memoised logins: key -> cookie
    let adminPassword = null;
    if (lane === 'real') {
      adminPassword = randomSecret(20);
      secrets.push(adminPassword);
      const bs = spawnSync(process.execPath, ['scripts/bootstrap-admin.js'], {
        cwd: REPO_ROOT, env: Object.assign({}, env, { MA_BOOTSTRAP_PASSWORD: adminPassword }), encoding: 'utf8',
      });
      record(laneTag, 'bootstrap-admin created the first admin', bs.status === 0 ? 'PASS' : 'FAIL',
        bs.status === 0 ? '' : { status: bs.status, stderr: redact(String(bs.stderr)).slice(0, 300) });
    }

    // The bootstrap admin: forced rotation once per lane (real); the published
    // demo account (dev / demo-open, whose /api/admin/* is closed to an anonymous
    // visitor even in open mode).
    async function adminCookie() {
      if (sessions.has('admin')) return sessions.get('admin');
      let cookie = null;
      if (lane === 'real') {
        const first = await loginFull('admin', adminPassword);
        const next = 'Rot-' + randomSecret(20);
        secrets.push(next);
        const ch = await api(first.cookie, 'POST', '/api/auth/change-password', { currentPassword: adminPassword, newPassword: next });
        if (ch.status !== 200) throw new Error('admin forced rotation failed: ' + ch.status);
        cookie = cookieOf(ch.headers) || first.cookie;
      } else {
        cookie = (await loginFull('admin', publishedDemoPassword())).cookie;
      }
      sessions.set('admin', cookie);
      return cookie;
    }

    // Creates an account through the admin API, completes the forced rotation,
    // returns its cookie. Password never logged.
    async function createAccount(key, username, name, role) {
      const admin = await adminCookie();
      const created = await api(admin, 'POST', '/api/admin/users', { username, name, role });
      if (created.status !== 201 || !created.json || !created.json.tempPassword) {
        throw new Error(`account create failed for ${username}: ${created.status}`);
      }
      secrets.push(created.json.tempPassword);
      const first = await loginFull(username, created.json.tempPassword);
      const next = 'Rot-' + randomSecret(20);
      secrets.push(next);
      const ch = await api(first.cookie, 'POST', '/api/auth/change-password', { currentPassword: created.json.tempPassword, newPassword: next });
      if (ch.status !== 200) throw new Error(`forced rotation failed for ${username}: ${ch.status}`);
      const cookie = cookieOf(ch.headers) || first.cookie;
      sessions.set(key, cookie);
      return cookie;
    }

    async function createDeal(admin, name, members) {
      const deal = await api(admin, 'POST', '/api/deals', { name, targetCompany: 'Synthetic Proof Target Co', members });
      if (deal.status !== 200 || !deal.json || !deal.json.deal || !deal.json.deal.id) {
        throw new Error(`deal create failed (${name}): ${deal.status}`);
      }
      return deal.json.deal.id;
    }

    // One fixture per lane server, shared by every scenario (sequential).
    //   real / dev: accounts il, il2 (hrbp), pmo, emp created through the admin
    //               API; deal A {il, il2, pmo, emp}; deal B {il2}; il / pmo / emp /
    //               admin bound to A, il2 bound to B (its session carries B even
    //               though il2 is also a member of A).
    //   demo-open:  the anonymous showcase visitor stands in for every user (the
    //               admin session is only for admin-only reads).
    let fixturePromise = null;
    function fixture() {
      if (fixturePromise) return fixturePromise;
      fixturePromise = (async () => {
        const f = { lane, users: {}, dealId: null, dealA: null, dealB: null };
        if (lane === 'demo-open') {
          const anon = { username: null, role: 'anonymous', cookie: null };
          f.users = { admin: { username: 'admin', role: 'admin', cookie: await adminCookie() }, il: anon, il2: anon, pmo: anon, emp: anon };
          return f;
        }
        const admin = await adminCookie();
        const names = {
          il: ['p14.il', 'Phase Fourteen Integration Lead', 'hrbp'],
          il2: ['p14.il2', 'Phase Fourteen Second Lead', 'hrbp'],
          pmo: ['p14.pmo', 'Phase Fourteen Workstream Lead', 'pmo'],
          emp: ['p14.emp', 'Phase Fourteen Employee', 'employee'],
        };
        for (const key of Object.keys(names)) {
          const n = names[key];
          f.users[key] = { username: n[0], role: n[2], cookie: await createAccount(key, n[0], n[1], n[2]) };
        }
        f.users.admin = { username: 'admin', role: 'admin', cookie: admin };
        f.dealA = await createDeal(admin, 'Phase 14 proof deal A', [names.il[0], names.il2[0], names.pmo[0], names.emp[0]]);
        f.dealB = await createDeal(admin, 'Phase 14 proof deal B', [names.il2[0]]);
        f.dealId = f.dealA;
        const binds = [['admin', f.dealA], ['il', f.dealA], ['pmo', f.dealA], ['emp', f.dealA], ['il2', f.dealB]];
        for (const [key, dealId] of binds) {
          const sel = await api(f.users[key].cookie, 'POST', '/api/deals/select', { dealId });
          if (sel.status !== 200) throw new Error(`deal select failed for ${f.users[key].username}: ${sel.status}`);
        }
        return f;
      })();
      return fixturePromise;
    }

    // --- pages ----------------------------------------------------------
    // Cookies are stored with the attributes the server's own Set-Cookie carries
    // (HttpOnly; SameSite=Strict; Path=/): Chromium then applies its real
    // same-site rules to every navigation, including a `target=_blank` popup.
    async function newPage(opts) {
      const o = opts || {};
      const viewport = { width: o.width || VIEWPORT_DESKTOP.width, height: o.height || VIEWPORT_DESKTOP.height };
      const context = await browser.newContext({ viewport, serviceWorkers: 'allow' });
      contexts.push(context);
      const cookies = (o.cookies || []).filter(Boolean).map((c) => {
        const m = /^([^=]+)=(.*)$/.exec(c);
        return { name: m[1], value: m[2], url: base, httpOnly: true, sameSite: 'Strict' };
      });
      if (cookies.length) await context.addCookies(cookies);
      const page = await context.newPage();
      page.pageErrors = [];
      page.dialogs = [];
      page.reqLog = []; // one entry per request of the WHOLE context (popups, frames, workers)
      page.on('pageerror', (e) => page.pageErrors.push(String(e && e.message ? e.message : e).slice(0, 240)));
      page.on('dialog', (d) => { page.dialogs.push({ type: d.type(), message: String(d.message()).slice(0, 80) }); d.dismiss().catch(() => {}); });
      const entries = new Map();
      context.on('request', (r) => {
        let type = '';
        let frame = '';
        try { type = r.resourceType(); } catch (e) { /* none */ }
        try { frame = r.frame() ? r.frame().url() : ''; } catch (e) { /* service worker / detached */ }
        const entry = { method: r.method(), url: r.url(), type, frame };
        Object.defineProperty(entry, 'req', { value: r, enumerable: false });
        entries.set(r, entry);
        page.reqLog.push(entry);
      });
      context.on('response', (res) => {
        const e = entries.get(res.request());
        if (e) {
          e.status = res.status();
          Object.defineProperty(e, 'res', { value: res, enumerable: false, configurable: true });
        }
      });
      context.on('requestfailed', (r) => {
        const e = entries.get(r);
        if (e) e.failed = (r.failure() && r.failure().errorText) || 'failed';
      });
      // Nothing may leave this host: any origin other than the app under test is
      // answered locally (an empty 204) and recorded in page.externalBlocked.
      page.externalBlocked = [];
      await context.route('**/*', (route) => {
        const u = route.request().url();
        if (/^(data|blob|about):/i.test(u)) return route.continue();
        let origin = '';
        try { origin = new URL(u).origin; } catch (e) { /* unparsable */ }
        if (origin === base) return route.continue();
        page.externalBlocked.push(u.slice(0, 120));
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
      });
      return page;
    }

    const settle = async (page, ms) => {
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => { /* polling pages never idle */ });
      await sleep(ms === undefined ? 600 : ms);
    };

    const shot = async (page, name, quality) => {
      const file = /\.[a-z]+$/i.test(name) ? name : name + '.jpg';
      const p = path.join(outDir, file);
      await page.screenshot({ path: p, type: 'jpeg', quality: quality || 60, fullPage: false });
      return p;
    };

    for (const name of scenarioNames) {
      const tag = name + '@' + lane;
      const ctx = {
        lane, base, outDir, tmp, dataDir, sentEmailsDir, mediaDir, slidesDir, browser, repoRoot: REPO_ROOT,
        cspMode: env.CSP_MODE || null,
        newPage, settle, shot, sleep, gitShow,
        api, loginFull, adminCookie, createAccount, fixture,
        publishedDemoPassword,
        publicHash: publicTreeHash,
        viewports: { desktop: VIEWPORT_DESKTOP, phone: VIEWPORT_PHONE },
        say: (line) => say(line),
        pass: (step, detail) => record(tag, step, 'PASS', detail),
        fail: (step, detail) => record(tag, step, 'FAIL', detail),
        check: (step, cond, detail) => record(tag, step, cond ? 'PASS' : 'FAIL', detail),
      };
      try {
        await registry[name].fn(ctx);
      } catch (e) {
        record(tag, 'scenario threw', 'FAIL', String(e && e.stack ? e.stack.split('\n').slice(0, 14).join(' | ') : e));
      }
    }
  } catch (e) {
    record(laneTag, 'lane failure', 'FAIL', String(e && e.message ? e.message : e));
  } finally {
    for (const c of contexts) { try { await c.close(); } catch (e) { /* ignore */ } }
    if (server) await stopServer(server.child);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    if (publicBefore !== null) {
      const publicAfter = publicTreeHash();
      record(laneTag, 'real-lane child left the public/ tree byte-identical (sha256 tree hash)',
        publicAfter === publicBefore ? 'PASS' : 'FAIL',
        publicAfter === publicBefore ? publicAfter.slice(0, 16) : { before: publicBefore, after: publicAfter });
    }
  }
}

// ---------------------------------------------------------------- main
(async () => {
  const args = parseArgs(process.argv.slice(2));
  if (args.cspMode !== null && !['report-only', 'enforce'].includes(args.cspMode)) {
    console.error('--csp-mode must be report-only or enforce');
    process.exit(2);
  }
  const pw = resolvePlaywright();
  if (!pw) {
    console.error('Playwright is not resolvable. Set PLAYWRIGHT_PATH to a playwright (or playwright-core) package directory and AXE_CORE_PATH to an axe-core directory; the runner never installs either.');
    process.exit(2);
  }
  const { chromium } = require(pw.dir);
  try {
    const s = fs.statfsSync(os.tmpdir());
    if (s.bavail * s.bsize < MIN_FREE_BYTES) {
      console.error('refusing to start: less than 512 MB free in ' + os.tmpdir());
      process.exit(2);
    }
  } catch (e) { /* cannot check - continue */ }

  const outDir = path.resolve(args.outDir || DEFAULT_OUT);
  fs.mkdirSync(outDir, { recursive: true });
  const scenarioDir = path.resolve(args.scenarioDir || DEFAULT_SCENARIO_DIR);
  say(`phase14-files: ${pw.version}; csp-mode=${args.cspMode || 'product default'}; evidence dir ${path.relative(REPO_ROOT, outDir) || '.'}`);

  // Auto-discovery: every *.js (not `_*.js`) in the scenario dir; function exports
  // are scenarios, keys starting `__` are metadata.
  const registry = {};
  if (fs.existsSync(scenarioDir)) {
    fs.readdirSync(scenarioDir).filter((n) => n.endsWith('.js') && n.charAt(0) !== '_').sort().forEach((n) => {
      const mod = require(path.join(scenarioDir, n));
      const meta = mod.__lanes;
      Object.keys(mod).forEach((name) => {
        if (name.indexOf('__') === 0 || typeof mod[name] !== 'function') return;
        let lanes = ['dev'];
        if (Array.isArray(meta)) lanes = meta;
        else if (meta && typeof meta === 'object' && Array.isArray(meta[name])) lanes = meta[name];
        registry[name] = { fn: mod[name], lanes, module: n };
      });
    });
  }
  const wanted = args.scenarios.length ? args.scenarios : Object.keys(registry);
  const unknown = wanted.filter((n) => !registry[n]);
  if (unknown.length) {
    console.error('unknown scenario(s): ' + unknown.join(', ') + ' (known: ' + Object.keys(registry).join(', ') + ')');
    process.exit(1);
  }
  const badLane = Object.keys(registry).reduce((acc, n) => acc.concat(registry[n].lanes.filter((l) => !LANES.includes(l))), []);
  if (badLane.length) {
    console.error('unknown lane(s) in scenario metadata: ' + badLane.join(', ') + ' (known: ' + LANES.join(', ') + ')');
    process.exit(1);
  }

  const dataBefore = hashCommittedData();
  const gitBefore = gitStatusGuarded();
  let browser = null;
  try {
    const launch = { headless: !args.headed };
    if (args.chromium) launch.executablePath = args.chromium;
    browser = await chromium.launch(launch);
    for (const lane of LANES) {
      if (args.lanes.length && !args.lanes.includes(lane)) continue;
      const names = wanted.filter((n) => registry[n].lanes.includes(lane));
      if (!names.length) continue;
      say(`\n=== lane ${lane}: ${names.join(', ')} ===`);
      await runLane(lane, names, registry, args, outDir, browser);
    }
  } catch (e) {
    record('setup', 'harness failure', 'FAIL', String(e && e.message ? e.message : e));
  } finally {
    if (browser) { try { await browser.close(); } catch (e) { /* ignore */ } }
    const dataAfter = hashCommittedData();
    const same = JSON.stringify(dataBefore) === JSON.stringify(dataAfter);
    record('data-integrity', 'committed data/demo.db and data/control.db (+ -wal) sha256 unchanged', same ? 'PASS' : 'FAIL',
      same ? Object.keys(dataBefore).length + ' value(s) identical' : { before: dataBefore, after: dataAfter });
    const gitAfter = gitStatusGuarded();
    record('data-integrity', '`git status --porcelain -- data public` unchanged', gitBefore === gitAfter ? 'PASS' : 'FAIL',
      gitBefore === gitAfter ? (gitAfter === '' ? 'clean' : gitAfter) : { before: gitBefore, after: gitAfter });
    const failed = results.filter((r) => r.status === 'FAIL').length;
    say(`\n${results.length - failed} PASS, ${failed} FAIL.`);
    // Let stdout drain and exit naturally; the timer is a backstop only.
    process.exitCode = failed ? 1 : 0;
    setTimeout(() => process.exit(process.exitCode), 3000).unref();
  }
})();
