'use strict';
// SAFE-04 / D-14-01, D-14-05 (plan 14-01, Task 3): the deal FILE store API that
// every later Phase 14 plan calls - path building, write, unlink, byte counting,
// audited removal of a whole deal's files - and the demo-lane directory override.
//
// Isolated temp MA_* paths (the committed data/ and public/ trees are never
// written). The deal-file directory of a deal is `<MA_DEALS_DIR>/<id>.files`.

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-store-'));
const SENT_DIR = path.join(TMP, 'demo-sent-emails');
process.env.MA_CONTROL_DB_PATH = path.join(TMP, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(TMP, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(TMP, 'demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(TMP, 'audit.db');
process.env.MA_DEALS_DIR = path.join(TMP, 'deals');
process.env.MA_SLIDES_UPLOAD_DIR = path.join(TMP, 'slides');
process.env.MA_DEMO_SENT_EMAILS_DIR = SENT_DIR;
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'DEMO_OPEN', 'ADMIN_TOKEN']) delete process.env[key];

const Database = require('better-sqlite3');
const { rawRequest } = require('./helpers/deal-files-server');
const { listenLocal } = require('./helpers/listen-local');
const { createDealFixture } = require('./helpers/deal-fixture');
const { sessionAs } = require('./helpers/seed-identity');
const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const sessionsDb = require('../db/sessions.js');
const dealFiles = require('../db/dealFiles.js');
const app = require('../server.js');

const REPO = path.join(__dirname, '..');
const POSIX = process.platform !== 'win32';
const D1 = 'deal_stor0001';
const D2 = 'deal_stor0002';
const D3 = 'deal_stor0003';

test.after(async () => {
  if (srv) await new Promise((resolve) => srv.close(resolve));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

function lsRecursive(dir) {
  const out = [];
  (function walk(d, rel) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r); else out.push(r);
    }
  }(dir, ''));
  return out.sort();
}

// ---------------------------------------------------------------------------
// dbFiles.dealFilesDir
// ---------------------------------------------------------------------------

test('dealFilesDir: builds <DEALS_DIR>/<id>.files[/<kind>]; throws for a bad id or an unknown kind, never sanitises', () => {
  assert.strictEqual(dbFiles.dealFilesDir(D1), path.join(dbFiles.DEALS_DIR, `${D1}.files`));
  assert.strictEqual(dbFiles.dealFilesDir(D1, 'media'), path.join(dbFiles.DEALS_DIR, `${D1}.files`, 'media'));
  for (const kind of dbFiles.DEAL_FILE_KINDS) assert.ok(dbFiles.dealFilesDir(D1, kind).endsWith(`${D1}.files${path.sep}${kind}`));
  assert.deepStrictEqual([...dbFiles.DEAL_FILE_KINDS], ['communications', 'media', 'slides']);
  for (const bad of ['legacy', 'DEAL_stor0001', 'Deal_x', 'deal_', 'deal_a/../b', '../deal_x', 'deal_a.b', '', null, undefined, 5, 'deal_x\u0000']) {
    assert.throws(() => dbFiles.dealFilesDir(bad), /rejected invalid dealId/, JSON.stringify(bad));
  }
  for (const badKind of ['Media', 'uploads', '../x', '', 'communications/..', null, 5]) {
    assert.throws(() => dbFiles.dealFilesDir(D1, badKind), /rejected invalid file kind/, JSON.stringify(badKind));
  }
});

// ---------------------------------------------------------------------------
// writeDealFile
// ---------------------------------------------------------------------------

