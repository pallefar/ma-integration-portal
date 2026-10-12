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

/** Run `fn` with console.error captured (the central 500 handler logs `err.stack` there). */
async function withConsoleErrorCaptured(fn) {
  const real = console.error;
  const lines = [];
  console.error = (...args) => { lines.push(args.map((a) => String(a)).join(' ')); };
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = real;
  }
}

test('delete: a NON-busy removal failure (EACCES) records deal-files-remove-failed, answers the generic 500 (not the retryable 503), logs no path; the deal stays registered and the retry completes', async () => {
  const id = makeDeal(newDealId('x'));
  const put = putThreeFiles(id);
  const dbPath = dbFiles.dealDbPath(id);

  const { result: out, lines } = await withConsoleErrorCaptured(
    () => withRmSyncFailing(id, 'EACCES', () => true, () => deleteDeal(id)));
  const failed = out.result;
  assert.ok(out.thrown() >= 1, 'the injected EACCES was reached');
  assert.strictEqual(failed.status, 500, failed.text);
  assert.deepStrictEqual(failed.json, { error: 'Internal server error' });
  assert.ok(!failed.headers.get('retry-after'), 'not the retryable busy answer');

  const rows = events(id, FILE_ACTIONS);
  assert.deepStrictEqual(rows.map((e) => e.action), ['deal-files-removed', 'deal-files-remove-failed'],
    'the trail never claims a removal without a failure row beside it');
  assert.deepStrictEqual(rows[0].after, { count: put.count, bytes: put.bytes, trigger: 'deal-delete' });
  assert.deepStrictEqual(rows[1].after, { trigger: 'deal-delete', code: 'EACCES' });
  assert.strictEqual(events(id, ['deal-delete']).length, 0, 'no deal-delete row for a delete that did not happen');

  const logged = lines.join('\n');
  assert.match(logged, /Unhandled route error/, 'the central handler logged the failure');
  assert.ok(!logged.includes(filesRoot(id)) && !logged.includes(TMP), 'the server log names no deal-store path');
  assert.ok(!logged.includes(id), 'the server log names no deal id');

  assert.ok(controlStore.getDeal(id), 'the deal is still registered');
  assert.ok(fs.existsSync(dbPath) && fs.existsSync(filesRoot(id)), 'database and files are still in place');

  const retry = await deleteDeal(id);
  assert.strictEqual(retry.status, 200, retry.text);
  assert.strictEqual(fs.existsSync(filesRoot(id)), false);
  assert.strictEqual(events(id, ['deal-delete']).length, 1);
  assert.deepStrictEqual(events(id, FILE_ACTIONS).map((e) => e.action),
    ['deal-files-removed', 'deal-files-remove-failed', 'deal-files-removed'],
    'the retry removal row follows the failure row, so the two removals are unambiguous');
  assertNoFileNames(id, put.names);
});

// --- Task 2: the DATA-04 purge removes the files, route = CLI --------------------

const PURGE_SEQ_ACTIONS = ['audit-partition-purged', 'audit-partition-purge-refused', 'audit-partition-purge-failed', ...FILE_ACTIONS];
const CLI_PATH = path.join(__dirname, '..', 'scripts', 'audit-admin.js');

/** Written into the temp dir: a Date shift (retention) and an EBUSY-once fs.rmSync for the CLI child. */
const PRELOAD = path.join(TMP, 'cli-preload.js');
fs.writeFileSync(PRELOAD, `'use strict';
const fs = require('fs');
const shift = Number(process.env.P14_CLOCK_SHIFT_MS || 0);
if (shift) {
  const RealDate = Date;
  global.Date = new Proxy(RealDate, {
    construct(target, args, newTarget) {
      return args.length === 0 ? new target(target.now() + shift) : Reflect.construct(target, args, newTarget);
    },
    get(target, prop) {
      if (prop === 'now') return () => target.now() + shift;
      return Reflect.get(target, prop, target);
    },
  });
}
const marker = process.env.P14_EBUSY_ONCE_MARKER;
if (marker) {
  const realRm = fs.rmSync;
  fs.rmSync = function patchedRmSync(p, ...rest) {
    if (typeof p === 'string' && p.endsWith('.files') && !fs.existsSync(marker)) {
      fs.writeFileSync(marker, 'thrown');
      const e = new Error("EBUSY: resource busy or locked, rmdir '" + p + "'");
      e.code = 'EBUSY';
      throw e;
    }
    return realRm.call(fs, p, ...rest);
  };
}
// A NON-busy removal failure (EACCES, ENOTEMPTY, ...): every removal of a <id>.files root throws it.
const failCode = process.env.P14_RM_FAIL_CODE;
if (failCode) {
  const realRmAlways = fs.rmSync;
  fs.rmSync = function failingRmSync(p, ...rest) {
    if (typeof p === 'string' && p.endsWith('.files')) {
      const e = new Error(failCode + ": simulated failure, rmdir '" + p + "'");
      e.code = failCode;
      throw e;
    }
    return realRmAlways.call(fs, p, ...rest);
  };
}
`);

