'use strict';
// SAFE-04 / plan 14-01 (PD-8): boot the REAL app (`require('./server.js')`) in a
// child process, on loopback, against isolated temp MA_* paths, seeded with two
// real-deal workspaces and a set of bound sessions, so a test can drive the deal
// FILE routes over HTTP exactly as a browser would (cookie session, resolver
// bind, role gate, handler).
//
//   const s = await startFilesServer({ dir, mode: 'real' | 'dev', env: { MA_X: 'y' } });
//   s.base, s.port, s.tokens, s.dealIds, s.dataDir, s.dealsDir
//   await s.request('/api/files/communications/comm_x.html', { token: 'il', headers: {...} })
//   s.stop()
//
// Seeded (the deal-fixture path, test/helpers/deal-fixture.js):
//   deal A  members: il (hrbp), il2 (hrbp), pmo (pmo), emp (employee)
//   deal B  members: il2 (hrbp)
//   admin   an admin account (admin is a member of every deal)
// Sessions (cookie tokens): il, pmo, emp and adminA are bound to deal A; il2 is
// bound to deal B (it is ALSO a member of A); admin is UNBOUND.
//
// `real` boots MA_MODE=real + MA_DATA_DIR=<dir>/real-data (deals under
// <dataDir>/deals); `dev` copies the committed control/demo databases into
// <dir> and points every MA_* path there (deals under <dir>/deals). The
// isolation guard (D-12-06) stays active because NODE_TEST_CONTEXT is inherited,
// so a missing override fails loudly instead of touching the committed data/.
//
// request() uses node:http with the EXACT path bytes (no WHATWG URL
// normalisation, so `%2e%2e%2f` and `..%5c` reach the server unchanged) and
// sends `Accept-Encoding: identity` by default: the app-wide compression()
// middleware would otherwise gzip a text/html reply above its threshold, add
// Content-Encoding/Vary and drop Content-Length (plan 14-01 W-6).

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { seedDevDir } = require('./egress-server');

const REPO = path.join(__dirname, '..', '..');
const DEAL_A = 'deal_filesa';
const DEAL_B = 'deal_filesb';

const CHILD_SCRIPT = `
  const app = require('./server.js');
  const store = require('./db/store.js');
  const dbFiles = require('./db/dbFiles.js');
  const sessionsDb = require('./db/sessions.js');
  const { ensureUser } = require('./test/helpers/seed-identity.js');
  const { createDealFixture } = require('./test/helpers/deal-fixture.js');
  const rt = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);
  const ctl = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
  const fixA = createDealFixture({ controlConn: ctl, runtimeConn: rt, dealId: ${JSON.stringify(DEAL_A)}, members: [
    { username: 'files-il', role: 'hrbp' },
    { username: 'files-il2', role: 'hrbp' },
    { username: 'files-pmo', role: 'pmo' },
    { username: 'files-emp', role: 'employee' },
  ] });
  const fixB = createDealFixture({ controlConn: ctl, runtimeConn: rt, dealId: ${JSON.stringify(DEAL_B)}, members: [
    { username: 'files-il2', role: 'hrbp' },
  ] });
  ensureUser(ctl, { username: 'files-admin', role: 'admin' });
  const adminA = sessionsDb.createSession(rt, { username: 'files-admin', role: 'admin', ttlMs: 12 * 3600000 });
  sessionsDb.bindSessionDeal(rt, adminA, ${JSON.stringify(DEAL_A)});
  const admin = sessionsDb.createSession(rt, { username: 'files-admin', role: 'admin', ttlMs: 12 * 3600000 });
  const tokens = {
    il: fixA.tokens['files-il'],
    pmo: fixA.tokens['files-pmo'],
    emp: fixA.tokens['files-emp'],
    il2: fixB.tokens['files-il2'],
    adminA,
    admin,
  };
  const server = app.listen(0, '127.0.0.1', () => {
    process.stdout.write('\\nFILES_READY ' + JSON.stringify({ port: server.address().port, tokens }) + '\\n');
  });
`;

function cleanEnv(extra) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('MA_') || key === 'DEMO_OPEN' || key === 'ADMIN_TOKEN') delete env[key];
  }
  return { ...env, ...extra };
}