test('writeDealFile: no-overwrite publish, 0600/0700, sha256 + bytes, no temp left, bad input throws before any write', () => {
  const buf = Buffer.from('<p>stored</p>', 'utf8');
  const out = dealFiles.writeDealFile(D1, 'communications', 'comm_w0001.html', buf);
  assert.strictEqual(out.path, path.join(dbFiles.dealFilesDir(D1, 'communications'), 'comm_w0001.html'));
  assert.strictEqual(out.bytes, buf.length);
  assert.strictEqual(out.sha256, crypto.createHash('sha256').update(buf).digest('hex'));
  assert.ok(fs.readFileSync(out.path).equals(buf));
  if (POSIX) {
    assert.strictEqual(fs.statSync(out.path).mode & 0o777, 0o600);
    assert.strictEqual(fs.statSync(path.dirname(out.path)).mode & 0o777, 0o700);
    assert.strictEqual(fs.statSync(dbFiles.dealFilesDir(D1)).mode & 0o777, 0o700);
  }
  assert.deepStrictEqual(fs.readdirSync(path.dirname(out.path)), ['comm_w0001.html'], 'no temp file is left behind');

  // never replaces an existing file: the second publish fails EEXIST, the first bytes survive, no temp left
  assert.throws(() => dealFiles.writeDealFile(D1, 'communications', 'comm_w0001.html', Buffer.from('other')), (e) => e.code === 'EEXIST');
  assert.ok(fs.readFileSync(out.path).equals(buf));
  assert.deepStrictEqual(fs.readdirSync(path.dirname(out.path)), ['comm_w0001.html']);

  // bad input is refused before anything is created
  const before = lsRecursive(dbFiles.DEALS_DIR);
  assert.throws(() => dealFiles.writeDealFile('legacy', 'communications', 'comm_w0002.html', buf), /rejected invalid dealId/);
  assert.throws(() => dealFiles.writeDealFile(D1, 'nope', 'comm_w0002.html', buf), /invalid file kind/);
  assert.throws(() => dealFiles.writeDealFile(D1, 'communications', 'COMM_w0002.html', buf), /server-minted/);
  assert.throws(() => dealFiles.writeDealFile(D1, 'communications', '../comm_w0002.html', buf), /server-minted/);
  assert.throws(() => dealFiles.writeDealFile(D1, 'media', 'comm_w0002.html', buf), /server-minted/);
  assert.throws(() => dealFiles.writeDealFile(D1, 'communications', 'comm_w0002.html', 'a string'), /Buffer/);
  assert.deepStrictEqual(lsRecursive(dbFiles.DEALS_DIR), before);
});

test('writeDealFile: a failing write removes its temp and rethrows (no servable fragment)', () => {
  const dir = dbFiles.dealFilesDir(D1, 'media');
  const real = fs.fsyncSync;
  fs.fsyncSync = () => { const e = new Error('simulated ENOSPC'); e.code = 'ENOSPC'; throw e; };
  try {
    assert.throws(() => dealFiles.writeDealFile(D1, 'media', 'media_w0001.png', Buffer.from('x')), (e) => e.code === 'ENOSPC');
  } finally {
    fs.fsyncSync = real;
  }
  assert.deepStrictEqual(fs.readdirSync(dir), [], 'neither the final name nor a temp is left');
});

// ---------------------------------------------------------------------------
// unlinkDealFile / kindBytes
// ---------------------------------------------------------------------------

test('unlinkDealFile: removes only a regex-valid regular file inside the kind dir; a symlink is untouched', { skip: !POSIX }, () => {
  const dir = dbFiles.dealFilesDir(D2, 'media');
  dealFiles.writeDealFile(D2, 'media', 'media_u0001.png', Buffer.from('png'));
  assert.strictEqual(dealFiles.unlinkDealFile(D2, 'media', 'media_u0001.png'), true);
  assert.strictEqual(fs.existsSync(path.join(dir, 'media_u0001.png')), false);
  assert.strictEqual(dealFiles.unlinkDealFile(D2, 'media', 'media_u0001.png'), false, 'already gone');

  // a symlink standing in for a file: not followed, not unlinked
  const outside = path.join(TMP, 'outside-secret.txt');
  fs.writeFileSync(outside, 'secret');
  fs.symlinkSync(outside, path.join(dir, 'media_u0002.png'));
  assert.strictEqual(dealFiles.unlinkDealFile(D2, 'media', 'media_u0002.png'), false);
  assert.ok(fs.existsSync(outside), 'the symlink target is untouched');
  assert.ok(fs.lstatSync(path.join(dir, 'media_u0002.png')).isSymbolicLink(), 'the link itself is untouched');

  // a directory with a valid-looking name
  fs.mkdirSync(path.join(dir, 'media_u0003.png'));
  assert.strictEqual(dealFiles.unlinkDealFile(D2, 'media', 'media_u0003.png'), false);
  assert.ok(fs.statSync(path.join(dir, 'media_u0003.png')).isDirectory());

  // a name that fails the regex / traversal / wrong kind / wrong id: false, nothing touched
  fs.writeFileSync(path.join(dbFiles.dealFilesDir(D2), 'keep.txt'), 'keep');
  for (const [id, kind, name] of [
    [D2, 'media', '../keep.txt'], [D2, 'media', 'MEDIA_u0001.PNG'], [D2, 'media', 'comm_u0001.html'],
    [D2, 'nope', 'media_u0001.png'], ['legacy', 'media', 'media_u0001.png'], [D2, 'media', 'media_u0001.png.'],
  ]) {
    assert.strictEqual(dealFiles.unlinkDealFile(id, kind, name), false, `${id}/${kind}/${name}`);
  }
  assert.ok(fs.existsSync(path.join(dbFiles.dealFilesDir(D2), 'keep.txt')));
});