function cli(args, extraEnv) {
  return spawnSync(process.execPath, ['-r', PRELOAD, CLI_PATH, ...args], {
    env: {
      ...process.env,
      MA_MODE: 'real',
      MA_AUDIT_RETENTION_DAYS: '1',
      P14_CLOCK_SHIFT_MS: String(2 * DAY_MS),
      ...(extraEnv || {}),
    },
    encoding: 'utf8',
  });
}

/** Archive, seal and export a deal's trail (the retention clock is NOT advanced here). */
async function preparedForPurge(label, withFiles) {
  const id = makeDealWithPartition(label, 3);
  const put = withFiles ? putThreeFiles(id) : null;
  controlStore.archiveDeal(id);
  const sealed = await seal(id);
  assert.strictEqual(sealed.status, 200, sealed.text);
  const exported = await exportJsonl(id);
  assert.strictEqual(exported.status, 200);
  return { id, put };
}

/** The purge-related control events of a deal as comparable `{ action, keys }` tuples (oldest first). */
function purgeSequence(id) {
  return events(id, PURGE_SEQ_ACTIONS).map((e) => ({ action: e.action, keys: Object.keys(e.after || {}).sort().join(',') }));
}

function retentionElapsed(fn) {
  const prevEnv = process.env.MA_AUDIT_RETENTION_DAYS;
  process.env.MA_AUDIT_RETENTION_DAYS = '1';
  app.auditClock = () => new Date(Date.now() + 2 * DAY_MS);
  const restore = () => {
    delete app.auditClock;
    if (prevEnv === undefined) delete process.env.MA_AUDIT_RETENTION_DAYS; else process.env.MA_AUDIT_RETENTION_DAYS = prevEnv;
  };
  return Promise.resolve().then(fn).then((v) => { restore(); return v; }, (e) => { restore(); throw e; });
}

test('purge (route): the files are removed inside the purge, after the partition file, with the event recorded first; a no-op rerun records no deal-files event', async () => {
  const { id, put } = await preparedForPurge('c', true);
  const partition = dbFiles.auditPartitionPath(id);
  assert.ok(fs.existsSync(partition) && fs.existsSync(filesRoot(id)));

  const realRecord = auditHook.recordSecurityEvent;
  const observed = [];
  auditHook.recordSecurityEvent = function watch(ev) {
    if (ev && ev.dealId === id && ev.action === 'deal-files-removed') {
      observed.push({
        filesRootExists: fs.existsSync(filesRoot(id)),
        partitionExists: fs.existsSync(partition),
        purgedRecorded: events(id, ['audit-partition-purged']).length,
      });
    }
    return realRecord.apply(this, arguments);
  };
  let res;
  try {
    res = await retentionElapsed(() => purge(id));
  } finally {
    auditHook.recordSecurityEvent = realRecord;
  }
  assert.strictEqual(res.status, 200, res.text);
  assert.strictEqual(res.json.success, true);
  assert.strictEqual(res.json.purged, true);
  assert.deepStrictEqual(res.json.files, { count: put.count, bytes: put.bytes });
  assert.strictEqual(fs.existsSync(filesRoot(id)), false, '<id>.files/ is gone');
  for (const suffix of ['', '-wal', '-shm']) assert.strictEqual(fs.existsSync(partition + suffix), false);

  assert.deepStrictEqual(observed, [{ filesRootExists: true, partitionExists: false, purgedRecorded: 1 }],
    'deal-files-removed is recorded after the partition is gone, before the first deal file is unlinked');
  const seq = events(id, ['audit-partition-purged', 'deal-files-removed']);
  assert.deepStrictEqual(seq.map((e) => e.action), ['audit-partition-purged', 'deal-files-removed']);
  assert.deepStrictEqual(seq[1].after, { count: put.count, bytes: put.bytes, trigger: 'audit-purge' });
  assertNoFileNames(id, put.names);

  // A rerun with nothing left is the unchanged no-partition refusal, and records no deal-files event.
  const refusedBefore = events(id, ['audit-partition-purge-refused']).length;
  const filesEventsBefore = events(id, FILE_ACTIONS).length;
  const again = await retentionElapsed(() => purge(id));
  assert.strictEqual(again.status, 409, again.text);
  assert.deepStrictEqual(again.json, {
    error: 'This deal has no audit trail on this host.', reason: 'no-partition',
  });
  assert.strictEqual(events(id, ['audit-partition-purge-refused']).length, refusedBefore + 1, 'the existing refusal row is still written');
  assert.strictEqual(events(id, FILE_ACTIONS).length, filesEventsBefore, 'no deal-files event for a no-op rerun');

  // Deleting the deal afterwards removes its database and records no deal-files event.
  const del = await deleteDeal(id);
  assert.strictEqual(del.status, 200, del.text);
  assert.strictEqual(fs.existsSync(dbFiles.dealDbPath(id)), false);
  assert.strictEqual(events(id, FILE_ACTIONS).length, filesEventsBefore, 'deleting a deal whose files are already gone records nothing');
});

