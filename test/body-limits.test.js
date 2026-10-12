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

// ============================================================ Task 2
//
// Exactly three large-body routes, parsed at 16 MiB ONLY after authentication and
// authorization. The large parser is spied on (app.largeBodyParser is looked up by
// the gate at call time), so "the server never read a large body for this caller"
// is a call count, not an inference from a status.

const { listApiRoutes } = require('./helpers/route-inventory');
const LARGE_ROUTES = ['/api/media', '/api/slides/upload', '/api/rag/upload'];

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => (/^\s*\/\//.test(l) ? '' : l))
    .join('\n');
}

/** Wrap app.largeBodyParser; returns { calls(), restore() }. */
function spyOnLargeParser() {
  const real = app.largeBodyParser;
  assert.strictEqual(typeof real, 'function', 'app.largeBodyParser must be exposed');
  let calls = 0;
  app.largeBodyParser = function spy(req, res, cb) { calls += 1; return real.call(this, req, res, cb); };
  return { calls: () => calls, restore: () => { app.largeBodyParser = real; } };
}

/**
 * Declare `declared` bytes but send only the first 64 KB, then wait for the
 * server's answer. A server that tried to read the body first would sit there
 * until the 15 s timer fires.
 */
function earlyAnswer({ urlPath, cookie, type = 'application/json', declared = 15 * MIB }) {
  return new Promise((resolve, reject) => {
    const headers = { 'content-type': type, 'content-length': String(declared) };
    if (cookie) headers.cookie = cookie;
    let written = 0;
    const timer = setTimeout(() => {
      req.destroy();
      reject(new Error(`no answer after ${written} of ${declared} bytes - the body is being read before authorization`));
    }, 15000);
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'POST', headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        clearTimeout(timer);
        req.destroy();
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* not json */ }
        resolve({ status: res.statusCode, json, written });
      });
    });
    req.on('error', (e) => { if (e.code !== 'ECONNRESET' && e.code !== 'EPIPE') { clearTimeout(timer); reject(e); } });
    const chunk = Buffer.alloc(FIRST_CHUNK, 0x20);
    req.write(chunk);
    written += chunk.length;
  });
}

test('allowlist: app.LARGE_BODY_ROUTES is exactly the three upload routes and each is a registered POST route', () => {
  assert.deepStrictEqual(Array.from(app.LARGE_BODY_ROUTES), LARGE_ROUTES);
  const posts = new Set(listApiRoutes(app).filter((r) => r.method === 'POST').map((r) => r.path));
  for (const p of LARGE_ROUTES) assert.ok(posts.has(p), `${p} must be a registered POST route`);
});

