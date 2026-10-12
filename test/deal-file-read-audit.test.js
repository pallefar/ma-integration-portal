'use strict';
// SAFE-04 / D-14-03 (plan 14-01, Task 3): the windowed deal-file READ audit.
//
// Unit: lib/fileReadAudit.js with an injected clock and a recording `write` -
// first read -> one row, the rest of the window -> none, the expiry writes the
// FOLDED row then a new immediate row, a sweep flushes and deletes, a throwing
// write leaves the state untouched, the key map is capped (overflow is written,
// untracked, never dropped).
//
// Route (in-process dev app, deal-bound IL, `app.fileReadClock` stepped): the
// same sequence observed in audit.db; a busy audit write answers the central
// 503 with ZERO file bytes; unknown-id / wrong-deal / demo-store reads write no
// row; the clock seam is ignored in real mode.
//
// Isolated temp MA_* paths; the committed data/ and public/ trees are never written.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-file-read-audit-'));
process.env.MA_CONTROL_DB_PATH = path.join(TMP, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(TMP, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(TMP, 'demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(TMP, 'audit.db');
process.env.MA_DEALS_DIR = path.join(TMP, 'deals');
process.env.MA_SLIDES_UPLOAD_DIR = path.join(TMP, 'slides');
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'DEMO_OPEN', 'ADMIN_TOKEN']) delete process.env[key];

const { createFileReadAuditor } = require('../lib/fileReadAudit.js');
const { rawRequest } = require('./helpers/deal-files-server');
const { listenLocal } = require('./helpers/listen-local');
const { createDealFixture } = require('./helpers/deal-fixture');
const { sessionAs } = require('./helpers/seed-identity');
const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const auditHook = require('../db/auditHook.js');
const dealFiles = require('../db/dealFiles.js');
const app = require('../server.js');

const MIN = 60 * 1000;
const WINDOW = 15 * MIN;

test.after(async () => {
  if (srv) await new Promise((resolve) => srv.close(resolve));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

// ---------------------------------------------------------------------------
// unit: lib/fileReadAudit.js
// ---------------------------------------------------------------------------

function harness(opts) {
  const rows = [];
  let t = 1000000;
  const fail = { on: false };
  const auditor = createFileReadAuditor({
    windowMs: WINDOW,
    now: () => t,
    write: (ev) => {
      if (fail.on) { const e = new Error('busy'); e.code = 'SQLITE_BUSY'; throw e; }
      rows.push(ev);
    },
    ...(opts || {}),
  });
  return { auditor, rows, fail, advance: (ms) => { t += ms; }, at: () => t };
}
const actor = { username: 'il', role: 'hrbp', sessionId: 's1' };
const read = (a, over) => a.record({
  actor, dealId: 'deal_a', kind: 'communications', file: 'comm_x.html',
  request: { method: 'GET', path: '/api/files/communications/comm_x.html', ip: '127.0.0.1' }, ...(over || {}),
});

test('unit: one read -> one row naming actor, deal and <kind>/<file>; 99 more inside the window -> no rows', () => {
  const h = harness();
  assert.strictEqual(read(h.auditor), true);
  assert.strictEqual(h.rows.length, 1);
  const row = h.rows[0];
  assert.strictEqual(row.action, 'deal-file-read');
  assert.strictEqual(row.dealId, 'deal_a');
  assert.strictEqual(row.subject, 'communications/comm_x.html');
  assert.deepStrictEqual(row.actor, { username: 'il', role: 'hrbp', sessionId: 's1' });
  assert.deepStrictEqual(row.after, { kind: 'communications', file: 'comm_x.html', count: 1 });
  assert.deepStrictEqual(row.request, { method: 'GET', path: '/api/files/communications/comm_x.html', ip: '127.0.0.1' });
  for (let i = 0; i < 99; i += 1) { h.advance(1000); assert.strictEqual(read(h.auditor), false); }
  assert.strictEqual(h.rows.length, 1, '99 reads inside 15 min added 0 rows');
});

test('unit: the first read after the window writes the FOLDED row (count 99) and then a new immediate row', () => {
  const h = harness();
  read(h.auditor);
  for (let i = 0; i < 99; i += 1) { h.advance(1000); read(h.auditor); }
  h.advance(WINDOW); // the window opened 99 s ago has now expired
  assert.strictEqual(read(h.auditor), true);
  assert.strictEqual(h.rows.length, 3);
  assert.strictEqual(h.rows[1].after.folded, true);
  assert.strictEqual(h.rows[1].after.count, 99);
  assert.strictEqual(h.rows[1].after.kind, 'communications');
  assert.strictEqual(h.rows[1].after.file, 'comm_x.html');
  assert.ok(!Number.isNaN(Date.parse(h.rows[1].after.windowStartedAt)), 'folded row names its window start');
  assert.deepStrictEqual(h.rows[2].after, { kind: 'communications', file: 'comm_x.html', count: 1 });
  // and the NEW window folds again
  h.advance(1000);
  assert.strictEqual(read(h.auditor), false);
  assert.strictEqual(h.rows.length, 3);
});

test('unit: an expired window with no folded reads writes just the immediate row (no empty folded row)', () => {
  const h = harness();
  read(h.auditor);
  h.advance(WINDOW + 1);
  read(h.auditor);
  assert.strictEqual(h.rows.length, 2);
  assert.ok(h.rows.every((r) => !r.after.folded));
});

test('unit: keys are actor + deal + kind + file - another actor, deal, kind or file has its own window', () => {
  const h = harness();
  read(h.auditor);
  read(h.auditor, { actor: { username: 'pmo', role: 'pmo' } });
  read(h.auditor, { dealId: 'deal_b' });
  read(h.auditor, { kind: 'media', file: 'media_x.png' });
  read(h.auditor, { file: 'comm_y.html' });
  assert.strictEqual(h.rows.length, 5);
  assert.strictEqual(h.auditor.size(), 5);
});

test('unit: a sweep after expiry flushes folded counts and deletes the entry; the next read opens with an immediate row', () => {
  const h = harness();
  read(h.auditor);
  read(h.auditor); read(h.auditor); read(h.auditor); // 3 folded
  assert.strictEqual(h.auditor.sweep(), 0, 'nothing is expired yet');
  h.advance(WINDOW + 1);
  assert.strictEqual(h.auditor.sweep(), 1, 'one folded row flushed');
  assert.strictEqual(h.rows.length, 2);
  assert.deepStrictEqual({ folded: h.rows[1].after.folded, count: h.rows[1].after.count }, { folded: true, count: 3 });
  assert.strictEqual(h.auditor.size(), 0, 'the entry is gone');
  assert.strictEqual(read(h.auditor), true, 'the next read writes an immediate row');
  assert.strictEqual(h.rows.length, 3);
  assert.deepStrictEqual(h.rows[2].after, { kind: 'communications', file: 'comm_x.html', count: 1 });
});

test('unit: flushAll writes every pending count now and zeroes it', () => {
  const h = harness();
  read(h.auditor); read(h.auditor); read(h.auditor);
  read(h.auditor, { file: 'comm_z.html' });
  assert.strictEqual(h.auditor.flushAll(), 1);
  assert.strictEqual(h.rows[h.rows.length - 1].after.count, 2);
  assert.strictEqual(h.auditor.flushAll(), 0, 'nothing pending the second time');
});

test('unit: NO SWALLOW - a throwing write propagates and leaves state unadvanced (folded count intact, no row lost)', () => {
  const h = harness();
  read(h.auditor);
  read(h.auditor); read(h.auditor); // 2 folded
  h.advance(WINDOW + 1);
  h.fail.on = true;
  assert.throws(() => read(h.auditor), (e) => e.code === 'SQLITE_BUSY');
  assert.strictEqual(h.rows.length, 1, 'no row was written');
  h.fail.on = false;
  assert.strictEqual(read(h.auditor), true);
  assert.strictEqual(h.rows.length, 3, 'the retry wrote the folded row (2) and then the immediate row');
  assert.strictEqual(h.rows[1].after.count, 2);
  assert.strictEqual(h.rows[1].after.folded, true);
  assert.strictEqual(h.rows[2].after.count, 1);

  // a NEW key whose first write fails is not recorded: the retry still writes it
  const h2 = harness();
  h2.fail.on = true;
  assert.throws(() => read(h2.auditor));
  assert.strictEqual(h2.auditor.size(), 0);
  h2.fail.on = false;
  assert.strictEqual(read(h2.auditor), true);
  assert.strictEqual(h2.rows.length, 1);
});

test('unit: the folded row is never written twice when the immediate row after it fails', () => {
  const rows = [];
  let t = 1000000;
  let writes = 0;
  let failAt = null;
  const auditor = createFileReadAuditor({
    windowMs: WINDOW,
    now: () => t,
    write: (ev) => {
      writes += 1;
      if (writes === failAt) { const e = new Error('busy'); e.code = 'SQLITE_BUSY'; throw e; }
      rows.push(ev);
    },
  });
  read(auditor);                // write 1: the immediate row
  read(auditor); read(auditor); // 2 folded
  t += WINDOW + 1;
  failAt = writes + 2;          // the folded row (next write) lands, the immediate row after it fails
  assert.throws(() => read(auditor), (e) => e.code === 'SQLITE_BUSY');
  assert.strictEqual(rows.filter((r) => r.after.folded).length, 1, 'the folded row is already durable');
  assert.strictEqual(read(auditor), true, 'the retry writes the immediate row');
  assert.strictEqual(rows.filter((r) => r.after.folded).length, 1, 'and does NOT write the folded row a second time');
  assert.strictEqual(rows.length, 3);
  assert.deepStrictEqual(rows[2].after, { kind: 'communications', file: 'comm_x.html', count: 1 });
});

test('unit: the key map is capped - an overflow read is written immediately with untracked:true and never inserted', () => {
  const h = harness({ maxKeys: 2 });
  read(h.auditor, { file: 'comm_1.html' });
  read(h.auditor, { file: 'comm_2.html' });
  assert.strictEqual(h.auditor.size(), 2);
  assert.strictEqual(read(h.auditor, { file: 'comm_3.html' }), true);
  assert.strictEqual(h.rows.length, 3, 'the overflow read was written, not dropped');
  assert.deepStrictEqual(h.rows[2].after, { kind: 'communications', file: 'comm_3.html', count: 1, untracked: true });
  assert.strictEqual(h.auditor.size(), 2, 'the map did not grow');
  // an untracked key is not windowed: its next read writes again (bounded memory over bounded rows)
  read(h.auditor, { file: 'comm_3.html' });
  assert.strictEqual(h.rows.length, 4);
  // tracked keys keep their windows
  read(h.auditor, { file: 'comm_1.html' });
  assert.strictEqual(h.rows.length, 4);
});

test('unit: startSweeper is idempotent and stoppable; `write` is required', () => {
  const h = harness();
  h.auditor.startSweeper();
  h.auditor.startSweeper();
  h.auditor.stopSweeper();
  h.auditor.stopSweeper();
  assert.throws(() => createFileReadAuditor({}), /`write` is required/);
});

// ---------------------------------------------------------------------------
// route: in-process dev app
// ---------------------------------------------------------------------------

const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);
const DEAL = 'deal_auditroute1';
const OTHER = 'deal_auditroute2';
const fx = createDealFixture({ controlConn, runtimeConn, dealId: DEAL, members: [{ username: 'au-il', role: 'hrbp' }] });
const fxOther = createDealFixture({ controlConn, runtimeConn, dealId: OTHER, members: [{ username: 'au-il-b', role: 'hrbp' }] });
const unbound = sessionAs(runtimeConn, controlConn, { username: 'au-unbound', role: 'admin' });
const IL = fx.tokens['au-il'];
const IL_B = fxOther.tokens['au-il-b'];

const F1 = 'comm_au0file0001.html';
const F2 = 'comm_au0file0002.html';
const BODY1 = '<p>audit-route file one</p>';
const BODY2 = '<p>audit-route file two - must not leave on a busy audit write</p>';

function plant(name, body) {
  dealFiles.writeDealFile(DEAL, 'communications', name, Buffer.from(body, 'utf8'));
  const id = name.replace(/\.html$/, '');
  const conn = store.getOrOpenConnection(dbFiles.dealDbPath(DEAL), dbFiles.DEAL_SCHEMA_PATH);
  const seq = conn.prepare('SELECT COALESCE(MAX(seq), -1) + 1 AS n FROM communications').get().n;
  conn.prepare('INSERT INTO communications (id, project_id, seq, data) VALUES (?, NULL, ?, ?)')
    .run(id, seq, JSON.stringify({ id, htmlEmailPath: `/api/files/communications/${name}` }));
}

let srv;
let port;
let clock = Date.parse('2030-01-01T00:00:00Z');
async function get(p, token, method) {
  return rawRequest(port, method || 'GET', p, { 'Accept-Encoding': 'identity', Cookie: `ma_session=${token}` });
}
function readRows() {
  return auditHook.queryAudit({ dealId: DEAL, limit: 500 })
    .filter((r) => r.action === 'deal-file-read')
    .sort((a, b) => a.id - b.id)
    .map((r) => ({ subject: r.row_id, actor: r.actor_username, after: JSON.parse(r.after_json) }));
}

test('route: first read -> 1 row; 99 more inside 15 min -> 0; the first read after the window writes the folded row then a new row', async () => {
  plant(F1, BODY1);
  plant(F2, BODY2);
  srv = await listenLocal(app);
  port = srv.address().port;
  app.fileReadClock = () => clock;

  assert.deepStrictEqual(readRows(), []);
  const first = await get(`/api/files/communications/${F1}`, IL);
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.text, BODY1);
  let rows = readRows();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].subject, `communications/${F1}`);
  assert.strictEqual(rows[0].actor, 'au-il');
  assert.deepStrictEqual(rows[0].after, { kind: 'communications', file: F1, count: 1 });

  for (let i = 0; i < 99; i += 1) {
    clock += 1000;
    const r = await get(`/api/files/communications/${F1}`, IL, i % 2 ? 'HEAD' : 'GET');
    assert.strictEqual(r.status, 200);
  }
  assert.strictEqual(readRows().length, 1, '99 more reads inside the window add 0 rows');

  clock += WINDOW; // past the window
  const later = await get(`/api/files/communications/${F1}`, IL);
  assert.strictEqual(later.status, 200);
  rows = readRows();
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[1].after.folded, true);
  assert.strictEqual(rows[1].after.count, 99);
  assert.deepStrictEqual(rows[2].after, { kind: 'communications', file: F1, count: 1 });
});