test('unlinkDealFile: a failed unlink logs one counts-only line that names no file', { skip: !POSIX }, () => {
  dealFiles.writeDealFile(D2, 'communications', 'comm_u0100.html', Buffer.from('x'));
  const lines = [];
  const realWarn = console.warn;
  const realUnlink = fs.unlinkSync;
  console.warn = (...a) => { lines.push(a.join(' ')); };
  fs.unlinkSync = () => { const e = new Error('simulated'); e.code = 'EBUSY'; throw e; };
  let result;
  try {
    result = dealFiles.unlinkDealFile(D2, 'communications', 'comm_u0100.html');
  } finally {
    fs.unlinkSync = realUnlink;
    console.warn = realWarn;
  }
  assert.strictEqual(result, false);
  assert.strictEqual(lines.length, 1);
  assert.match(lines[0], /EBUSY/);
  assert.ok(!/comm_u0100|deal_stor|\.html/.test(lines[0]), `the line must not name a file or deal: ${lines[0]}`);
  assert.strictEqual(dealFiles.unlinkDealFile(D2, 'communications', 'comm_u0100.html'), true);
});

test('removeOnFailure: a successful record write keeps the file; a throwing one removes it and rethrows the SAME error', () => {
  const keep = dealFiles.writeDealFile(D2, 'communications', 'comm_f0001.html', Buffer.from('keep'));
  assert.strictEqual(dealFiles.removeOnFailure(D2, 'communications', 'comm_f0001.html', () => 'recorded'), 'recorded');
  assert.ok(fs.existsSync(keep.path));

  const drop = dealFiles.writeDealFile(D2, 'communications', 'comm_f0002.html', Buffer.from('drop'));
  const boom = Object.assign(new Error('busy'), { code: 'SQLITE_BUSY' });
  let caught;
  try {
    dealFiles.removeOnFailure(D2, 'communications', 'comm_f0002.html', () => { throw boom; });
  } catch (e) { caught = e; }
  assert.strictEqual(caught, boom, 'the original error object is rethrown untouched');
  assert.strictEqual(fs.existsSync(drop.path), false, 'the stored file was removed');
  assert.ok(fs.existsSync(keep.path), 'another file of the deal is untouched');
});

test('kindBytes: sums regular files with minted names; dot/temp files, strays and an absent dir count 0', () => {
  assert.strictEqual(dealFiles.kindBytes(D3, 'media'), 0, 'absent directory');
  dealFiles.writeDealFile(D3, 'media', 'media_k0001.png', Buffer.alloc(100));
  dealFiles.writeDealFile(D3, 'media', 'media_k0002.pdf', Buffer.alloc(250));
  const dir = dbFiles.dealFilesDir(D3, 'media');
  fs.writeFileSync(path.join(dir, '.media_k0003.png.deadbeef.tmp'), Buffer.alloc(9999));
  fs.writeFileSync(path.join(dir, 'notes.txt'), Buffer.alloc(7777));
  assert.strictEqual(dealFiles.kindBytes(D3, 'media'), 350);
  assert.strictEqual(dealFiles.kindBytes(D3, 'slides'), 0, 'another kind of the same deal');
  assert.throws(() => dealFiles.kindBytes('legacy', 'media'), /rejected invalid dealId/);
});

// ---------------------------------------------------------------------------
// removeDealFiles
// ---------------------------------------------------------------------------

