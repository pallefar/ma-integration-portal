'use strict';
// SAFE-04 / D-14-01, D-14-04 (plan 14-04): slides uploaded inside a deal are kept
// in that deal's file store (<DEALS_DIR>/<dealId>.files/slides/), bounded by a
// per-deal quota, accounted for by one `deal-file-created` row, served ONLY by the
// gated `GET /api/files/slides/<name>` route and freed when their last record is
// deleted. The demo lane (Phase 13: slideUpload.slidesDir(), `/uploads/slides/...`)
// is unchanged - test/slide-upload-safety.test.js proves that and is not edited.
//
// Task 1 (the tracer): a DEV child server (test/helpers/deal-files-server.js) with
// an admin bound to deal A, an IL bound to A, an IL bound to B and an unbound
// admin. Every file is checked on disk and over HTTP.
//
// Task 3: the per-deal quota (a MA_SLIDE_QUOTA_MB=1 child: deal A full, deal B and
// the demo lane still accept), the refusals, the real-mode 409, an IN-PROCESS dev
// app where `auditHook.recordSecurityEvent` is patched to fail (busy -> the central
// 503, any other error -> the local 500, never an unrecorded deal file), and the
// deal-lane record delete (unreferenced -> the file is freed; shared -> kept;
// hostile stored urls -> nothing unlinked).
//
// Every request uses `Accept-Encoding: identity` (the helper's default) so the
// app-wide compression() middleware cannot change the header set or the bytes.

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---- in-process app: env BEFORE server.js is required --------------------------
const IP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-slides-inproc-'));
process.env.MA_CONTROL_DB_PATH = path.join(IP_DIR, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(IP_DIR, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(IP_DIR, 'demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(IP_DIR, 'audit.db');
process.env.MA_DEALS_DIR = path.join(IP_DIR, 'deals');
process.env.MA_SLIDES_UPLOAD_DIR = path.join(IP_DIR, 'slides');
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'DEMO_OPEN', 'ADMIN_TOKEN', 'MA_SLIDE_QUOTA_MB']) delete process.env[key];

const { startFilesServer, publicTreeHash, publicTreeContains, rawRequest } = require('./helpers/deal-files-server');
const { listenLocal } = require('./helpers/listen-local');
const { createDealFixture } = require('./helpers/deal-fixture');
const { sessionAs } = require('./helpers/seed-identity');
const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const sessionsDb = require('../db/sessions.js');
const dealFiles = require('../db/dealFiles.js');
const auditHook = require('../db/auditHook.js');
const { SLIDE_SANDBOX_CSP, REFUSALS } = require('../lib/slideUpload.js');
const app = require('../server.js');

const REPO = path.join(__dirname, '..');
const SLIDE_URL_RE = /^\/api\/files\/slides\/slidefile_[a-z0-9]+\.html$/;
const PDF_URL_RE = /^\/api\/files\/slides\/slidefile_[a-z0-9]+\.pdf$/;
const PDF_BYTES = Buffer.from('%PDF-1.4\n%synthetic slide fixture\n', 'latin1');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-slides-'));
const DIR_QUOTA = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-slides-quota-'));
const DIR_REAL = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-slides-real-'));
const DEAL_REQUIRED = { error: 'Choose a deal first: files are kept with a deal.', dealRequired: true };
const BUSY_BODY = { error: 'Server is busy. Please try again.' };
let server;
let quotaServer;
let realServer;
let ipServer;
let ipPort;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const dealSlidesDir = (dealId) => path.join(server.dealsDir, `${dealId}.files`, 'slides');
const listDir = (dir) => { try { return fs.readdirSync(dir).sort(); } catch (e) { return []; } };

function upload(token, body) {
  return server.request('/api/slides/upload', { method: 'POST', token, body });
}

async function createdRows(dealId) {
  const res = await server.request(`/api/admin/audit?deal=${dealId}&limit=500`, { token: 'admin' });
  assert.strictEqual(res.status, 200, res.text);
  return res.body.filter((r) => r.action === 'deal-file-created');
}

test.before(async () => {
  server = await startFilesServer({ dir: DIR, mode: 'dev' });
});

test.after(async () => {
  if (server) await server.stop();
  if (quotaServer) await quotaServer.stop();
  if (realServer) await realServer.stop();
  if (ipServer) await new Promise((resolve) => ipServer.close(resolve));
  for (const d of [DIR, DIR_QUOTA, DIR_REAL, IP_DIR]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
});

// ===========================================================================
// Task 1 - the tracer (deal lane, dev child)
// ===========================================================================

let htmlUrl;
let htmlName;
const HTML_BYTES = Buffer.from('<p>x</p>', 'utf8');
let pdfUrl;

test('deal lane: an admin bound to deal A uploads an HTML slide -> /api/files/slides/<name>; bytes live only in the deal store, the demo slides dir is unchanged', async () => {
  const demoBefore = listDir(path.join(DIR, 'slides'));
  const res = await upload('adminA', { filename: 'deck.html', content: '<p>x</p>' });
  assert.strictEqual(res.status, 200, res.text);
  assert.strictEqual(res.body.success, true);
  htmlUrl = res.body.url;
  assert.match(htmlUrl, SLIDE_URL_RE, 'the url is the gated deal route, never /uploads/slides/');
  htmlName = path.basename(htmlUrl);

  const stored = path.join(dealSlidesDir(server.dealIds.A), htmlName);
  assert.ok(fs.readFileSync(stored).equals(HTML_BYTES), 'the stored bytes are exactly the uploaded bytes');
  assert.deepStrictEqual(listDir(dealSlidesDir(server.dealIds.A)), [htmlName], 'only the one published file, no temp left');
  assert.deepStrictEqual(listDir(dealSlidesDir(server.dealIds.B)), [], 'deal B has no slide');
  assert.deepStrictEqual(listDir(path.join(DIR, 'slides')), demoBefore, 'the per-instance demo slides dir is unchanged');
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(stored).mode & 0o777, 0o600, 'stored slide is 0600');
  }
});

