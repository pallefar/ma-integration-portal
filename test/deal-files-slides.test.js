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
// Every request uses `Accept-Encoding: identity` (the helper's default) so the
// app-wide compression() middleware cannot change the header set or the bytes.

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { startFilesServer } = require('./helpers/deal-files-server');
const { SLIDE_SANDBOX_CSP } = require('../lib/slideUpload.js');

const REPO = path.join(__dirname, '..');
const SLIDE_URL_RE = /^\/api\/files\/slides\/slidefile_[a-z0-9]+\.html$/;
const PDF_URL_RE = /^\/api\/files\/slides\/slidefile_[a-z0-9]+\.pdf$/;
const PDF_BYTES = Buffer.from('%PDF-1.4\n%synthetic slide fixture\n', 'latin1');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-slides-'));
let server;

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
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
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