test('purge (CLI): the same removal and the same event sequence as the route; a second run is REFUSED no-partition with no deal-files event', async () => {
  const route = await preparedForPurge('cr', true);
  const viaRoute = await retentionElapsed(() => purge(route.id));
  assert.strictEqual(viaRoute.status, 200, viaRoute.text);

  const d = await preparedForPurge('cd', true);
  assert.ok(fs.existsSync(filesRoot(d.id)));
  const r = cli(['purge', d.id, '--confirm', d.id]);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`^PURGED ${d.id} rows=\\d+ head=[0-9a-f]{64} sealedSha256=[0-9a-f]{64} exportSha256=[0-9a-f]{64} files=${d.put.count} bytes=${d.put.bytes}$`, 'm'));
  assert.strictEqual(fs.existsSync(filesRoot(d.id)), false, '<id>.files/ is gone');
  assert.strictEqual(fs.existsSync(dbFiles.auditPartitionPath(d.id)), false);

  const cliSeq = purgeSequence(d.id);
  assert.deepStrictEqual(cliSeq.map((e) => e.action), ['audit-partition-purged', 'deal-files-removed']);
  assert.deepStrictEqual(cliSeq, purgeSequence(route.id), 'CLI event sequence (actions and after keys) equals the route');
  const rows = events(d.id, ['deal-files-removed']);
  assert.deepStrictEqual(rows[0].after, { count: d.put.count, bytes: d.put.bytes, trigger: 'audit-purge' });
  assert.match(rows[0].actor_username, /^cli:/);
  assertNoFileNames(d.id, d.put.names);

  const second = cli(['purge', d.id, '--confirm', d.id]);
  assert.strictEqual(second.status, 1, second.stdout + second.stderr);
  assert.match(second.stderr, /REFUSED no-partition/);
  assert.strictEqual(events(d.id, FILE_ACTIONS).length, 1, 'no new deal-files event for the refused rerun');
});

test('purge (route, EBUSY once): 503 busy with the files left, then the rerun is the distinct finished-removal outcome with ONE rerun-finish event and no refusal row', async () => {
  const { id, put } = await preparedForPurge('e', true);
  let left = 1;
  const { result: busy, thrown } = await withRmSyncFailing(id, 'EBUSY', () => left-- > 0, () => retentionElapsed(() => purge(id)));
  assert.strictEqual(thrown(), 1);
  assert.strictEqual(busy.status, 503, busy.text);
  assert.deepStrictEqual(busy.json, BUSY_BODY);
  assert.ok(busy.headers.get('retry-after'));
  assert.ok(fs.existsSync(filesRoot(id)), 'the files are still there');
  assert.strictEqual(fs.existsSync(dbFiles.auditPartitionPath(id)), false, 'the partition itself was purged');
  assert.deepStrictEqual(purgeSequence(id).map((e) => e.action), ['audit-partition-purged', 'deal-files-removed', 'deal-files-remove-failed']);

  const refusedBefore = events(id, ['audit-partition-purge-refused']).length;
  const rerun = await retentionElapsed(() => purge(id));
  assert.strictEqual(rerun.status, 200, rerun.text);
  assert.deepStrictEqual(rerun.json, { success: true, purged: false, finishedRemoval: true, files: { count: put.count, bytes: put.bytes } });
  assert.strictEqual(fs.existsSync(filesRoot(id)), false, '<id>.files/ is gone after the rerun');
  const finish = events(id, ['deal-files-removed']).filter((e) => e.after && e.after.trigger === 'rerun-finish');
  assert.strictEqual(finish.length, 1, 'exactly one rerun-finish event');
  assert.deepStrictEqual(finish[0].after, { count: put.count, bytes: put.bytes, trigger: 'rerun-finish' });
  assert.strictEqual(events(id, ['audit-partition-purge-refused']).length, refusedBefore, 'no purge-refused row for the finishing rerun');

  const third = await retentionElapsed(() => purge(id));
  assert.strictEqual(third.status, 409, third.text);
  assert.strictEqual(third.json.reason, 'no-partition');
  assert.strictEqual(events(id, ['deal-files-removed']).length, 2, 'the third run records no deal-files event (audit-purge attempt + rerun-finish)');
  assert.strictEqual(events(id, ['deal-files-remove-failed']).length, 1);
  assertNoFileNames(id, put.names);
});