test('removeDealFiles: ONE event BEFORE the first unlink (counts, no names), the root is removed, a repeat is a no-op', () => {
  const id = 'deal_stor0010';
  dealFiles.writeDealFile(id, 'communications', 'comm_r0001.html', Buffer.alloc(10));
  dealFiles.writeDealFile(id, 'media', 'media_r0001.png', Buffer.alloc(20));
  dealFiles.writeDealFile(id, 'media', 'media_r0002.pdf', Buffer.alloc(30));
  dealFiles.writeDealFile(id, 'slides', 'slidefile_r0001.html', Buffer.alloc(40));
  const root = dbFiles.dealFilesDir(id);
  const events = [];
  const out = dealFiles.removeDealFiles(id, {
    trigger: 'deal-delete',
    recordEvent: (ev) => {
      assert.ok(fs.existsSync(root), 'the event is recorded while the files still exist');
      assert.strictEqual(lsRecursive(root).length, 4, 'nothing has been unlinked yet');
      events.push(ev);
    },
  });
  assert.deepStrictEqual(out, { removed: true, count: 4, bytes: 100 });
  assert.strictEqual(events.length, 1, 'exactly one event');
  assert.strictEqual(events[0].action, 'deal-files-removed');
  assert.deepStrictEqual(events[0].after, { count: 4, bytes: 100, trigger: 'deal-delete' });
  assert.ok(!/comm_r|media_r|slidefile_r|\.html|\.png|\.pdf/.test(JSON.stringify(events[0])), 'the event names no file');
  assert.strictEqual(fs.existsSync(root), false, 'the whole <id>.files root is gone');

  const again = [];
  assert.deepStrictEqual(dealFiles.removeDealFiles(id, { trigger: 'audit-purge', recordEvent: (e) => again.push(e) }), { removed: false });
  assert.deepStrictEqual(again, [], 'a second call records nothing');
});

test('removeDealFiles: `legacy`, a malformed id and an absent root are a silent no-op (no event, no throw)', () => {
  const events = [];
  const rec = (e) => events.push(e);
  for (const id of ['legacy', 'DEAL_x', '../deal_x', 'deal_', '', null, undefined, 'deal_stor9999']) {
    assert.deepStrictEqual(dealFiles.removeDealFiles(id, { trigger: 'rerun-finish', recordEvent: rec }), { removed: false }, String(id));
  }
  assert.deepStrictEqual(events, []);
});

test('removeDealFiles: EBUSY/EPERM records deal-files-remove-failed then throws a SQLITE_BUSY_FSLOCK error (central 503)', () => {
  const id = 'deal_stor0011';
  dealFiles.writeDealFile(id, 'communications', 'comm_b0001.html', Buffer.alloc(5));
  const events = [];
  const real = fs.rmSync;
  fs.rmSync = () => { const e = new Error('simulated EBUSY'); e.code = 'EBUSY'; throw e; };
  let thrown;
  try {
    dealFiles.removeDealFiles(id, { trigger: 'audit-purge', recordEvent: (e) => events.push(e) });
  } catch (e) {
    thrown = e;
  } finally {
    fs.rmSync = real;
  }
  assert.ok(thrown, 'throws');
  assert.strictEqual(thrown.code, 'SQLITE_BUSY_FSLOCK');
  assert.ok(thrown.code.startsWith('SQLITE_BUSY'), 'the central isBusyError() prefix test matches');
  assert.strictEqual(thrown.cause && thrown.cause.code, 'EBUSY');
  assert.ok(!/comm_b0001|deal_stor/.test(thrown.message), 'the error names no file or deal');
  assert.deepStrictEqual(events.map((e) => e.action), ['deal-files-removed', 'deal-files-remove-failed']);
  assert.deepStrictEqual(events[1].after, { trigger: 'audit-purge', code: 'EBUSY' });
  // the retry (lock released) finishes the job
  const retry = dealFiles.removeDealFiles(id, { trigger: 'audit-purge', recordEvent: () => {} });
  assert.strictEqual(retry.removed, true);
});

/** Run removeDealFiles() with fs.rmSync throwing `code` (message embeds the absolute store path, like Node's). */
function removeWithRmSyncFailing(id, code, trigger) {
  const root = dbFiles.dealFilesDir(id);
  const events = [];
  const real = fs.rmSync;
  fs.rmSync = () => {
    const e = new Error(`${code}: simulated failure, rmdir '${root}'`);
    if (code !== null) e.code = code;
    throw e;
  };
  let thrown;
  try {
    dealFiles.removeDealFiles(id, { trigger, recordEvent: (e) => events.push(e) });
  } catch (e) {
    thrown = e;
  } finally {
    fs.rmSync = real;
  }
  return { thrown, events, root };
}