test('GET of the url by the admin and by the IL bound to A: 200, SLIDE_SANDBOX_CSP, nosniff, no-store, the stored bytes', async () => {
  assert.ok(htmlUrl, 'the upload test must have run');
  for (const token of ['adminA', 'il']) {
    const res = await server.request(htmlUrl, { token });
    assert.strictEqual(res.status, 200, `${token}: ${res.text}`);
    assert.strictEqual(res.headers['content-security-policy'], SLIDE_SANDBOX_CSP);
    assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(res.headers['cache-control'], 'no-store');
    assert.strictEqual(res.headers['content-type'], 'text/html; charset=utf-8');
    assert.strictEqual(res.headers['content-security-policy-report-only'], undefined);
    assert.ok(res.buffer.equals(HTML_BYTES));
  }
  // The IL bound to deal B does not see deal A's slide (the lookup is under the bound deal).
  const other = await server.request(htmlUrl, { token: 'il2' });
  assert.strictEqual(other.status, 404);
});

test('a PDF slide: 200 application/pdf keeping the app CSP (no sandbox), nosniff', async () => {
  const res = await upload('adminA', {
    filename: 'deck.pdf', type: 'application/pdf', encoding: 'base64', content: PDF_BYTES.toString('base64'),
  });
  assert.strictEqual(res.status, 200, res.text);
  pdfUrl = res.body.url;
  assert.match(pdfUrl, PDF_URL_RE);
  const get = await server.request(pdfUrl, { token: 'il' });
  assert.strictEqual(get.status, 200);
  assert.strictEqual(get.headers['content-type'], 'application/pdf');
  assert.strictEqual(get.headers['x-content-type-options'], 'nosniff');
  assert.strictEqual(get.headers['cache-control'], 'no-store');
  const csp = String(get.headers['content-security-policy'] || '');
  assert.ok(csp.length > 0, 'the app CSP is still present');
  assert.ok(!/sandbox/i.test(csp), 'a PDF keeps the app CSP - no sandbox directive');
  assert.ok(get.buffer.equals(PDF_BYTES));
});

