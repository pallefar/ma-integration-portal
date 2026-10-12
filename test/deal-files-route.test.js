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
// The child server is booted with isolated MA_* paths (test/helpers/
// deal-files-server.js); the committed data/ and public/ trees are never
// written (publicTreeHash() before === after).

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startFilesServer, publicTreeHash } = require('./helpers/deal-files-server');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-route-'));
const POSIX = process.platform !== 'win32';

// D-14-02, verbatim (communications).
const COMM_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'";
const COMM_URL_RE = /^\/api\/files\/communications\/comm_[a-z0-9]+\.html$/;
const ABSENT_HEADERS = ['content-security-policy-report-only', 'etag', 'last-modified', 'accept-ranges', 'content-range'];

const SEND_BODY = {
  sender: 'files-il',
  senderRole: 'hrbp',
  recipientType: 'all',
  recipientEmail: 'team@example.test',
  recipientName: 'Deal Team',
  subject: 'Day 1 announcement draft',
  template: 'custom',
  body: 'Synthetic body for the deal-files tracer.',
};

let server;
let publicBefore;
let sent; // the 201 `communication` record
let storedPath;

test.before(async () => {
  publicBefore = publicTreeHash();
  server = await startFilesServer({ dir: DIR, mode: 'real' });
});

test.after(async () => {
  if (server) await server.stop();
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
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
  // Nothing was written under the static tree for this deal.
  assert.strictEqual(fs.existsSync(path.join(__dirname, '..', 'public', 'sent_emails', fileName)), false);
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
  assert.strictEqual(publicTreeHash(), publicBefore);
});