/** True when `text` contains a POSIX or Windows absolute path (a segment opened by `/`, `\` or `X:\`). */
function hasAbsolutePath(text) {
  return /(?:^|[\s'"(])(?:[A-Za-z]:)?[\\/]\S/.test(text);
}

test('removeDealFiles: EPERM keeps the busy contract (failure row + SQLITE_BUSY_FSLOCK), same as EBUSY', () => {
  const id = 'deal_stor0013';
  dealFiles.writeDealFile(id, 'media', 'media_p0001.png', Buffer.alloc(5));
  const { thrown, events } = removeWithRmSyncFailing(id, 'EPERM', 'deal-delete');
  assert.ok(thrown, 'throws');
  assert.strictEqual(thrown.code, 'SQLITE_BUSY_FSLOCK');
  assert.strictEqual(thrown.cause && thrown.cause.code, 'EPERM');
  assert.deepStrictEqual(events.map((e) => e.action), ['deal-files-removed', 'deal-files-remove-failed']);
  assert.deepStrictEqual(events[1].after, { trigger: 'deal-delete', code: 'EPERM' });
  assert.strictEqual(dealFiles.removeDealFiles(id, { trigger: 'deal-delete', recordEvent: () => {} }).removed, true);
});

for (const [n, code] of [[14, 'EACCES'], [15, 'ENOTEMPTY'], [16, 'EIO']]) {
  test(`removeDealFiles: a non-busy ${code} records deal-files-remove-failed {trigger, code}, stays a REAL failure (never the busy 503 mapping) and names no path`, () => {
    const id = `deal_stor00${n}`;
    dealFiles.writeDealFile(id, 'communications', `comm_n00${n}.html`, Buffer.alloc(5));
    const { thrown, events, root } = removeWithRmSyncFailing(id, code, 'audit-purge');
    assert.ok(thrown, 'throws');

    // the removal row precedes the failure row; the failure row carries trigger + code only
    assert.deepStrictEqual(events.map((e) => e.action), ['deal-files-removed', 'deal-files-remove-failed']);
    assert.deepStrictEqual(events[1].after, { trigger: 'audit-purge', code });

    // not the retryable mapping: the central isBusyError() prefix test must NOT match, so the route answers 500
    assert.notStrictEqual(thrown.code, 'SQLITE_BUSY_FSLOCK');
    assert.ok(!String(thrown.code).startsWith('SQLITE_BUSY'), 'not mapped to the 503 busy class');
    assert.strictEqual(thrown.code, code, 'the original code survives for the caller');

    // (c) nothing a route or the CLI prints carries an absolute path, a deal id or a file name
    const firstLine = String(thrown.stack).split('\n')[0];
    for (const text of [thrown.message, firstLine]) {
      assert.ok(!hasAbsolutePath(text), `message carries an absolute path: ${text}`);
      assert.ok(!text.includes(root) && !text.includes(TMP), 'message names the store root');
      assert.ok(!/deal_stor|comm_n00/.test(text), 'message names the deal or a file');
    }
    assert.ok(!String(thrown.stack).includes(TMP), 'the stack (what the central handler logs) names no deal-store path');

    // the files are still there and the retry finishes the job
    assert.ok(fs.existsSync(root), 'the store is still on disk');
    assert.strictEqual(dealFiles.removeDealFiles(id, { trigger: 'rerun-finish', recordEvent: () => {} }).removed, true);
    assert.strictEqual(fs.existsSync(root), false);
  });
}

test('removeDealFiles: an error with no usable code, or a code that is not a plain token, is recorded as UNKNOWN (never echoed)', () => {
  const mk =(id) => dealFiles.writeDealFile(id, 'media', 'media_u0001.png', Buffer.alloc(5));

  mk('deal_stor0018');
  const a = removeWithRmSyncFailing('deal_stor0018', null, 'deal-delete');
  assert.ok(a.thrown, 'throws');
  assert.deepStrictEqual(a.events.map((e) => e.action), ['deal-files-removed', 'deal-files-remove-failed']);
  assert.deepStrictEqual(a.events[1].after, { trigger: 'deal-delete', code: 'UNKNOWN' });
  assert.ok(!hasAbsolutePath(a.thrown.message), 'no path in the message');

  mk('deal_stor0019');
  const weird = dbFiles.dealFilesDir('deal_stor0019');
  const b = removeWithRmSyncFailing('deal_stor0019', weird, 'deal-delete');
  assert.ok(b.thrown, 'throws');
  assert.deepStrictEqual(b.events[1].after, { trigger: 'deal-delete', code: 'UNKNOWN' });
  assert.ok(!JSON.stringify(b.events).includes(weird), 'a path-shaped code is never written to the trail');
  assert.ok(!b.thrown.message.includes(weird) && !String(b.thrown.code).includes(weird));
  for (const id of ['deal_stor0018', 'deal_stor0019']) {
    dealFiles.removeDealFiles(id, { trigger: 'rerun-finish', recordEvent: () => {} });
  }
});

test('removeDealFiles: a recorder that throws (a busy audit.db) stops BEFORE anything is unlinked', () => {
  const id = 'deal_stor0012';
  dealFiles.writeDealFile(id, 'media', 'media_e0001.png', Buffer.alloc(5));
  assert.throws(() => dealFiles.removeDealFiles(id, {
    trigger: 'deal-delete',
    recordEvent: () => { const e = new Error('busy'); e.code = 'SQLITE_BUSY'; throw e; },
  }), (e) => e.code === 'SQLITE_BUSY');
  assert.ok(fs.existsSync(path.join(dbFiles.dealFilesDir(id, 'media'), 'media_e0001.png')), 'the file survives an unrecorded removal');
});

// ---------------------------------------------------------------------------
// demoLaneDir
// ---------------------------------------------------------------------------

test('demoLaneDir: honours MA_DEMO_SENT_EMAILS_DIR / MA_DEMO_MEDIA_DIR, else the legacy public/ directories; throws in real mode', () => {
  assert.strictEqual(dealFiles.demoLaneDir('communications'), path.resolve(SENT_DIR));
  // media has no override in THIS process -> the legacy default
  assert.strictEqual(dealFiles.demoLaneDir('media'), path.join(REPO, 'public', 'uploads'));
  assert.throws(() => dealFiles.demoLaneDir('nope'), /demoLaneDir/);

  // a child on MA_MODE=real (+ both overrides set) refuses outright; and with the
  // overrides set in a dev child the same call returns them (resolved once).
  const code = `
    const d = require('./db/dealFiles.js');
    const out = {};
    try { d.demoLaneDir('communications'); out.threw = false; } catch (e) { out.threw = true; out.msg = String(e.message); }
    process.stdout.write(JSON.stringify(out));
  `;
  const env = { ...process.env, MA_MODE: 'real', MA_DATA_DIR: path.join(TMP, 'real-child'), MA_DEMO_SENT_EMAILS_DIR: SENT_DIR };
  const r = spawnSync(process.execPath, ['-e', code], { cwd: REPO, env, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.strictEqual(out.threw, true, 'real mode: the demo lane directory is unavailable');
  assert.match(out.msg, /real-deal mode/);
});

// ---------------------------------------------------------------------------
// demo-lane comm send with the override + the deal-lane busy cleanup (in-process)
// ---------------------------------------------------------------------------

let srv;
let port;
const adminUnbound = sessionAs(
  store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH),
  store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH),
  { username: 'stor-admin', role: 'admin' },
);
const SEND = {
  sender: 'stor-admin', senderRole: 'admin', recipientType: 'all', recipientEmail: 'team@example.test',
  recipientName: 'Team', subject: 'Store test', template: 'custom', body: 'Synthetic.',
};
async function call(method, p, token, body) {
  const headers = { 'Accept-Encoding': 'identity', Cookie: `ma_session=${token}` };
  let buf = null;
  if (body !== undefined) {
    buf = Buffer.from(JSON.stringify(body));
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = buf.length;
  }
  return rawRequest(port, method, p, headers, buf);
}

test('demo lane + override: a demo comm send is written to MA_DEMO_SENT_EMAILS_DIR and served at its legacy URL; the tracked showcase email still comes from public/', async () => {
  srv = await listenLocal(app);
  port = srv.address().port;
  const sentBefore = fs.existsSync(SENT_DIR) ? fs.readdirSync(SENT_DIR) : [];
  assert.deepStrictEqual(sentBefore, []);

  const res = await call('POST', '/api/communications/send', adminUnbound, SEND);
  assert.strictEqual(res.status, 201, res.text);
  const rec = res.body.communication;
  assert.match(rec.htmlEmailPath, /^\/sent_emails\/comm_[a-z0-9]+\.html$/, 'the demo-lane URL shape is unchanged');
  assert.ok(!('fileBytes' in rec) && !('fileSha256' in rec), 'the demo-lane record shape is unchanged');
  const name = path.basename(rec.htmlEmailPath);
  assert.ok(fs.existsSync(path.join(SENT_DIR, name)), 'written to the override directory');
  assert.strictEqual(fs.existsSync(path.join(REPO, 'public', 'sent_emails', name)), false, 'not written under public/');

  const served = await call('GET', rec.htmlEmailPath, adminUnbound);
  assert.strictEqual(served.status, 200);
  assert.ok(served.buffer.equals(fs.readFileSync(path.join(SENT_DIR, name))));

  const showcase = '/sent_emails/comm_1783454326531.html';
  const tracked = fs.readFileSync(path.join(REPO, 'public', 'sent_emails', 'comm_1783454326531.html'));
  const showcaseRes = await call('GET', showcase, adminUnbound);
  assert.strictEqual(showcaseRes.status, 200);
  assert.ok(showcaseRes.buffer.equals(tracked), 'the tracked showcase email is served from public/ byte-identical');

  // the override mount serves nothing it should not: no directory listing of the
  // override dir, no dotfile from it, no traversal to its parent (which holds control.db)
  fs.writeFileSync(path.join(SENT_DIR, '.hidden.html'), '<p>HIDDEN-DOTFILE</p>');
  for (const p of ['/sent_emails/', '/sent_emails/.hidden.html', '/sent_emails/..%2fcontrol.db', '/sent_emails/%2e%2e/control.db']) {
    const r = await call('GET', p, adminUnbound);
    assert.ok(!r.text.includes('HIDDEN-DOTFILE'), `${p} must not serve a dotfile`);
    assert.ok(!r.text.includes(name), `${p} must not list the directory`);
    assert.ok(!r.buffer.slice(0, 15).toString('latin1').startsWith('SQLite format 3'), `${p} must not serve a database`);
  }
});

test('deal lane: a comm send whose record write is refused (busy) removes the file it just stored and answers the central 503', async () => {
  const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
  const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);
  const id = 'deal_stor0020';
  createDealFixture({ controlConn, runtimeConn, dealId: id, members: [{ username: 'stor-il', role: 'hrbp' }] });
  const token = sessionAs(runtimeConn, controlConn, { username: 'stor-dealadmin', role: 'admin' });
  sessionsDb.bindSessionDeal(runtimeConn, token, id);
  const kindDir = dbFiles.dealFilesDir(id, 'communications');

  // A second connection holds the deal database's write lock: the handler's
  // writeDb() waits its 1 s busy budget, then SQLITE_BUSY reaches the central 503.
  const locker = new Database(dbFiles.dealDbPath(id));
  locker.pragma('busy_timeout = 0');
  locker.exec('BEGIN IMMEDIATE');
  let res;
  try {
    res = await call('POST', '/api/communications/send', token, SEND);
  } finally {
    locker.exec('ROLLBACK');
    locker.close();
  }
  assert.strictEqual(res.status, 503);
  assert.deepStrictEqual(res.body, { error: 'Server is busy. Please try again.' });
  assert.strictEqual(res.headers['retry-after'], '1');
  const leftovers = fs.existsSync(kindDir) ? fs.readdirSync(kindDir) : [];
  assert.deepStrictEqual(leftovers, [], 'the stored e-mail was removed with the refused record write');

  // the retry (lock released) succeeds and stores exactly one file
  const ok = await call('POST', '/api/communications/send', token, SEND);
  assert.strictEqual(ok.status, 201, ok.text);
  assert.strictEqual(fs.readdirSync(kindDir).length, 1);
  assert.strictEqual(path.basename(ok.body.communication.htmlEmailPath), fs.readdirSync(kindDir)[0]);
});