test('static: exactly three express.json( call sites (2mb default, 16mb large parser, 4kb csp-report) and no urlencoded parser', () => {
  const src = stripComments(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
  assert.strictEqual((src.match(/express\.json\(/g) || []).length, 3, 'three express.json( call sites');
  const limits = (src.match(/express\.json\(\s*\{[^}]*?limit:\s*'([^']+)'/g) || []).map((c) => /limit:\s*'([^']+)'/.exec(c)[1]);
  assert.deepStrictEqual(limits.sort(), ['16mb', '2mb', '4kb']);
  assert.ok(!/express\.urlencoded\(/.test(src), 'express.urlencoded is removed');
  assert.ok(!app._router.stack.some((l) => l && l.name === 'urlencodedParser'), 'no urlencodedParser layer remains');
  assert.strictEqual(app._router.stack.filter((l) => l && l.name === 'jsonParser').length, 1, 'one app-wide JSON parser layer');
});

test('refused callers: an anonymous / employee / hrbp 15 MiB upload is answered 401/403 after <= 64 KB, the large parser never runs', async () => {
  const spy = spyOnLargeParser();
  try {
    const rows = [
      ['anonymous', null, 401, LARGE_ROUTES],
      ['employee', COOKIES.employee, 403, LARGE_ROUTES],
      ['hrbp', COOKIES.hrbp, 403, ['/api/media', '/api/slides/upload']],
    ];
    for (const [label, cookie, expected, routes] of rows) {
      for (const urlPath of routes) {
        const r = await earlyAnswer({ urlPath, cookie });
        assert.strictEqual(r.status, expected, `${label} ${urlPath}`);
        assert.ok(r.written <= FIRST_CHUNK, `${label} ${urlPath}: answered after ${r.written} bytes`);
      }
    }
    assert.strictEqual(spy.calls(), 0, 'the 16 MiB parser was never invoked for a refused caller');
  } finally {
    spy.restore();
  }
});

test('spelling variants of an upload route are large-body for the predicate (parsed after auth, not cut at 2 MiB)', async () => {
  const body = jsonBodyOfSize(3 * MIB, { fileName: 'a.png', fileData: 'AA' });
  for (const variant of ['/api//media', '/api/media/', '/api/%6dedia']) {
    const spy = spyOnLargeParser();
    try {
      const anon = await earlyAnswer({ urlPath: variant, cookie: null, declared: 3 * MIB });
      assert.ok([401, 404].includes(anon.status), `${variant} anonymous answered ${anon.status}`);
      assert.strictEqual(spy.calls(), 0, `${variant}: refused caller never reaches the large parser`);
      const r = await request('POST', variant, { cookie: COOKIES.admin, body });
      assert.notDeepStrictEqual(r.json, TOO_LARGE_BODY, `${variant}: a 3 MiB admin body is not cut at the 2 MiB default (${r.status})`);
      assert.strictEqual(spy.calls(), 1, `${variant}: the admin body was parsed by the large parser`);
    } finally {
      spy.restore();
    }
  }
});

test('admin: a 16 MiB + 1 byte body to POST /api/media is the fixed 413 from the large parser', async () => {
  const spy = spyOnLargeParser();
  try {
    const { result: r, lines } = await withConsoleErrorSpy(
      () => request('POST', '/api/media', { cookie: COOKIES.admin, body: jsonBodyOfSize(16 * MIB + 1) })
    );
    assert.strictEqual(r.status, 413);
    assert.deepStrictEqual(r.json, TOO_LARGE_BODY);
    assert.strictEqual(r.headers['cache-control'], 'no-store');
    assert.strictEqual(spy.calls(), 1);
    assert.deepStrictEqual(lines.filter((l) => /Unhandled route error/.test(l)), []);
  } finally {
    spy.restore();
  }
});

test('admin: a ~15 MiB POST /api/slides/upload (valid base64, 11 MiB decoded) is parsed, then refused slide-too-large', async () => {
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(11 * MIB, 0x41)]);
  const body = Buffer.from(JSON.stringify({ filename: 'big.png', type: 'image/png', encoding: 'base64', content: png.toString('base64') }));
  assert.ok(body.length > 14 * MIB && body.length < 16 * MIB, `body is ${body.length} bytes`);
  const spy = spyOnLargeParser();
  try {
    const r = await request('POST', '/api/slides/upload', { cookie: COOKIES.admin, body });
    assert.strictEqual(r.status, 413);
    assert.strictEqual(r.json && r.json.code, 'slide-too-large');
    assert.strictEqual(spy.calls(), 1);
  } finally {
    spy.restore();
  }
});

test('demo-open: an anonymous 3 MiB POST /api/slides/upload is parsed by the large parser and answered by the checker', async () => {
  const body = Buffer.from(JSON.stringify({ filename: 'x.exe', type: 'application/octet-stream', encoding: 'base64', content: 'A'.repeat(3 * MIB) }));
  const spy = spyOnLargeParser();
  process.env.DEMO_OPEN = '1';
  try {
    const r = await request('POST', '/api/slides/upload', { body });
    assert.notDeepStrictEqual(r.json, TOO_LARGE_BODY, `open mode must not cut the upload at 2 MiB (${r.status})`);
    assert.strictEqual(spy.calls(), 1, 'open mode parses an allowlisted route right before validation');
    assert.strictEqual(r.json && r.json.code, 'slide-type-refused');
  } finally {
    delete process.env.DEMO_OPEN;
    spy.restore();
  }
});

test('encoding: an unsupported charset or content encoding is 415, malformed JSON stays 400 - on the default parser and on the gate', async () => {
  const bad = Buffer.from('{"a":1}');
  const unsupported = { error: 'Unsupported request body encoding.', code: 'body-encoding-unsupported' };
  const malformed = { error: 'Malformed JSON in request body.' };
  // default parser (public path)
  let r = await request('POST', '/api/auth/login', { type: 'application/json; charset=koi8-r', body: bad });
  assert.strictEqual(r.status, 415);
  assert.deepStrictEqual(r.json, unsupported);
  r = await request('POST', '/api/auth/login', { body: bad, headers: { 'content-encoding': 'br' } });
  assert.strictEqual(r.status, 415);
  assert.deepStrictEqual(r.json, unsupported);
  r = await request('POST', '/api/auth/login', { body: Buffer.from('{"username": ') });
  assert.strictEqual(r.status, 400);
  assert.deepStrictEqual(r.json, malformed);
  // the gate's large-parser callback shares the one mapping (the spy proves the
  // errors were raised by the GATE's parser, not by the app-wide default one)
  const spy = spyOnLargeParser();
  try {
    r = await request('POST', '/api/media', { cookie: COOKIES.admin, type: 'application/json; charset=koi8-r', body: bad });
    assert.strictEqual(r.status, 415);
    assert.deepStrictEqual(r.json, unsupported);
    r = await request('POST', '/api/media', { cookie: COOKIES.admin, body: Buffer.from('{"fileName": ') });
    assert.strictEqual(r.status, 400);
    assert.deepStrictEqual(r.json, malformed);
    assert.strictEqual(r.headers['cache-control'], 'no-store');
    assert.strictEqual(spy.calls(), 2, 'both refusals came from the gate\'s large parser');
  } finally {
    spy.restore();
  }
});

test('urlencoded: a form-encoded POST is no longer parsed (req.body stays empty) - answered as an empty body, never a 5xx', async () => {
  const r = await request('POST', '/api/auth/login', { type: 'application/x-www-form-urlencoded', body: Buffer.from('username=a&password=b') });
  assert.ok(r.status >= 400 && r.status < 500, `form post answered ${r.status}`);
  assert.notStrictEqual(r.status, 200);
});

// ============================================================ Task 3
//
// The 2 MiB default is tied to a measured, re-runnable number. The largest
// legitimate non-upload body is the Translations "Save all": public/js/admin.js
// loadTranslationsAdmin() builds `{ strings: { <lang>: { <key>: value } } }` for
// the sorted union of keys across every language (an empty input sends ''). That
// body is recomputed here from the demo i18n store of a temp COPY of the committed
// data/demo.db, exactly as the browser does, and posted back.

test('Save-all: the Translations body recomputed from a demo.db copy is under a quarter of the default and is accepted (200)', async (t) => {
  const got = await request('GET', '/api/i18n', { cookie: COOKIES.admin, type: null });
  assert.strictEqual(got.status, 200);
  const d = got.json;
  // --- admin.js loadTranslationsAdmin() / #i18n-save, line for line ---------
  const langs = (d.languages || []).map((l) => l.code);
  const strings = d.strings || {};
  const keys = Array.from(new Set(langs.flatMap((l) => Object.keys(strings[l] || {})))).sort();
  const payloadStrings = {};
  langs.forEach((l) => { payloadStrings[l] = {}; });
  keys.forEach((k) => {
    langs.forEach((l) => {
      const v = (strings[l] || {})[k];
      payloadStrings[l][k] = String(v == null ? '' : v);
    });
  });
  const body = Buffer.from(JSON.stringify({ strings: payloadStrings }));
  // ---------------------------------------------------------------------------
  t.diagnostic(`Save-all body: ${body.length} bytes (${keys.length} keys x ${langs.length} languages); 4x = ${4 * body.length} <= ${2 * MIB}`);
  assert.ok(keys.length > 0 && langs.length > 0, 'the demo store carries translations');
  assert.ok(4 * body.length <= 2 * MIB, `Save-all is ${body.length} bytes; 4x headroom needs <= ${(2 * MIB) / 4}`);
  const saved = await request('POST', '/api/i18n', { cookie: COOKIES.admin, body });
  assert.strictEqual(saved.status, 200, saved.text.slice(0, 200));
  assert.strictEqual(saved.json && saved.json.success, true);
});

test('org import: a 500-row paste with long names and CJK titles is under the default and not refused 413', async (t) => {
  const { createDealFixture } = require('./helpers/deal-fixture');
  const fx = createDealFixture({
    controlConn, runtimeConn, dealId: 'deal_bodylimits',
    members: [{ username: 'limits-il', role: 'hrbp', ddAreas: ['hr'] }],
  });
  const cjk = (n, seed) => Array.from({ length: n }, (_, i) => String.fromCodePoint(0x4e00 + ((seed * 31 + i * 7) % 2000))).join('');
  const rows = Array.from({ length: 500 }, (_, i) => ({
    title: `${cjk(40, i)} ${i}`,
    level: `L${i % 12}`,
    reportsTo: i === 0 ? '' : `${cjk(40, Math.floor((i - 1) / 2))} ${Math.floor((i - 1) / 2)}`,
    name: `${cjk(30, i + 1000)} ${'Longname'.repeat(10)}`,
    email: `person.${i}.${'x'.repeat(40)}@example.invalid`,
  }));
  const body = Buffer.from(JSON.stringify({ state: 'current', rows }));
  t.diagnostic(`org import body: ${body.length} bytes for ${rows.length} rows`);
  assert.ok(body.length < 2 * MIB, `a realistic 500-row paste is ${body.length} bytes`);
  const r = await request('POST', '/api/org/positions/import', { cookie: fx.cookie('limits-il'), body });
  assert.notStrictEqual(r.status, 413, 'a legitimate 500-row import is never refused as too large');
  assert.strictEqual(r.status, 201, r.text.slice(0, 300));
});
