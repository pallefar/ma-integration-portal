'use strict';
// SAFE-04 / D-14-01..D-14-04 (plan 14-01): deal files live in a per-deal store
// OUTSIDE every static root and are read only through the gated
// `GET /api/files/<kind>/<name>` route.
//
// Task 1 (the tracer, REAL lane): an Integration Lead bound to deal A sends a
// communication in MA_MODE=real; the rendered e-mail is written to
// <MA_DATA_DIR>/deals/<A>.files/communications/<id>.html (never public/),
// the record points at /api/files/communications/<id>.html, and a GET by the
// same session serves the stored bytes with the D-14-02 header set and writes
// exactly one `deal-file-read` row BEFORE the bytes.
//
// Task 2 (the negative matrix): wrong caller, wrong deal, wrong spelling, the
// real-mode "choose a deal first" refusal, all three kinds served by the ONE
// handler, the per-role read-rule drift check and the Windows spelling matrix.
//
// Two fixtures, both on isolated temp MA_* paths (the committed data/ and
// public/ trees are never written):
//   - a REAL-mode child server (test/helpers/deal-files-server.js): the tracer
//     and the caller/deal/409 rows;
//   - an IN-PROCESS dev app with a deal-bound admin, where the fs-call spy and
//     the planted media/slide files + records can be driven directly.

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---- in-process app: env BEFORE server.js is required --------------------------
const IP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-inproc-'));
process.env.MA_CONTROL_DB_PATH = path.join(IP_DIR, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(IP_DIR, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(IP_DIR, 'demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(IP_DIR, 'audit.db');
process.env.MA_DEALS_DIR = path.join(IP_DIR, 'deals');
process.env.MA_SLIDES_UPLOAD_DIR = path.join(IP_DIR, 'slides');
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'DEMO_OPEN', 'ADMIN_TOKEN']) delete process.env[key];

const { startFilesServer, publicTreeHash, publicTreeContains, rawRequest } = require('./helpers/deal-files-server');
const { listenLocal } = require('./helpers/listen-local');
const { createDealFixture } = require('./helpers/deal-fixture');
const { sessionAs } = require('./helpers/seed-identity');
const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const sessionsDb = require('../db/sessions.js');
const dealFiles = require('../db/dealFiles.js');
const { SLIDE_SANDBOX_CSP } = require('../lib/slideUpload.js');
const { ALL_ROLES, roleAllowedForRead } = require('../lib/readPolicy.js');
const app = require('../server.js');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-route-'));
const POSIX = process.platform !== 'win32';

// D-14-02, verbatim (communications).
const COMM_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'";
const COMM_URL_RE = /^\/api\/files\/communications\/comm_[a-z0-9]+\.html$/;
const ABSENT_HEADERS = ['content-security-policy-report-only', 'etag', 'last-modified', 'accept-ranges', 'content-range'];
const NOT_FOUND = { error: 'Not found' };
// Two fixed 404 bodies exist for a non-canonical `.html` spelling: the route's JSON,
// or the terminal `.html` middleware's plain text (WR-B01), which answers BEFORE
// the /api gate for a percent-encoded / backslash / dot-segment path. Neither echoes input.
const isFixedNotFound = (r) => r.text === 'Not found' || (r.text === JSON.stringify(NOT_FOUND));
const DEAL_REQUIRED = { error: 'Choose a deal first: files are kept with a deal.', dealRequired: true };

// A per-run marker: concurrent suites write public/sent_emails and public/uploads
// while the parallel full run executes, so "nothing of THIS run reached public/" is
// asserted by content (publicTreeContains), and the whole-tree hash excludes only
// those two legacy writable lanes.
const MARKER = `DEALFILES-MARKER-${crypto.randomBytes(8).toString('hex')}`;
const LEGACY_LANES = { exclude: ['sent_emails', 'uploads'] };

const SEND_BODY = {
  sender: 'files-il',
  senderRole: 'hrbp',
  recipientType: 'all',
  recipientEmail: 'team@example.test',
  recipientName: 'Deal Team',
  subject: 'Day 1 announcement draft',
  template: 'custom',
  body: `Synthetic body for the deal-files tracer. ${MARKER}`,
};

let server; // the REAL-mode child
let publicBefore;
let sent; // the 201 `communication` record
let storedPath;

test.before(async () => {
  publicBefore = publicTreeHash(undefined, LEGACY_LANES);
  server = await startFilesServer({ dir: DIR, mode: 'real' });
});

test.after(async () => {
  if (server) await server.stop();
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  try { fs.rmSync(IP_DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

function assertCommHeaders(res, name, size) {
  const h = res.headers;
  assert.strictEqual(h['content-type'], 'text/html; charset=utf-8');
  assert.strictEqual(h['x-content-type-options'], 'nosniff');
  assert.strictEqual(h['cache-control'], 'no-store');
  assert.strictEqual(h['cross-origin-resource-policy'], 'same-origin');
  assert.strictEqual(h['content-disposition'], `inline; filename="${name}"`);
  assert.strictEqual(h['content-security-policy'], COMM_CSP);
  assert.strictEqual(h['content-length'], String(size));
  for (const absent of ABSENT_HEADERS) assert.strictEqual(h[absent], undefined, `${absent} must be absent`);
}

/** Every `<deal>.files` tree under `dealsDir` as a sorted `relative-path:size` list. */
function filesTree(dealsDir) {
  const out = [];
  function walk(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { out.push(`${r}/`); walk(p, r); } else out.push(`${r}:${fs.statSync(p).size}`);
    }
  }
  if (fs.existsSync(dealsDir)) {
    for (const name of fs.readdirSync(dealsDir)) {
      if (name.endsWith('.files')) { out.push(`${name}/`); walk(path.join(dealsDir, name), name); }
    }
  }
  return out.sort();
}

// ===========================================================================
// Task 1 - the tracer (REAL lane)
// ===========================================================================

test('real lane: an IL bound to deal A sends a comm; the file exists only in the per-deal store and the record points at the gated route', async () => {
  const res = await server.request('/api/communications/send', { method: 'POST', token: 'il', body: SEND_BODY });
  assert.strictEqual(res.status, 201, res.text);
  sent = res.body.communication;
  assert.match(sent.htmlEmailPath, COMM_URL_RE, 'the record carries the gated URL, never /sent_emails/');
  const fileName = path.basename(sent.htmlEmailPath);
  assert.strictEqual(fileName, `${sent.id}.html`);

  storedPath = path.join(server.dealsDir, `${server.dealIds.A}.files`, 'communications', fileName);
  const bytes = fs.readFileSync(storedPath);
  assert.strictEqual(sent.fileBytes, bytes.length);
  assert.strictEqual(sent.fileSha256, crypto.createHash('sha256').update(bytes).digest('hex'));
  assert.ok(bytes.toString('utf8').includes('Synthetic body for the deal-files tracer.'));

  if (POSIX) {
    assert.strictEqual(fs.statSync(storedPath).mode & 0o777, 0o600, 'stored file is 0600');
    assert.strictEqual(fs.statSync(path.dirname(storedPath)).mode & 0o777, 0o700, 'kind dir is 0700');
    assert.strictEqual(fs.statSync(path.dirname(path.dirname(storedPath))).mode & 0o777, 0o700, '<deal>.files is 0700');
  }
  assert.ok(bytes.toString('utf8').includes(MARKER));
  // Nothing of this run was written under the static tree.
  assert.strictEqual(fs.existsSync(path.join(__dirname, '..', 'public', 'sent_emails', fileName)), false);
  assert.deepStrictEqual(publicTreeContains(MARKER), []);
});

test('GET and HEAD of the stored URL by the IL: exact D-14-02 headers, stored bytes, Range ignored', async () => {
  assert.ok(sent, 'the send test must have run');
  const name = path.basename(sent.htmlEmailPath);
  const stored = fs.readFileSync(storedPath);

  const get = await server.request(sent.htmlEmailPath, { token: 'il' });
  assert.strictEqual(get.status, 200);
  assertCommHeaders(get, name, stored.length);
  assert.ok(get.buffer.equals(stored), 'the body is exactly the stored bytes');

  const head = await server.request(sent.htmlEmailPath, { token: 'il', method: 'HEAD' });
  assert.strictEqual(head.status, 200);
  assertCommHeaders(head, name, stored.length);
  assert.strictEqual(head.buffer.length, 0, 'HEAD carries no body');

  const ranged = await server.request(sent.htmlEmailPath, { token: 'il', headers: { Range: 'bytes=0-9' } });
  assert.strictEqual(ranged.status, 200, 'a Range request still answers the full 200 body');
  assert.ok(ranged.buffer.equals(stored));
  assert.strictEqual(ranged.headers['content-range'], undefined);
  assert.strictEqual(ranged.headers['accept-ranges'], undefined);
});

test('the first read wrote exactly one control-plane deal-file-read row (actor, deal, subject); repeats in the window added none', async () => {
  assert.ok(sent, 'the send test must have run');
  const name = path.basename(sent.htmlEmailPath);
  const res = await server.request(`/api/admin/audit?deal=${server.dealIds.A}&limit=500`, { token: 'admin' });
  assert.strictEqual(res.status, 200);
  const rows = res.body.filter((r) => r.action === 'deal-file-read');
  assert.strictEqual(rows.length, 1, `GET + HEAD + Range inside one window = one row, got ${JSON.stringify(rows)}`);
  const row = rows[0];
  assert.strictEqual(row.row_id, `communications/${name}`);
  assert.strictEqual(row.actor_username, server.usernames.il);
  assert.strictEqual(row.deal_id, server.dealIds.A);
  assert.strictEqual(row.partition, 'control');
  const after = JSON.parse(row.after_json);
  assert.strictEqual(after.count, 1);
  assert.strictEqual(after.kind, 'communications');
  assert.strictEqual(after.file, name);
});

test('the public/ tree is byte-identical after the real-lane run (nothing written to the static root)', () => {
  assert.strictEqual(publicTreeHash(undefined, LEGACY_LANES), publicBefore);
  assert.deepStrictEqual(publicTreeContains(MARKER), [], 'no file under public/ carries this run\'s content');
});

// ===========================================================================
// Task 2 - the negative matrix, REAL lane
// ===========================================================================

test('real lane callers: no cookie 401; employee of A 403 role-read; IL2 bound to B (a member of A) 404; unbound session 404', async () => {
  assert.ok(sent, 'the send test must have run');
  const url = sent.htmlEmailPath;

  const anon = await server.request(url);
  assert.strictEqual(anon.status, 401);
  assert.deepStrictEqual(anon.body, { error: 'Login required.', authRequired: true });

  const emp = await server.request(url, { token: 'emp' });
  assert.strictEqual(emp.status, 403);
  assert.deepStrictEqual(emp.body, { error: 'Your role cannot view this information.' });

  // il2 IS a member of deal A, but this session is bound to deal B: the lookup
  // happens only under the resolver-bound deal, so A's file does not exist for it.
  const other = await server.request(url, { token: 'il2' });
  assert.strictEqual(other.status, 404);
  assert.deepStrictEqual(other.body, NOT_FOUND);

  // An unbound session resolves to the demo store, which has no file store.
  const unbound = await server.request(url, { token: 'admin' });
  assert.strictEqual(unbound.status, 404);
  assert.deepStrictEqual(unbound.body, NOT_FOUND);

  // None of those four reads wrote an audit row beyond the tracer's one.
  const audit = await server.request(`/api/admin/audit?deal=${server.dealIds.A}&limit=500`, { token: 'admin' });
  assert.strictEqual(audit.body.filter((r) => r.action === 'deal-file-read').length, 1);
});

test('real lane: an unbound comm send is refused 409 with exactly the dealRequired body and writes nothing', async () => {
  const filesBefore = filesTree(server.dealsDir);
  const pubBefore = publicTreeHash(undefined, LEGACY_LANES);
  const res = await server.request('/api/communications/send', { method: 'POST', token: 'admin', body: SEND_BODY });
  assert.strictEqual(res.status, 409);
  assert.deepStrictEqual(res.body, DEAL_REQUIRED);
  assert.ok(!('conflict' in res.body), 'no `conflict` key: the client conflict dialog must not fire');
  assert.deepStrictEqual(filesTree(server.dealsDir), filesBefore, 'no deal store was written');
  assert.strictEqual(publicTreeHash(undefined, LEGACY_LANES), pubBefore, 'public/ was not written');
  assert.deepStrictEqual(publicTreeContains(MARKER), [], 'the refused send left no e-mail under public/');
});

// ===========================================================================
// Task 2 - the IN-PROCESS dev app (deal-bound admin, planted files, fs spy)
// ===========================================================================

const IP_DEAL = 'deal_f14inproc';
const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);
createDealFixture({
  controlConn, runtimeConn, dealId: IP_DEAL, members: [{ username: 'f14-il', role: 'hrbp' }],
});
const adminToken = sessionAs(runtimeConn, controlConn, { username: 'f14-admin', role: 'admin' });
sessionsDb.bindSessionDeal(runtimeConn, adminToken, IP_DEAL);
const unboundToken = sessionAs(runtimeConn, controlConn, { username: 'f14-unbound', role: 'admin' });

const COMM_ID = 'comm_t2planted0001';
const COMM_NAME = `${COMM_ID}.html`;
const COMM_HTML = '<!doctype html><html><body><p>planted communication</p></body></html>';
const MEDIA_PNG_ID = 'media_t2png0001';
const MEDIA_PNG_NAME = `${MEDIA_PNG_ID}.png`;
const MEDIA_NOREC_NAME = 'media_t2norec01.png';
const MEDIA_PDF_ID = 'media_t2pdf0001';
const MEDIA_PDF_NAME = `${MEDIA_PDF_ID}.pdf`;
const SLIDE_NAME = 'slidefile_t2slide01.html';
const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF_BYTES = Buffer.from('%PDF-1.4\n%synthetic deal-files fixture\n', 'latin1');
const SLIDE_BYTES = Buffer.from('<!doctype html><title>s</title><p>planted slide</p>', 'utf8');
const CANARY = path.join(process.env.MA_DEALS_DIR, 'canary.html');

function insertRecord(table, rec) {
  const conn = store.getOrOpenConnection(dbFiles.dealDbPath(IP_DEAL), dbFiles.DEAL_SCHEMA_PATH);
  const seq = conn.prepare(`SELECT COALESCE(MAX(seq), -1) + 1 AS n FROM ${table}`).get().n;
  conn.prepare(`INSERT INTO ${table} (id, project_id, seq, data) VALUES (?, NULL, ?, ?)`)
    .run(rec.id, seq, JSON.stringify(rec));
}

let ipServer;
let ipPort;
let ipReady = false;
async function ipBoot() {
  if (ipReady) return;
  fs.mkdirSync(process.env.MA_DEALS_DIR, { recursive: true });
  fs.writeFileSync(CANARY, 'CANARY-MUST-NEVER-BE-SERVED');
  dealFiles.writeDealFile(IP_DEAL, 'communications', COMM_NAME, Buffer.from(COMM_HTML, 'utf8'));
  insertRecord('communications', { id: COMM_ID, htmlEmailPath: `/api/files/communications/${COMM_NAME}`, subject: 'planted' });
  dealFiles.writeDealFile(IP_DEAL, 'media', MEDIA_PNG_NAME, PNG_BYTES);
  insertRecord('media', { id: MEDIA_PNG_ID, fileName: 'x.png', kind: 'image/png', url: `/api/files/media/${MEDIA_PNG_NAME}` });
  dealFiles.writeDealFile(IP_DEAL, 'media', MEDIA_NOREC_NAME, PNG_BYTES); // file with NO record
  dealFiles.writeDealFile(IP_DEAL, 'media', MEDIA_PDF_NAME, PDF_BYTES);
  insertRecord('media', { id: MEDIA_PDF_ID, fileName: 'x.pdf', kind: 'application/pdf', url: `/api/files/media/${MEDIA_PDF_NAME}` });
  dealFiles.writeDealFile(IP_DEAL, 'slides', SLIDE_NAME, SLIDE_BYTES);
  ipServer = await listenLocal(app);
  ipPort = ipServer.address().port;
  ipReady = true;
}
test.after(async () => {
  if (ipServer) await new Promise((resolve) => ipServer.close(resolve));
});

function ipGet(p, token, headers, method) {
  return rawRequest(ipPort, method || 'GET', p, {
    'Accept-Encoding': 'identity',
    Cookie: `ma_session=${token}`,
    ...(headers || {}),
  });
}

/** Spy on the fs read/stat/open family; returns { calls, restore }. */
function spyFs() {
  const calls = [];
  const originals = new Map();
  for (const op of ['openSync', 'readFileSync', 'createReadStream', 'lstatSync', 'statSync', 'existsSync',
    'readdirSync', 'realpathSync', 'accessSync', 'readFile', 'open']) {
    const orig = fs[op];
    if (typeof orig !== 'function') continue;
    originals.set(op, orig);
    fs[op] = function spied(...args) {
      calls.push({ op, path: typeof args[0] === 'string' ? args[0] : (Buffer.isBuffer(args[0]) ? args[0].toString() : null) });
      return orig.apply(this, args);
    };
  }
  return { calls, restore() { for (const [op, orig] of originals) fs[op] = orig; } };
}

const touchesStore = (c) => typeof c.path === 'string' && (c.path.includes('.files') || c.path.includes('canary'));

test('in-process: the three kinds are served by the one handler with their own headers', async () => {
  await ipBoot();
  // communications
  const comm = await ipGet(`/api/files/communications/${COMM_NAME}`, adminToken);
  assert.strictEqual(comm.status, 200);
  assert.strictEqual(comm.headers['content-security-policy'], COMM_CSP);
  assert.ok(comm.buffer.equals(Buffer.from(COMM_HTML, 'utf8')));

  // media png: record in the bound deal -> 200, image type, the slide sandbox CSP
  const png = await ipGet(`/api/files/media/${MEDIA_PNG_NAME}`, adminToken);
  assert.strictEqual(png.status, 200);
  assert.strictEqual(png.headers['content-type'], 'image/png');
  assert.strictEqual(png.headers['content-security-policy'], SLIDE_SANDBOX_CSP);
  assert.strictEqual(png.headers['x-content-type-options'], 'nosniff');
  assert.strictEqual(png.headers['content-disposition'], `inline; filename="${MEDIA_PNG_NAME}"`);
  assert.ok(png.buffer.equals(PNG_BYTES));

  // the same kind of file with NO record in the deal -> 404
  const norec = await ipGet(`/api/files/media/${MEDIA_NOREC_NAME}`, adminToken);
  assert.strictEqual(norec.status, 404);
  assert.deepStrictEqual(norec.body, NOT_FOUND);

  // pdf keeps the app CSP (no sandbox directive: a PDF cannot render in a sandbox)
  const pdf = await ipGet(`/api/files/media/${MEDIA_PDF_NAME}`, adminToken);
  assert.strictEqual(pdf.status, 200);
  assert.strictEqual(pdf.headers['content-type'], 'application/pdf');
  assert.ok(pdf.headers['content-security-policy'], 'the app CSP is still present');
  assert.ok(!/sandbox/.test(pdf.headers['content-security-policy']), 'a PDF carries no sandbox directive');
  assert.ok(pdf.buffer.equals(PDF_BYTES));

  // slides: owned by the deal's slides directory, no record needed
  const slide = await ipGet(`/api/files/slides/${SLIDE_NAME}`, adminToken);
  assert.strictEqual(slide.status, 200);
  assert.strictEqual(slide.headers['content-type'], 'text/html; charset=utf-8');
  assert.strictEqual(slide.headers['content-security-policy'], SLIDE_SANDBOX_CSP);
  assert.ok(slide.buffer.equals(SLIDE_BYTES));
});

test('in-process: any demo-store (unbound) resolution is 404 for every kind', async () => {
  await ipBoot();
  for (const p of [
    `/api/files/communications/${COMM_NAME}`,
    `/api/files/media/${MEDIA_PNG_NAME}`,
    `/api/files/media/${MEDIA_PDF_NAME}`,
    `/api/files/slides/${SLIDE_NAME}`,
  ]) {
    const r = await ipGet(p, unboundToken);
    assert.strictEqual(r.status, 404, p);
    assert.deepStrictEqual(r.body, NOT_FOUND, p);
  }
});

test('in-process: wrong-case, encoded-traversal and Windows-ish spellings are 404 and never reach the outside canary', async () => {
  await ipBoot();
  const nameOnly = COMM_ID;
  const spellings = [
    `/api/files/communications/COMM_T2PLANTED0001.html`,
    `/api/files/communications/${nameOnly}.HTML`,
    `/api/files/communications/${nameOnly}.html.`,
    `/api/files/communications/${nameOnly}.html%20`,
    `/api/files/communications/${nameOnly}.html%00`,
    `/api/files/communications/${nameOnly}.html::$DATA`,
    `/api/files/communications/%2e%2e%2f%2e%2e%2fcanary.html`,
    `/api/files/communications/..%2f..%2fcanary.html`,
    `/api/files/communications/..%5c..%5ccanary.html`,
    `/api/files/communications/%2e%2e%5c%2e%2e%5ccanary.html`,
    `/api/files/communications/x%2Fy.html`,
    `/api/files/communications/${nameOnly}.html%2F..%2Fcanary.html`,
    `/api/files/communications/../communications/${COMM_NAME}`,
    `/api/files/media/${MEDIA_PNG_ID}.PNG`,
    `/api/files/media/${MEDIA_PNG_ID}.png.`,
    `/api/files/slides/${SLIDE_NAME}.`,
  ];
  const spy = spyFs();
  try {
    for (const p of spellings) {
      const before = spy.calls.length;
      const r = await ipGet(p, adminToken);
      assert.strictEqual(r.status, 404, `${p} -> ${r.status}`);
      assert.ok(isFixedNotFound(r), `${p} -> ${JSON.stringify(r.text)}`);
      assert.ok(!r.text.includes('CANARY'), `${p} must not serve the canary`);
      const touched = spy.calls.slice(before).filter(touchesStore);
      assert.deepStrictEqual(touched, [], `${p} must reach no fs call on the store or the canary`);
    }
    // Teeth: the spy DOES see the store when a valid name is served.
    const before = spy.calls.length;
    const ok = await ipGet(`/api/files/communications/${COMM_NAME}`, adminToken);
    assert.strictEqual(ok.status, 200);
    assert.ok(spy.calls.slice(before).some((c) => typeof c.path === 'string' && c.path.includes('.files')),
      'positive control: a valid read is visible to the fs spy');
  } finally {
    spy.restore();
  }
  assert.ok(fs.readFileSync(CANARY, 'utf8').startsWith('CANARY'), 'the canary is untouched');
});

test('in-process: a file whose record is missing, or points at a different URL, is never served', async () => {
  await ipBoot();
  // communications: the file is in the deal store but NO record names it
  dealFiles.writeDealFile(IP_DEAL, 'communications', 'comm_t2norec0001.html', Buffer.from('<p>orphan</p>', 'utf8'));
  const orphan = await ipGet('/api/files/communications/comm_t2norec0001.html', adminToken);
  assert.strictEqual(orphan.status, 404);
  assert.deepStrictEqual(orphan.body, NOT_FOUND);

  // the record exists but its htmlEmailPath names another URL
  dealFiles.writeDealFile(IP_DEAL, 'communications', 'comm_t2badurl001.html', Buffer.from('<p>moved</p>', 'utf8'));
  insertRecord('communications', { id: 'comm_t2badurl001', htmlEmailPath: '/sent_emails/comm_t2badurl001.html' });
  const badUrl = await ipGet('/api/files/communications/comm_t2badurl001.html', adminToken);
  assert.strictEqual(badUrl.status, 404);

  // media: a record whose url names another file never serves this one
  dealFiles.writeDealFile(IP_DEAL, 'media', 'media_t2badurl01.png', PNG_BYTES);
  insertRecord('media', { id: 'media_t2badurl01', url: `/api/files/media/${MEDIA_PNG_NAME}` });
  const mediaBad = await ipGet('/api/files/media/media_t2badurl01.png', adminToken);
  assert.strictEqual(mediaBad.status, 404);
});

test('in-process: a symlink standing in for a stored file is never followed', { skip: process.platform === 'win32' }, async () => {
  await ipBoot();
  const link = path.join(dbFiles.dealFilesDir(IP_DEAL, 'communications'), 'comm_t2symlink01.html');
  fs.symlinkSync(CANARY, link);
  insertRecord('communications', { id: 'comm_t2symlink01', htmlEmailPath: '/api/files/communications/comm_t2symlink01.html' });
  const r = await ipGet('/api/files/communications/comm_t2symlink01.html', adminToken);
  assert.strictEqual(r.status, 404);
  assert.ok(!r.text.includes('CANARY'), 'the symlink target must not be served');
});

test('in-process: Range and conditional headers never produce a 206 or a 304', async () => {
  await ipBoot();
  const url = `/api/files/communications/${COMM_NAME}`;
  const full = Buffer.from(COMM_HTML, 'utf8');
  for (const headers of [
    { Range: 'bytes=0-9' },
    { Range: 'bytes=5-' },
    { 'If-None-Match': '*' },
    { 'If-None-Match': 'W/"anything"' },
    { 'If-Modified-Since': 'Wed, 21 Oct 2099 07:28:00 GMT' },
    { 'If-Range': 'Wed, 21 Oct 2099 07:28:00 GMT', Range: 'bytes=0-1' },
  ]) {
    const r = await ipGet(url, adminToken, headers);
    assert.strictEqual(r.status, 200, JSON.stringify(headers));
    assert.ok(r.buffer.equals(full), JSON.stringify(headers));
    for (const absent of ABSENT_HEADERS) assert.strictEqual(r.headers[absent], undefined, `${absent} with ${JSON.stringify(headers)}`);
  }
});

// ===========================================================================
// Task 2 - read-rule drift and the Windows spelling matrix (no server)
// ===========================================================================

test('drift: every role gets the same read verdict on /api/files/<kind>/x as on the collection that owns the file', () => {
  const owners = [
    ['/api/files/communications/x', '/api/communications'],
    ['/api/files/media/x', '/api/media'],
    ['/api/files/slides/x', '/api/slides'],
  ];
  assert.deepStrictEqual([...ALL_ROLES].sort(), ['admin', 'employee', 'hrbp', 'pmo']);
  for (const [filePath, ownerPath] of owners) {
    for (const role of ALL_ROLES) {
      assert.strictEqual(roleAllowedForRead(role, filePath), roleAllowedForRead(role, ownerPath),
        `${role}: ${filePath} must equal ${ownerPath}`);
    }
  }
  // Teeth: the verdicts are not vacuously all-true / all-false.
  assert.strictEqual(roleAllowedForRead('employee', '/api/files/communications/x'), false);
  assert.strictEqual(roleAllowedForRead('employee', '/api/files/media/x'), true);
});

test('path.win32 matrix: no Windows spelling passes the name regex, and every name that passes stays inside the kind directory', () => {
  const kindDir = 'C:\\deals\\deal_abc.files\\communications';
  const aliasSpellings = [
    'comm_a.html.', 'comm_a.html ', 'comm_a.html::$DATA', 'COMM_A~1.HTM',
    'comm_a.html\\..\\x', 'a/../comm_a.html', '..\\comm_a.html', 'comm_a.html\\', 'C:comm_a.html', 'NUL', 'CON.html',
    'comm_a.html:stream', 'comm_.html', 'comm_a.html\u0000', '\\\\server\\share\\comm_a.html',
  ];
  for (const s of aliasSpellings) {
    assert.strictEqual(dealFiles.isFileName('communications', s), false, JSON.stringify(s));
  }
  const passing = ['comm_a.html', 'comm_abc123.html', `comm_${'a'.repeat(64)}.html`];
  for (const n of passing) {
    assert.strictEqual(dealFiles.isFileName('communications', n), true, n);
    assert.strictEqual(path.win32.dirname(path.win32.join(kindDir, n)), kindDir, `${n} must stay inside the kind dir`);
  }
  // Every name any kind accepts joins to a path whose dirname is exactly the kind dir.
  const perKind = {
    communications: ['comm_x1.html'],
    media: ['media_x1.png', 'media_x1.jpg', 'media_x1.jpeg', 'media_x1.webp', 'media_x1.pdf'],
    slides: ['slidefile_x1.html', 'slidefile_x1.htm', 'slidefile_x1.pdf', 'slidefile_x1.png'],
  };
  for (const [kind, names] of Object.entries(perKind)) {
    for (const n of names) {
      assert.strictEqual(dealFiles.isFileName(kind, n), true, `${kind}/${n}`);
      const dir = `C:\\deals\\deal_abc.files\\${kind}`;
      assert.strictEqual(path.win32.dirname(path.win32.join(dir, n)), dir);
    }
  }
  // A kind's names are not another kind's names.
  assert.strictEqual(dealFiles.isFileName('media', 'comm_a.html'), false);
  assert.strictEqual(dealFiles.isFileName('communications', 'media_a.png'), false);
  assert.strictEqual(dealFiles.isFileName('nope', 'comm_a.html'), false);
  assert.strictEqual(dealFiles.isFileName('communications', 5), false);
});

test('win32 live: the Windows-only spellings of a stored name answer 404', { skip: process.platform !== 'win32' }, async () => {
  await ipBoot();
  for (const tail of [`${COMM_ID}.html.`, `${COMM_ID}.html%20`, `${COMM_ID}.html::$DATA`, 'COMM_T2PL~1.HTM',
    `..%5c${COMM_NAME}`, `${COMM_ID}.html%5c..%5c${COMM_NAME}`]) {
    const r = await ipGet(`/api/files/communications/${tail}`, adminToken);
    assert.strictEqual(r.status, 404, tail);
    assert.ok(isFixedNotFound(r), tail);
  }
});
