// SAFE-04 / D-14-05 (Phase 14, plan 14-09): a deal's FILES leave the host with the
// deal. Two end-of-life paths, one audited removal (db/dealFiles.js
// removeDealFiles):
//
//   1. DELETE /api/admin/deals/:id   sessions released -> files removed -> registry
//      row + <id>.db. The `deal-files-removed` row is recorded BEFORE the first
//      unlink and BEFORE `deal-delete`; a Windows-style EBUSY/EPERM answers the
//      fixed busy 503 and leaves the deal registered and its database in place.
//   2. the DATA-04 purge (db/auditLifecycle.js purgePartition) - the same code
//      behind POST /api/admin/deals/:id/audit/purge and
//      `node scripts/audit-admin.js purge`, so the console and the CLI can never
//      differ. A failed post-purge removal is finished by a rerun that is a
//      DISTINCT outcome (`finished-removal`), not a no-op refusal (W-7).
//
// Boots the real requireable app against an ISOLATED temp set (MA_* paths); the
// committed data/*.db and data/deals are never opened. Every deal, partition and
// file lives under os.tmpdir(). `app.auditClock` (test-only, ignored in real
// mode) provides the "retention elapsed" clock for the route; the CLI child gets
// the same shift from a preload written into the temp dir.
//
// node:test - run via `node --test test/deal-files-lifecycle.test.js`.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { listenLocal } = require('./helpers/listen-local');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-lifecycle-'));
process.env.MA_CONTROL_DB_PATH = path.join(TMP, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(TMP, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(TMP, 'demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(TMP, 'audit.db');
process.env.MA_DEALS_DIR = path.join(TMP, 'deals');
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'MA_AUDIT_DIR', 'DEMO_OPEN', 'ADMIN_TOKEN', 'MA_AUDIT_RETENTION_DAYS']) delete process.env[key];

const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const resolver = require('../db/resolver.js');
const controlStore = require('../db/controlStore.js');
const auditHook = require('../db/auditHook.js');
const dealFiles = require('../db/dealFiles.js');
const app = require('../server.js');
const { createDealFixture } = require('./helpers/deal-fixture');
const { sessionAs } = require('./helpers/seed-identity');

const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);
const DAY_MS = 24 * 60 * 60 * 1000;
const BUSY_BODY = { error: 'Server is busy. Please try again.' };

const adminToken = sessionAs(runtimeConn, controlConn, { username: 'dflcadmin', role: 'admin' });
let server = null;
let base = '';

test.before(async () => {
  server = await listenLocal(app);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  delete app.auditClock;
  delete process.env.MA_AUDIT_RETENTION_DAYS;
  if (server) server.close();
  try { app.denialAuditor.stopSweeper(); } catch (e) { /* ignore */ }
  try { app.fileReadAuditor.stopSweeper(); } catch (e) { /* ignore */ }
  try { auditHook.closeAuditConnection(); } catch (e) { /* ignore */ }
  try {
    const dir = dbFiles.AUDIT_DIR;
    for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      try { fs.chmodSync(path.join(dir, name), 0o600); } catch (e) { /* ignore */ }
    }
  } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

// --- fixtures / helpers -------------------------------------------------------

function newDealId(tag) {
  return 'deal_dfl' + (tag || '') + crypto.randomBytes(4).toString('hex');
}

function mint(prefix, ext) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
}

/** A registered deal (registry row + <id>.db). */
function makeDeal(dealId) {
  createDealFixture({ controlConn, runtimeConn, dealId, members: [{ username: 'karen', role: 'hrbp' }] });
  return dealId;
}

/** Three files in the deal's store: one comm, one media, one slide. */
function putThreeFiles(dealId) {
  const specs = [
    ['communications', mint('comm', 'html'), Buffer.from('<html><body>synthetic comm body</body></html>')],
    ['media', mint('media', 'png'), Buffer.from('synthetic media bytes 0123456789')],
    ['slides', mint('slidefile', 'html'), Buffer.from('<html><body>synthetic slide</body></html>')],
  ];
  let bytes = 0;
  const names = [];
  for (const [kind, name, buf] of specs) {
    dealFiles.writeDealFile(dealId, kind, name, buf);
    bytes += buf.length;
    names.push(name, name.replace(/\.[a-z]+$/, ''));
  }
  return { count: specs.length, bytes, names };
}