test('purge (CLI, EBUSY once): exit 2 busy, then exit 0 FINISHED-REMOVAL with the same single rerun-finish event as the route; a third run is REFUSED no-partition', async () => {
  const routeSide = await preparedForPurge('er', true);
  let left = 1;
  await withRmSyncFailing(routeSide.id, 'EBUSY', () => left-- > 0, () => retentionElapsed(() => purge(routeSide.id)));
  const routeRerun = await retentionElapsed(() => purge(routeSide.id));
  assert.strictEqual(routeRerun.status, 200, routeRerun.text);
  assert.strictEqual((await retentionElapsed(() => purge(routeSide.id))).status, 409);

  const f = await preparedForPurge('ef', true);
  const marker = path.join(TMP, `ebusy-${f.id}.marker`);
  const first = cli(['purge', f.id, '--confirm', f.id], { P14_EBUSY_ONCE_MARKER: marker });
  assert.strictEqual(first.status, 2, first.stdout + first.stderr);
  assert.match(first.stderr, /busy|held open/i);
  assert.ok(fs.existsSync(marker), 'the injected EBUSY was reached');
  assert.ok(fs.existsSync(filesRoot(f.id)), 'the files are still there');
  assert.strictEqual(fs.existsSync(dbFiles.auditPartitionPath(f.id)), false, 'the partition was purged before the busy exit');

  const rerun = cli(['purge', f.id, '--confirm', f.id], { P14_EBUSY_ONCE_MARKER: marker });
  assert.strictEqual(rerun.status, 0, rerun.stdout + rerun.stderr);
  assert.match(rerun.stdout, new RegExp(`^FINISHED-REMOVAL ${f.id} files=${f.put.count} bytes=${f.put.bytes} \\(the audit trail was already purged; its remaining deal files were removed\\)$`, 'm'));
  assert.doesNotMatch(rerun.stdout, /^PURGED /m);
  assert.strictEqual(fs.existsSync(filesRoot(f.id)), false);
  const finish = events(f.id, ['deal-files-removed']).filter((e) => e.after && e.after.trigger === 'rerun-finish');
  assert.strictEqual(finish.length, 1, 'exactly one rerun-finish event');
  assert.deepStrictEqual(finish[0].after, { count: f.put.count, bytes: f.put.bytes, trigger: 'rerun-finish' });

  const third = cli(['purge', f.id, '--confirm', f.id], { P14_EBUSY_ONCE_MARKER: marker });
  assert.strictEqual(third.status, 1, third.stdout + third.stderr);
  assert.match(third.stderr, /REFUSED no-partition/);

  // Route and CLI produced the same sequence: purged, files-removed, remove-failed, files-removed (rerun-finish), refused.
  const cliSeq = purgeSequence(f.id);
  assert.deepStrictEqual(cliSeq.map((e) => e.action), [
    'audit-partition-purged', 'deal-files-removed', 'deal-files-remove-failed', 'deal-files-removed', 'audit-partition-purge-refused',
  ]);
  assert.deepStrictEqual(cliSeq, purgeSequence(routeSide.id));
  assertNoFileNames(f.id, f.put.names);
});