test('route: a busy audit write answers the central 503 with the JSON body only - zero file bytes - and the retry writes the row', async () => {
  const original = auditHook.recordSecurityEvent;
  const before = readRows().filter((r) => r.subject === `communications/${F2}`).length;
  assert.strictEqual(before, 0);
  auditHook.recordSecurityEvent = () => { const e = new Error('simulated busy'); e.code = 'SQLITE_BUSY'; throw e; };
  let res;
  try {
    res = await get(`/api/files/communications/${F2}`, IL);
  } finally {
    auditHook.recordSecurityEvent = original;
  }
  assert.strictEqual(res.status, 503);
  assert.deepStrictEqual(res.body, { error: 'Server is busy. Please try again.' });
  assert.strictEqual(res.headers['retry-after'], '1');
  assert.ok(!res.text.includes('audit-route file two'), 'not one byte of the file left the server');
  assert.strictEqual(res.headers['content-disposition'], undefined);
  assert.strictEqual(res.headers['content-security-policy-report-only'], undefined);

  const retry = await get(`/api/files/communications/${F2}`, IL);
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(retry.text, BODY2);
  assert.strictEqual(readRows().filter((r) => r.subject === `communications/${F2}`).length, 1, 'exactly one row for the file');
});

test('route: unknown-id, wrong-deal and demo-store reads write 0 rows', async () => {
  const rowsBefore = readRows().length;
  const unknown = await get('/api/files/communications/comm_au0unknown01.html', IL);
  assert.strictEqual(unknown.status, 404);
  const wrongDeal = await get(`/api/files/communications/${F1}`, IL_B); // bound to the OTHER deal
  assert.strictEqual(wrongDeal.status, 404);
  const demo = await get(`/api/files/communications/${F1}`, unbound);
  assert.strictEqual(demo.status, 404);
  const badName = await get('/api/files/communications/not-a-minted-name.html', IL);
  assert.strictEqual(badName.status, 404);
  assert.strictEqual(readRows().length, rowsBefore);
  // and the other deal's partition got no row for A's file either
  const otherRows = auditHook.queryAudit({ dealId: OTHER, limit: 500 }).filter((r) => r.action === 'deal-file-read');
  assert.deepStrictEqual(otherRows, []);
});

test('route: the clock seam is ignored in real-deal mode (structural) and the auditor hangs off app', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /!dbFiles\.IS_REAL_MODE && typeof app\.fileReadClock === 'function'/,
    'the clock override is consulted only outside real mode');
  assert.strictEqual(typeof app.fileReadAuditor.record, 'function');
  assert.strictEqual(typeof app.fileReadAuditor.flushAll, 'function');
});