/** A deal with a hash-chained audit partition (a few audited writes), like the lifecycle suites. */
function makeDealWithPartition(label, writes) {
  const dealId = makeDeal(newDealId(label));
  const fakeReq = { baseUrl: '/api', path: '/whatever', portalUser: { username: 'karen', role: 'hrbp', dealId, sessionId: 'sess_karen' } };
  for (let i = 0; i < (writes || 2); i += 1) {
    const resolved = resolver.resolveDatabase(fakeReq);
    const conn = store.getOrOpenConnection(resolved.dbPath, resolved.schemaPath);
    store.runWithDb({
      conn, kind: resolved.kind, dealId: resolved.dealId, dbPath: resolved.dbPath,
      actor: { username: 'karen', role: 'hrbp', sessionId: 'sess_karen' }, request: { method: 'TEST', path: '/whatever', ip: null },
    }, () => {
      const db = store.readDb();
      db.alerts = db.alerts.concat([{ id: `alert_${label}_${i}`, title: `${label} files-lifecycle marker ${i}`, severity: 'low' }]);
      store.writeDb(db);
    });
  }
  return dealId;
}

async function call(method, urlPath, token, body) {
  const headers = {};
  if (token) headers.Cookie = `ma_session=${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${urlPath}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
  return { status: res.status, headers: res.headers, text, json };
}

const deleteDeal = (id, token) => call('DELETE', `/api/admin/deals/${id}`, token || adminToken, { confirm: id });
const seal = (id) => call('POST', `/api/admin/deals/${id}/audit/seal`, adminToken, { confirm: id });
const purge = (id) => call('POST', `/api/admin/deals/${id}/audit/purge`, adminToken, { confirm: id });
const exportJsonl = (id) => call('GET', `/api/admin/deals/${id}/audit/export`, adminToken);

/** Control events of a deal, oldest first, optionally only `actions`. */
function events(dealId, actions) {
  return auditHook.findControlEvents({ dealId, action: actions });
}

const FILE_ACTIONS = ['deal-files-removed', 'deal-files-remove-failed'];
const ALL_LIFECYCLE = ['audit-partition-purged', 'audit-partition-purge-failed', 'audit-partition-purge-refused',
  ...FILE_ACTIONS, 'deal-delete'];

function filesRoot(dealId) {
  return dbFiles.dealFilesDir(dealId);
}

/**
 * Run `fn` with fs.rmSync throwing `code` for any path under `<dealId>.files`
 * while `armed()` is true (a Windows handle held by another process). Everything
 * else passes straight through.
 */
async function withRmSyncFailing(dealId, code, armed, fn) {
  const real = fs.rmSync;
  const marker = `${dealId}.files`;
  let thrown = 0;
  fs.rmSync = function patched(p, ...rest) {
    if (typeof p === 'string' && p.includes(marker) && armed()) {
      thrown += 1;
      const err = new Error(`${code}: resource busy or locked, rmdir '${p}'`);
      err.code = code;
      throw err;
    }
    return real.call(fs, p, ...rest);
  };
  try {
    return { result: await fn(), thrown: () => thrown };
  } finally {
    fs.rmSync = real;
  }
}

/** Every control row of the deal, serialised: nothing in it may name a file. */
function assertNoFileNames(dealId, names) {
  const blob = JSON.stringify(auditHook.findControlEvents({ dealId }));
  for (const n of names) assert.ok(!blob.includes(n), `an audit row names a deal file (${n.slice(0, 8)}...)`);
}

// --- Task 1 (tracer): DELETE removes the files, event first, before the database --

test('delete (tracer): <id>.files/ is removed BEFORE <id>.db, with one counts-only event recorded before any unlink and before deal-delete', async () => {
  const id = makeDeal(newDealId('t'));
  const put = putThreeFiles(id);
  const dbPath = dbFiles.dealDbPath(id);
  assert.ok(fs.existsSync(filesRoot(id)) && fs.existsSync(dbPath));

  // Observe the recorder: when `deal-files-removed` is written, every file and
  // the database must still be on disk (event first, files second, database last).
  const realRecord = auditHook.recordSecurityEvent;
  const seen = [];
  auditHook.recordSecurityEvent = function observed(ev) {
    if (ev && ev.dealId === id && (ev.action === 'deal-files-removed' || ev.action === 'deal-delete')) {
      seen.push({
        action: ev.action,
        filesStillThere: dealFiles.kindBytes(id, 'communications') + dealFiles.kindBytes(id, 'media') + dealFiles.kindBytes(id, 'slides'),
        dbStillThere: fs.existsSync(dbPath),
        registered: !!controlStore.getDeal(id),
      });
    }
    return realRecord.apply(this, arguments);
  };
  let res;
  try {
    res = await deleteDeal(id);
  } finally {
    auditHook.recordSecurityEvent = realRecord;
  }
  assert.strictEqual(res.status, 200, res.text);
  assert.deepStrictEqual(res.json, { success: true });
  assert.strictEqual(fs.existsSync(filesRoot(id)), false, '<id>.files/ is gone');
  assert.strictEqual(fs.existsSync(dbPath), false, '<id>.db is gone');
  assert.strictEqual(controlStore.getDeal(id), null);

  assert.deepStrictEqual(seen.map((s) => s.action), ['deal-files-removed', 'deal-delete'], 'the files event precedes deal-delete');
  assert.strictEqual(seen[0].filesStillThere, put.bytes, 'the files event is recorded before the first unlink');
  assert.strictEqual(seen[0].dbStillThere, true);
  assert.strictEqual(seen[0].registered, true);
  assert.strictEqual(seen[1].filesStillThere, 0, 'by the time deal-delete is recorded the files are already gone');
  assert.strictEqual(seen[1].registered, false, 'and so is the registry row (the delete route records deal-delete last)');

  const ev = events(id, ['deal-files-removed', 'deal-delete', 'deal-files-remove-failed']);
  assert.deepStrictEqual(ev.map((e) => e.action), ['deal-files-removed', 'deal-delete']);
  assert.deepStrictEqual(ev[0].after, { count: put.count, bytes: put.bytes, trigger: 'deal-delete' });
  assert.strictEqual(ev[0].actor_username, 'dflcadmin');
  assertNoFileNames(id, put.names);
});

test('delete: a deal with no files directory is deleted with no deal-files event', async () => {
  const id = makeDeal(newDealId('n'));
  assert.strictEqual(fs.existsSync(filesRoot(id)), false);
  const res = await deleteDeal(id);
  assert.strictEqual(res.status, 200, res.text);
  assert.strictEqual(fs.existsSync(dbFiles.dealDbPath(id)), false);
  assert.deepStrictEqual(events(id, FILE_ACTIONS), []);
  assert.strictEqual(events(id, ['deal-delete']).length, 1);
});

test('delete: EBUSY while removing the files -> fixed busy 503 + Retry-After, the deal stays registered with its database; the retry completes', async () => {
  const id = makeDeal(newDealId('b'));
  const put = putThreeFiles(id);
  const dbPath = dbFiles.dealDbPath(id);

  const { result: busy, thrown } = await withRmSyncFailing(id, 'EBUSY', () => true, () => deleteDeal(id));
  assert.ok(thrown() >= 1, 'the injected EBUSY was reached');
  assert.strictEqual(busy.status, 503, busy.text);
  assert.deepStrictEqual(busy.json, BUSY_BODY);
  assert.ok(busy.headers.get('retry-after'), 'Retry-After is set');

  const failed = events(id, FILE_ACTIONS);
  assert.deepStrictEqual(failed.map((e) => e.action), ['deal-files-removed', 'deal-files-remove-failed']);
  assert.deepStrictEqual(failed[0].after, { count: put.count, bytes: put.bytes, trigger: 'deal-delete' });
  assert.deepStrictEqual(failed[1].after, { trigger: 'deal-delete', code: 'EBUSY' });
  assert.strictEqual(events(id, ['deal-delete']).length, 0, 'no deal-delete row for a delete that did not happen');

  assert.ok(controlStore.getDeal(id), 'the deal is still registered');
  assert.ok(fs.existsSync(dbPath), '<id>.db is still in place');
  assert.ok(fs.existsSync(filesRoot(id)), 'the files are still there');
  const list = await call('GET', '/api/deals', adminToken);
  assert.strictEqual(list.status, 200, list.text);
  const listed = Array.isArray(list.json) ? list.json : (list.json && list.json.deals) || [];
  assert.ok(listed.some((d) => d.id === id), 'GET /api/deals still lists the deal');

  const retry = await deleteDeal(id);
  assert.strictEqual(retry.status, 200, retry.text);
  assert.strictEqual(fs.existsSync(filesRoot(id)), false);
  assert.strictEqual(fs.existsSync(dbPath), false);
  assert.strictEqual(controlStore.getDeal(id), null);
  assert.strictEqual(events(id, ['deal-delete']).length, 1);
  assertNoFileNames(id, put.names);
});

// <<TASK 2 ROWS>>