test('exactly one control-plane deal-file-created row per upload for deal A, matching the stored file', async () => {
  assert.ok(htmlUrl && pdfUrl, 'the upload tests must have run');
  const rows = await createdRows(server.dealIds.A);
  assert.strictEqual(rows.length, 2, `one row per upload, got ${JSON.stringify(rows)}`);
  const html = rows.find((r) => r.row_id === `slides/${htmlName}`);
  assert.ok(html, 'a row for the html slide');
  assert.strictEqual(html.partition, 'control');
  assert.strictEqual(html.deal_id, server.dealIds.A);
  assert.strictEqual(html.actor_username, server.usernames.admin);
  const after = JSON.parse(html.after_json);
  assert.deepStrictEqual(after, { kind: 'slides', file: htmlName, bytes: HTML_BYTES.length, sha256: sha256(HTML_BYTES) });
  const pdf = rows.find((r) => r.row_id === `slides/${path.basename(pdfUrl)}`);
  assert.ok(pdf, 'a row for the pdf slide');
  assert.deepStrictEqual(JSON.parse(pdf.after_json),
    { kind: 'slides', file: path.basename(pdfUrl), bytes: PDF_BYTES.length, sha256: sha256(PDF_BYTES) });
  assert.deepStrictEqual(await createdRows(server.dealIds.B), [], 'nothing was recorded for deal B');
  // The stored bytes hash to the recorded digest.
  const stored = fs.readFileSync(path.join(dealSlidesDir(server.dealIds.A), htmlName));
  assert.strictEqual(sha256(stored), after.sha256);
});

test('structural: the deal branch of POST /api/slides/upload rethrows a busy error before any local 500', () => {
  const src = fs.readFileSync(path.join(REPO, 'server.js'), 'utf8');
  const start = src.indexOf("app.post('/api/slides/upload'");
  assert.ok(start > -1, 'the route exists');
  const end = src.indexOf('\napp.', start + 10);
  const handler = src.slice(start, end === -1 ? undefined : end);
  const created = handler.indexOf("'deal-file-created'");
  assert.ok(created > -1, 'the handler records deal-file-created');
  const catchIdx = handler.indexOf('catch (e)', created);
  assert.ok(catchIdx > -1, "the deal branch's own catch follows the event write");
  const busy = handler.indexOf('isBusyError(e)) throw e', catchIdx);
  const fiveHundred = handler.indexOf('res.status(500)', catchIdx);
  assert.ok(busy > -1, 'the deal branch catch rethrows busy errors');
  assert.ok(fiveHundred > -1 && busy < fiveHundred, 'the busy rethrow comes before the local 500');
});

// ===========================================================================
// Task 3 - quota, refusals, real 409
// ===========================================================================

/** An HTML slide whose size is exactly `bytes` (an HTML comment padded with x). */
function htmlOfBytes(bytes) {
  const head = '<!doctype html><html><body><!--';
  const tail = '--><p>pad</p></body></html>';
  return head + 'x'.repeat(Math.max(0, bytes - head.length - tail.length)) + tail;
}

test('per-deal quota: MA_SLIDE_QUOTA_MB=1 - a full deal A refuses 413 slide-quota-exceeded while deal B and the demo lane still accept', async () => {
  quotaServer = await startFilesServer({ dir: DIR_QUOTA, mode: 'dev', env: { MA_SLIDE_QUOTA_MB: '1' } });
  const q = quotaServer;
  const demoDir = path.join(DIR_QUOTA, 'slides');
  const slidesA = path.join(q.dealsDir, `${q.dealIds.A}.files`, 'slides');
  const post = (token, body) => q.request('/api/slides/upload', { method: 'POST', token, body });

  const fill = await post('adminA', { filename: 'big.html', content: htmlOfBytes(Math.floor(0.9 * 1024 * 1024)) });
  assert.strictEqual(fill.status, 200, fill.text);
  const beforeA = listDir(slidesA);
  assert.strictEqual(beforeA.length, 1);

  const small = htmlOfBytes(Math.floor(0.2 * 1024 * 1024));
  const refused = await post('adminA', { filename: 'next.html', content: small });
  assert.strictEqual(refused.status, 413);
  assert.deepStrictEqual(refused.body, REFUSALS.quota, 'the exact fixed quota body');
  assert.deepStrictEqual(listDir(slidesA), beforeA, 'the refusal wrote nothing');

  // The demo lane (an unbound admin) is bounded by its OWN library, not by deal A.
  const demo = await post('admin', { filename: 'next.html', content: small });
  assert.strictEqual(demo.status, 200, demo.text);
  assert.match(demo.body.url, /^\/uploads\/slides\/[A-Za-z0-9._-]+\.html$/, 'the demo lane keeps the Phase 13 url shape');
  assert.strictEqual(listDir(demoDir).length, 1, 'the demo lane file is in the per-instance slides dir');
  assert.deepStrictEqual(listDir(slidesA), beforeA, 'the demo upload did not touch deal A');

  // The same admin session rebound to deal B has its own, empty store.
  const sel = await q.request('/api/deals/select', { method: 'POST', token: 'adminA', body: { dealId: q.dealIds.B } });
  assert.strictEqual(sel.status, 200, sel.text);
  const inB = await post('adminA', { filename: 'next.html', content: small });
  assert.strictEqual(inB.status, 200, inB.text);
  assert.match(inB.body.url, /^\/api\/files\/slides\/slidefile_[a-z0-9]+\.html$/);
  assert.strictEqual(listDir(path.join(q.dealsDir, `${q.dealIds.B}.files`, 'slides')).length, 1);
  assert.deepStrictEqual(listDir(slidesA), beforeA, 'deal A is still exactly what it was');
});