test('purge (route, EACCES): a NON-busy removal failure answers the generic 500 with a failure row after the removal row; the rerun is finished-removal', async () => {
  const { id, put } = await preparedForPurge('ax', true);
  const { result: out, lines } = await withConsoleErrorCaptured(
    () => withRmSyncFailing(id, 'EACCES', () => true, () => retentionElapsed(() => purge(id))));
  const failed = out.result;
  assert.ok(out.thrown() >= 1, 'the injected EACCES was reached');
  assert.strictEqual(failed.status, 500, failed.text);
  assert.deepStrictEqual(failed.json, { error: 'Internal server error' });
  assert.ok(!failed.headers.get('retry-after'), 'not the retryable busy answer');
  assert.ok(fs.existsSync(filesRoot(id)), 'the files are still there');
  assert.strictEqual(fs.existsSync(dbFiles.auditPartitionPath(id)), false, 'the partition itself was purged');
  assert.deepStrictEqual(purgeSequence(id).map((e) => e.action), ['audit-partition-purged', 'deal-files-removed', 'deal-files-remove-failed']);
  const failure = events(id, ['deal-files-remove-failed']);
  assert.deepStrictEqual(failure[0].after, { trigger: 'audit-purge', code: 'EACCES' });
  const logged = lines.join('\n');
  assert.ok(!logged.includes(filesRoot(id)) && !logged.includes(TMP), 'the server log names no deal-store path');

  const rerun = await retentionElapsed(() => purge(id));
  assert.strictEqual(rerun.status, 200, rerun.text);
  assert.deepStrictEqual(rerun.json, { success: true, purged: false, finishedRemoval: true, files: { count: put.count, bytes: put.bytes } });
  assert.strictEqual(fs.existsSync(filesRoot(id)), false);
  assert.deepStrictEqual(purgeSequence(id).map((e) => e.action),
    ['audit-partition-purged', 'deal-files-removed', 'deal-files-remove-failed', 'deal-files-removed']);
  assertNoFileNames(id, put.names);
});

test('purge (CLI, EACCES): a NON-busy removal failure exits 2 printing the error CODE only (no path, no id, no busy text); the failure row is recorded and the rerun is FINISHED-REMOVAL', async () => {
  const f = await preparedForPurge('cx', true);
  const first = cli(['purge', f.id, '--confirm', f.id], { P14_RM_FAIL_CODE: 'EACCES' });
  assert.strictEqual(first.status, 2, first.stdout + first.stderr);
  assert.match(first.stderr, /^audit-admin failed: EACCES$/m, 'a fixed message: the code only');
  assert.ok(!first.stderr.includes(TMP) && !first.stderr.includes(filesRoot(f.id)) && !first.stderr.includes(f.id), 'stderr names no path or id');
  assert.doesNotMatch(first.stderr, /busy|held open/i, 'not the retryable busy wording');
  assert.doesNotMatch(first.stdout, /^PURGED /m);
  assert.ok(fs.existsSync(filesRoot(f.id)), 'the files are still there');
  assert.strictEqual(fs.existsSync(dbFiles.auditPartitionPath(f.id)), false, 'the partition was purged before the failure');
  assert.deepStrictEqual(purgeSequence(f.id).map((e) => e.action), ['audit-partition-purged', 'deal-files-removed', 'deal-files-remove-failed']);
  assert.deepStrictEqual(events(f.id, ['deal-files-remove-failed'])[0].after, { trigger: 'audit-purge', code: 'EACCES' });

  const rerun = cli(['purge', f.id, '--confirm', f.id]);
  assert.strictEqual(rerun.status, 0, rerun.stdout + rerun.stderr);
  assert.match(rerun.stdout, new RegExp(`^FINISHED-REMOVAL ${f.id} files=${f.put.count} bytes=${f.put.bytes} `, 'm'));
  assert.strictEqual(fs.existsSync(filesRoot(f.id)), false);
  assertNoFileNames(f.id, f.put.names);
});