function rawRequest(port, method, p, headers, bodyBuf) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString('utf8');
        let body = text;
        try { body = JSON.parse(text); } catch (e) { /* keep text */ }
        resolve({ status: res.statusCode, headers: res.headers, rawHeaders: res.rawHeaders, buffer, text, body });
      });
    });
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function startFilesServer({ dir, mode, env: extraEnv, timeoutMs } = {}) {
  if (!dir) throw new Error('startFilesServer: `dir` (a fresh temp directory) is required');
  const real = mode === 'real';
  let env;
  let dataDir;
  if (real) {
    dataDir = path.join(dir, 'real-data');
    env = { MA_MODE: 'real', MA_DATA_DIR: dataDir };
  } else {
    if (!fs.existsSync(path.join(dir, 'demo.db'))) seedDevDir(dir);
    dataDir = dir;
    env = {
      MA_CONTROL_DB_PATH: path.join(dir, 'control.db'),
      MA_RUNTIME_DB_PATH: path.join(dir, 'runtime.db'),
      MA_DEMO_DB_PATH: path.join(dir, 'demo.db'),
      MA_AUDIT_DB_PATH: path.join(dir, 'audit.db'),
      MA_DEALS_DIR: path.join(dir, 'deals'),
      MA_SLIDES_UPLOAD_DIR: path.join(dir, 'slides'),
    };
  }
  const dealsDir = path.join(dataDir, 'deals');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', CHILD_SCRIPT], {
      cwd: REPO, env: cleanEnv({ ...env, ...(extraEnv || {}) }), stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`deal-files server did not start\n${stdout}\n${stderr}`));
    }, timeoutMs || 90000);
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('exit', (code) => {
      if (!/FILES_READY/.test(stdout)) {
        clearTimeout(timer);
        reject(new Error(`deal-files server exited ${code} before ready\n${stdout}\n${stderr}`));
      }
    });
    child.stdout.on('data', (d) => {
      stdout += d;
      const m = /FILES_READY (.*)\n/.exec(stdout);
      if (!m) return;
      clearTimeout(timer);
      const { port, tokens } = JSON.parse(m[1]);
      const base = `http://127.0.0.1:${port}`;
      resolve({
        base, port, tokens, child, dataDir, dealsDir,
        dealIds: { A: DEAL_A, B: DEAL_B },
        usernames: { il: 'files-il', il2: 'files-il2', pmo: 'files-pmo', emp: 'files-emp', admin: 'files-admin' },
        /** opts: { token: 'il'|'il2'|'pmo'|'emp'|'adminA'|'admin', method, body (JSON-encoded), headers } */
        request(p, opts = {}) {
          const headers = { 'Accept-Encoding': 'identity', ...(opts.headers || {}) };
          if (opts.token) headers.Cookie = `ma_session=${tokens[opts.token]}`;
          let bodyBuf = null;
          if (opts.body !== undefined) {
            bodyBuf = Buffer.from(JSON.stringify(opts.body), 'utf8');
            headers['Content-Type'] = 'application/json';
            headers['Content-Length'] = bodyBuf.length;
          }
          return rawRequest(port, opts.method || 'GET', p, headers, bodyBuf);
        },
        stop() {
          return new Promise((r) => {
            if (child.exitCode !== null) return r();
            child.once('exit', () => r());
            child.kill('SIGTERM');
            setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* gone */ } }, 5000).unref();
          });
        },
      });
    });
  });
}

/** Every regular file under `base`, sorted, skipping top-level directories named in `exclude`. */
function walkFiles(base, exclude) {
  const skip = new Set(exclude || []);
  const files = [];
  (function walk(dir, top) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (top && skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, false);
      else if (e.isFile()) files.push(p);
    }
  }(base, true));
  return files;
}

/**
 * sha256 over every file under `root` (default <repo>/public): each sorted
 * relative path (forward slashes) + the sha256 of its bytes. Equal before and
 * after a run proves nothing was written, removed or changed in the static tree.
 *
 * `opts.exclude`: top-level directory names left out of the hash. A suite that
 * runs in the parallel full `node --test` passes the two LEGACY writable lanes
 * (`sent_emails`, `uploads`): other suites legitimately write those at the same
 * moment, so a whole-tree hash there would measure THEIR writes, not this run's.
 * Those two lanes are covered by publicTreeContains() instead.
 */
function publicTreeHash(root, opts) {
  const base = root || path.join(REPO, 'public');
  const h = crypto.createHash('sha256');
  for (const f of walkFiles(base, opts && opts.exclude)) {
    const rel = path.relative(base, f).split(path.sep).join('/');
    h.update(rel);
    h.update('\0');
    h.update(crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'));
    h.update('\n');
  }
  return h.digest('hex');
}

/**
 * Relative paths of every file under `root` (default <repo>/public) whose bytes
 * contain `needle` - a per-run marker string. Concurrent writers cannot make this
 * a false positive: only a file carrying THIS run's marker can match.
 */
function publicTreeContains(needle, root) {
  const base = root || path.join(REPO, 'public');
  const want = Buffer.from(String(needle), 'utf8');
  const hits = [];
  for (const f of walkFiles(base)) {
    let buf;
    try { buf = fs.readFileSync(f); } catch (e) { continue; } // removed by a concurrent suite
    if (buf.includes(want)) hits.push(path.relative(base, f).split(path.sep).join('/'));
  }
  return hits;
}

module.exports = { startFilesServer, publicTreeHash, publicTreeContains, rawRequest, DEAL_A, DEAL_B };