test('deal lane refusals: .svg, .exe, a PDF renamed .html and 10 MB + 1 answer the existing fixed bodies and add nothing to the deal dir', async () => {
  const slidesA = dealSlidesDir(server.dealIds.A);
  const before = listDir(slidesA);
  const rowsBefore = (await createdRows(server.dealIds.A)).length;

  const svg = await upload('adminA', { filename: 'x.svg', type: 'image/svg+xml', content: '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>' });
  assert.strictEqual(svg.status, 415);
  assert.deepStrictEqual(svg.body, REFUSALS.type);
  const exe = await upload('adminA', { filename: 'x.exe', type: 'application/x-msdownload', content: 'MZ not a slide' });
  assert.strictEqual(exe.status, 415);
  assert.deepStrictEqual(exe.body, REFUSALS.type);
  const polyglot = await upload('adminA', {
    filename: 'x.html', type: 'text/html', encoding: 'base64', content: Buffer.from('%PDF-1.4\n<script>1</script>').toString('base64'),
  });
  assert.strictEqual(polyglot.status, 415);
  assert.deepStrictEqual(polyglot.body, REFUSALS.type);
  const huge = await upload('adminA', { filename: 'huge.html', content: 'x'.repeat(10 * 1024 * 1024 + 1) });
  assert.strictEqual(huge.status, 413);
  assert.deepStrictEqual(huge.body, REFUSALS.tooLarge);

  assert.deepStrictEqual(listDir(slidesA), before, 'no refusal added a file to the deal slide dir');
  assert.strictEqual((await createdRows(server.dealIds.A)).length, rowsBefore, 'a refusal records no creation event');
});

test('real mode: an unbound admin upload is 409 exactly the dealRequired body, before the checker; nothing written under the data dir or public/', async () => {
  const lanes = { exclude: ['sent_emails', 'uploads'] };
  const publicBefore = publicTreeHash(undefined, lanes);
  realServer = await startFilesServer({ dir: DIR_REAL, mode: 'real' });
  const r = realServer;
  const marker = `SLIDE-REAL-MARKER-${crypto.randomBytes(6).toString('hex')}`;

  const refused = await r.request('/api/slides/upload', {
    method: 'POST', token: 'admin', body: { filename: 'deck.html', content: `<p>${marker}</p>` },
  });
  assert.strictEqual(refused.status, 409);
  assert.deepStrictEqual(refused.body, DEAL_REQUIRED);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(refused.body, 'conflict'), false, 'no `conflict` key (the client dialog keys on it)');

  // The checker never ran: an otherwise-invalid file is ALSO the 409, not a 415.
  const badType = await r.request('/api/slides/upload', { method: 'POST', token: 'admin', body: { filename: 'deck.exe', content: 'MZ' } });
  assert.strictEqual(badType.status, 409);
  assert.deepStrictEqual(badType.body, DEAL_REQUIRED);

  assert.strictEqual(fs.existsSync(path.join(r.dataDir, 'slides')), false, 'no per-instance slide directory was created');
  const stray = fs.existsSync(r.dealsDir) ? fs.readdirSync(r.dealsDir).filter((n) => n.endsWith('.files')) : [];
  assert.deepStrictEqual(stray, [], 'no deal file store was created by the refused upload');
  assert.deepStrictEqual(publicTreeContains(marker), [], 'nothing of this run reached public/');
  assert.strictEqual(publicTreeHash(undefined, lanes), publicBefore);

  // A deal-bound admin on the same real server stores into the deal store.
  const ok = await r.request('/api/slides/upload', { method: 'POST', token: 'adminA', body: { filename: 'deck.html', content: `<p>${marker}</p>` } });
  assert.strictEqual(ok.status, 200, ok.text);
  assert.match(ok.body.url, /^\/api\/files\/slides\/slidefile_[a-z0-9]+\.html$/);
  assert.ok(fs.existsSync(path.join(r.dealsDir, `${r.dealIds.A}.files`, 'slides', path.basename(ok.body.url))));
  assert.deepStrictEqual(publicTreeContains(marker), [], 'the deal slide is not under public/ either');
});

