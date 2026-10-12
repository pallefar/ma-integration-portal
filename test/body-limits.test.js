// SAFE-05 / D-14-07 (Phase 14, plan 14-06): per-route request-body limits from a
// measured default.
//
//   Task 1 (tracer)  the 2 MiB default on /api: an oversize body to a non-upload
//                    route answers the fixed 413 with no-store and no stack log;
//   Task 2           exactly three large-body routes, parsed at 16 MiB ONLY after
//                    authentication and authorization; the 415/400 mapping;
//   Task 3           the Translations Save-all and the org paste import are
//                    recomputed from a temp COPY of the committed demo.db and
//                    proven to sit under the default with headroom.
//
// Boots the real app in-process against an isolated temp control/runtime/demo/
// deals/audit set. The committed data/demo.db is only ever COPIED (fs.copyFileSync)
// before the app is required; it is never opened in place.
//
// node:test — run via `node --test test/body-limits.test.js`.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { listenLocal } = require('./helpers/listen-local');

const ROOT = path.join(__dirname, '..');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-body-limits-'));
fs.copyFileSync(path.join(ROOT, 'data', 'demo.db'), path.join(TMP_DIR, 'demo.db'));
process.env.MA_CONTROL_DB_PATH = path.join(TMP_DIR, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(TMP_DIR, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(TMP_DIR, 'demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(TMP_DIR, 'audit.db');
process.env.MA_DEALS_DIR = path.join(TMP_DIR, 'deals');
process.env.MA_SLIDES_UPLOAD_DIR = path.join(TMP_DIR, 'slides');
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'DEMO_OPEN', 'ADMIN_TOKEN']) delete process.env[key];

const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const { sessionAs } = require('./helpers/seed-identity.js');
const app = require('../server.js');

const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);

const MIB = 1024 * 1024;
const FIRST_CHUNK = 64 * 1024;
const TOO_LARGE_BODY = { error: 'This request is too large.', code: 'body-too-large' };

const COOKIES = {};
for (const role of ['admin', 'hrbp', 'pmo', 'employee']) {
  COOKIES[role] = 'ma_session=' + sessionAs(runtimeConn, controlConn, { username: `limits-${role}`, role });
}

let server;
let port;
test.before(async () => {
  server = await listenLocal(app);
  port = server.address().port;
});
test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

/** A syntactically valid JSON object body of EXACTLY `bytes` bytes. */
function jsonBodyOfSize(bytes, extra) {
  const head = Buffer.from('{' + (extra ? `${JSON.stringify(extra).slice(1, -1)},` : '') + '"pad":"');
  const tail = Buffer.from('"}');
  assert.ok(bytes > head.length + tail.length);
  return Buffer.concat([head, Buffer.alloc(bytes - head.length - tail.length, 0x61), tail]);
}

/** Full request with exact bytes; resolves { status, headers, text, json }. */
function request(method, urlPath, { cookie, type = 'application/json', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const h = { ...headers };
    if (type) h['content-type'] = type;
    if (cookie) h.cookie = cookie;
    if (body !== undefined) h['content-length'] = String(Buffer.byteLength(body));
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* not json */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** Run `fn` with console.error captured; returns { result, lines }. */
async function withConsoleErrorSpy(fn) {
  const original = console.error;
  const lines = [];
  console.error = (...args) => { lines.push(args.map((a) => String(a)).join(' ')); };
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = original;
  }
}

// ============================================================ Task 1 (tracer)

test('tracer: admin POST /api/i18n with a 2 MiB + 1 byte body -> fixed 413, no-store, no stack line', async () => {
  const { result: r, lines } = await withConsoleErrorSpy(
    () => request('POST', '/api/i18n', { cookie: COOKIES.admin, body: jsonBodyOfSize(2 * MIB + 1) })
  );
  assert.strictEqual(r.status, 413);
  assert.deepStrictEqual(r.json, TOO_LARGE_BODY);
  assert.strictEqual(r.headers['cache-control'], 'no-store');
  assert.deepStrictEqual(lines.filter((l) => /Unhandled route error/.test(l)), [], 'no 500 stack line is logged');
});

test('tracer: an anonymous 2 MiB + 1 byte POST /api/auth/login is bounded too (public path, same fixed 413)', async () => {
  const r = await request('POST', '/api/auth/login', { body: jsonBodyOfSize(2 * MIB + 1, { username: 'x', password: 'y' }) });
  assert.strictEqual(r.status, 413);
  assert.deepStrictEqual(r.json, TOO_LARGE_BODY);
  assert.strictEqual(r.headers['cache-control'], 'no-store');
});

test('tracer: a 1.9 MiB body to the same routes is parsed (not 413)', async () => {
  const size = Math.floor(1.9 * MIB);
  const login = await request('POST', '/api/auth/login', { body: jsonBodyOfSize(size, { username: 'x', password: 'y' }) });
  assert.notStrictEqual(login.status, 413, `login answered ${login.status}`);
  assert.ok(login.status < 500, `login answered ${login.status}`);
  const i18n = await request('POST', '/api/i18n', { cookie: COOKIES.admin, body: jsonBodyOfSize(size) });
  assert.notStrictEqual(i18n.status, 413, `i18n answered ${i18n.status}`);
  assert.ok(i18n.status < 500, `i18n answered ${i18n.status}`);
});