test('purge: a deal that never had files, and the legacy partition, record no deal-files event and purge exactly as before', async () => {
  const bare = await preparedForPurge('nf', false);
  const res = await retentionElapsed(() => purge(bare.id));
  assert.strictEqual(res.status, 200, res.text);
  assert.strictEqual(res.json.purged, true);
  assert.deepStrictEqual(res.json.files, { count: 0, bytes: 0 });
  assert.deepStrictEqual(events(bare.id, FILE_ACTIONS), []);

  // `legacy` (plan 12-13's pre-partition rows): never a deal id, never has a file store.
  const strayRoot = path.join(dbFiles.DEALS_DIR, 'legacy.files');
  fs.mkdirSync(path.join(strayRoot, 'communications'), { recursive: true });
  const stray = path.join(strayRoot, 'communications', 'comm_stray.html');
  fs.writeFileSync(stray, 'synthetic stray');
  const auditChain = require('../db/auditChain.js');
  const legacyFile = dbFiles.auditPartitionPath('legacy');
  assert.strictEqual(fs.existsSync(legacyFile), false, 'no legacy partition exists in this temp audit dir yet');
  const conn = dbFiles.openDbFile(legacyFile, dbFiles.AUDIT_PARTITION_SCHEMA_PATH);
  try {
    auditChain.appendChained(conn, [{
      ts: new Date(1700000000000).toISOString(), actor_username: 'legacy', actor_role: 'hrbp', db_kind: 'deal',
      deal_id: 'legacy', action: 'insert', collection: 'alerts', row_id: 'alert_legacy_1', after_json: JSON.stringify({ i: 1 }),
    }], { partitionId: 'legacy' });
  } finally {
    conn.close();
  }
  const sealed = await seal('legacy');
  assert.strictEqual(sealed.status, 200, sealed.text);
  assert.strictEqual((await exportJsonl('legacy')).status, 200);
  const out = await retentionElapsed(() => purge('legacy'));
  assert.strictEqual(out.status, 200, out.text);
  assert.strictEqual(out.json.purged, true);
  assert.deepStrictEqual(out.json.files, { count: 0, bytes: 0 });
  assert.deepStrictEqual(events('legacy', FILE_ACTIONS), []);
  assert.strictEqual(fs.readFileSync(stray, 'utf8'), 'synthetic stray', 'a stray legacy.files directory is never touched');
  assert.strictEqual(fs.existsSync(legacyFile), false);
});

test('purge: a deal with files but no audit partition and no recorded purge is only REFUSED - its files are never touched by a refusal', async () => {
  const id = makeDeal(newDealId('np'));
  const put = putThreeFiles(id);
  assert.strictEqual(fs.existsSync(dbFiles.auditPartitionPath(id)), false);
  assert.strictEqual(events(id, ['audit-partition-purged']).length, 0);

  const res = await retentionElapsed(() => purge(id));
  assert.strictEqual(res.status, 409, res.text);
  assert.strictEqual(res.json.reason, 'no-partition');
  assert.strictEqual(events(id, ['audit-partition-purge-refused']).length, 1);
  assert.deepStrictEqual(events(id, FILE_ACTIONS), [], 'a refusal records no deal-files event');
  assert.strictEqual(dealFiles.kindBytes(id, 'communications') + dealFiles.kindBytes(id, 'media') + dealFiles.kindBytes(id, 'slides'), put.bytes,
    'every file is still on disk');

  const viaCli = cli(['purge', id, '--confirm', id]);
  assert.strictEqual(viaCli.status, 1, viaCli.stdout + viaCli.stderr);
  assert.match(viaCli.stderr, /REFUSED no-partition/);
  assert.ok(fs.existsSync(filesRoot(id)), 'the CLI refusal leaves the files too');
  assert.deepStrictEqual(events(id, FILE_ACTIONS), []);
});

test('purge: structural - the removal lives inside purgePartition and is not reachable from a timer; route and CLI add no second remover', () => {
  const root = path.join(__dirname, '..');
  const strip = (src) => src.replace(/^\s*\/\/.*$/gm, '');
  const lifecycleSrc = strip(fs.readFileSync(path.join(root, 'db', 'auditLifecycle.js'), 'utf8'));
  assert.match(lifecycleSrc, /removeDealFiles\(partitionId,[^)]*trigger: 'audit-purge'/s);
  assert.match(lifecycleSrc, /removeDealFiles\(partitionId,[^)]*trigger: 'rerun-finish'/s);
  const serverSrc = strip(fs.readFileSync(path.join(root, 'server.js'), 'utf8'));
  assert.strictEqual((serverSrc.match(/\bremoveDealFiles\(/g) || []).length, 1, 'server.js removes deal files only in the deal delete route');
  const cliSrc = strip(fs.readFileSync(CLI_PATH, 'utf8'));
  assert.ok(!/removeDealFiles/.test(cliSrc), 'the CLI never removes files itself - purgePartition does');
});