// ===========================================================================
// Task 3 - IN-PROCESS dev app: busy/failure clean-up, record delete
// ===========================================================================

const IP_DEAL = 'deal_f14slides';
const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);
createDealFixture({ controlConn, runtimeConn, dealId: IP_DEAL, members: [{ username: 'f14s-il', role: 'hrbp' }] });
const ipAdmin = sessionAs(runtimeConn, controlConn, { username: 'f14s-admin', role: 'admin' });
sessionsDb.bindSessionDeal(runtimeConn, ipAdmin, IP_DEAL);

const ipSlidesDir = path.join(process.env.MA_DEALS_DIR, `${IP_DEAL}.files`, 'slides');
async function ipBoot() {
  if (ipServer) return;
  fs.mkdirSync(process.env.MA_DEALS_DIR, { recursive: true });
  ipServer = await listenLocal(app);
  ipPort = ipServer.address().port;
}
function ip(method, p, token, body) {
  const headers = { 'Accept-Encoding': 'identity', Cookie: `ma_session=${token}` };
  let buf = null;
  if (body !== undefined) {
    buf = Buffer.from(JSON.stringify(body), 'utf8');
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = buf.length;
  }
  return rawRequest(ipPort, method, p, headers, buf);
}
/** A slide record planted straight into the deal database (below the API), like a legacy row. */
function insertSlideRecord(rec) {
  const conn = store.getOrOpenConnection(dbFiles.dealDbPath(IP_DEAL), dbFiles.DEAL_SCHEMA_PATH);
  const seq = conn.prepare('SELECT COALESCE(MAX(seq), -1) + 1 AS n FROM slides').get().n;
  conn.prepare('INSERT INTO slides (id, project_id, seq, data) VALUES (?, NULL, ?, ?)').run(rec.id, seq, JSON.stringify(rec));
}

test('busy audit write: the route answers the central 503 + Retry-After (never the local 500) and no unrecorded deal file is left behind', async () => {
  await ipBoot();
  const before = listDir(ipSlidesDir);
  const original = auditHook.recordSecurityEvent;
  let calls = 0;
  auditHook.recordSecurityEvent = function patched(event) {
    if (event && event.action === 'deal-file-created') {
      calls += 1;
      throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
    }
    return original.apply(this, arguments);
  };
  try {
    const res = await ip('POST', '/api/slides/upload', ipAdmin, { filename: 'busy.html', content: '<p>busy</p>' });
    assert.strictEqual(calls, 1, 'the creation event write was attempted exactly once');
    assert.strictEqual(res.status, 503, res.text);
    assert.deepStrictEqual(res.body, BUSY_BODY);
    assert.ok(res.headers['retry-after'], 'Retry-After is present');
    assert.deepStrictEqual(listDir(ipSlidesDir), before, 'the published file was removed - nothing unrecorded remains');
  } finally {
    auditHook.recordSecurityEvent = original;
  }
});

test('non-busy failure of the audit write: the local fixed 500 and no file left behind; the route then recovers', async () => {
  await ipBoot();
  const before = listDir(ipSlidesDir);
  const original = auditHook.recordSecurityEvent;
  auditHook.recordSecurityEvent = function patched(event) {
    if (event && event.action === 'deal-file-created') throw new Error('disk exploded');
    return original.apply(this, arguments);
  };
  try {
    const res = await ip('POST', '/api/slides/upload', ipAdmin, { filename: 'fail.html', content: '<p>fail</p>' });
    assert.strictEqual(res.status, 500, res.text);
    assert.deepStrictEqual(res.body, { error: 'Failed to save slide file.' });
    assert.deepStrictEqual(listDir(ipSlidesDir), before, 'no file left behind');
  } finally {
    auditHook.recordSecurityEvent = original;
  }
  const ok = await ip('POST', '/api/slides/upload', ipAdmin, { filename: 'ok.html', content: '<p>ok</p>' });
  assert.strictEqual(ok.status, 200, ok.text);
  assert.strictEqual(listDir(ipSlidesDir).length, before.length + 1);
  assert.strictEqual(dealFiles.unlinkDealFile(IP_DEAL, 'slides', path.basename(ok.body.url)), true);
});

test('record delete: the last record referencing a deal slide url removes the file (quota freed, GET -> 404); a shared url survives until the last record', async () => {
  await ipBoot();
  const baseline = dealFiles.kindBytes(IP_DEAL, 'slides');
  const up = await ip('POST', '/api/slides/upload', ipAdmin, { filename: 'keep.html', content: '<p>shared slide</p>' });
  assert.strictEqual(up.status, 200, up.text);
  const url = up.body.url;
  const name = path.basename(url);
  assert.ok(dealFiles.kindBytes(IP_DEAL, 'slides') > baseline, 'the slide counts against the deal quota');

  const r1 = await ip('POST', '/api/slides', ipAdmin, { url, label: 'first' });
  const r2 = await ip('POST', '/api/slides', ipAdmin, { url, label: 'second' });
  assert.strictEqual(r1.status, 200, r1.text);
  assert.strictEqual(r2.status, 200, r2.text);
  assert.notStrictEqual(r1.body.slide.id, r2.body.slide.id);

  const d1 = await ip('DELETE', `/api/slides/${r1.body.slide.id}`, ipAdmin);
  assert.strictEqual(d1.status, 200);
  assert.ok(fs.existsSync(path.join(ipSlidesDir, name)), 'the file survives while another record references the url');
  assert.strictEqual((await ip('GET', url, ipAdmin)).status, 200);

  const d2 = await ip('DELETE', `/api/slides/${r2.body.slide.id}`, ipAdmin);
  assert.strictEqual(d2.status, 200);
  assert.strictEqual(fs.existsSync(path.join(ipSlidesDir, name)), false, 'the last record delete removed the file');
  assert.strictEqual((await ip('GET', url, ipAdmin)).status, 404, 'the url is gone');
  assert.strictEqual(dealFiles.kindBytes(IP_DEAL, 'slides'), baseline, 'the quota is back to what it was');
});

test('hostile stored urls (trailing dot, ::$DATA, 8.3 name, backslash) unlink nothing; the records are removed and slidefile_a.html is byte-identical', async () => {
  await ipBoot();
  const real = 'slidefile_a.html';
  const bytes = Buffer.from('<p>must survive</p>', 'utf8');
  dealFiles.writeDealFile(IP_DEAL, 'slides', real, bytes);
  const hostile = [
    '/api/files/slides/slidefile_a.html.',
    '/api/files/slides/slidefile_a.html::$DATA',
    '/api/files/slides/SLIDEF~1.HTM',
    '/api/files/slides/..\\slidefile_a.html',
  ];
  const ids = hostile.map((url, i) => {
    const id = `slide_hostile${i}`;
    insertSlideRecord({ id, url, label: `hostile ${i}`, icon: 'x', pages: 'all' });
    return id;
  });
  const listed = await ip('GET', '/api/slides', ipAdmin);
  assert.strictEqual(listed.status, 200);
  for (const id of ids) assert.ok(listed.body.some((s) => s.id === id), `${id} is a stored record`);

  for (const id of ids) {
    const rm = await ip('DELETE', `/api/slides/${id}`, ipAdmin);
    assert.strictEqual(rm.status, 200, rm.text);
  }
  const after = await ip('GET', '/api/slides', ipAdmin);
  for (const id of ids) assert.ok(!after.body.some((s) => s.id === id), `${id} is gone`);
  assert.ok(fs.readFileSync(path.join(ipSlidesDir, real)).equals(bytes), 'slidefile_a.html is byte-identical');
  assert.ok(listDir(ipSlidesDir).includes(real));
  assert.strictEqual(dealFiles.unlinkDealFile(IP_DEAL, 'slides', real), true, 'cleanup through the sanctioned path');
});
