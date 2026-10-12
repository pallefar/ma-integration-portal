'use strict';
// SAFE-04 / D-14-01, D-14-04, W-2 (plan 14-02, Task 2): the communications
// lifecycle on top of the 14-01 tracer - delete (record, THEN file), no orphan
// after a failed record write, the real-mode "choose a deal" refusal, demo-lane
// containment, and the Windows spelling matrix.
//
// Two real child servers (test/helpers/deal-files-server.js), each on isolated
// temp MA_* paths:
//   dev   deals under <TMP>/dev/deals; the DEMO lane's e-mails go to
//         <TMP>/lane/emails (MA_DEMO_SENT_EMAILS_DIR), so the repository's
//         public/ tree is never written;
//   real  MA_MODE=real under <TMP>/real/real-data.
// Hostile records are planted straight into the child's SQLite file (the store's
// own `communications` table shape), never through the API (the API mints the
// path itself) and never in the repo's public/sent_emails.

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-deal-files-comms-'));
// Required modules read the MA_* env at load time: point them at TMP first.
for (const key of Object.keys(process.env)) {
  if (key.startsWith('MA_') || key === 'DEMO_OPEN' || key === 'ADMIN_TOKEN') delete process.env[key];
}
process.env.MA_CONTROL_DB_PATH = path.join(TMP, 'iso-control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(TMP, 'iso-runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(TMP, 'iso-demo.db');
process.env.MA_AUDIT_DB_PATH = path.join(TMP, 'iso-audit.db');
process.env.MA_DEALS_DIR = path.join(TMP, 'iso-deals');

const Database = require('better-sqlite3');
const dealFiles = require('../db/dealFiles.js');
const { startFilesServer, publicTreeHash, publicTreeContains } = require('./helpers/deal-files-server');

const MARKER = 'P14COMMS' + crypto.randomBytes(6).toString('hex');
const LANE_DIR = path.join(TMP, 'lane');
const EMAILS_DIR = path.join(LANE_DIR, 'emails');
const CANARY = path.join(LANE_DIR, 'canary.html');
const CANARY_BYTES = 'CANARY-ONE-LEVEL-ABOVE-THE-LANE-DIR';
const BUSY_BODY = { error: 'Server is busy. Please try again.' };

let dev;
let real;

test.before(async () => {
  fs.mkdirSync(EMAILS_DIR, { recursive: true });
  fs.writeFileSync(CANARY, CANARY_BYTES);
  [dev, real] = await Promise.all([
    startFilesServer({ dir: path.join(TMP, 'dev'), mode: 'dev', env: { MA_DEMO_SENT_EMAILS_DIR: EMAILS_DIR } }),
    startFilesServer({ dir: path.join(TMP, 'real'), mode: 'real' }),
  ]);
});

test.after(async () => {
  if (dev) await dev.stop();
  if (real) await real.stop();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function sendBody(subject) {
  return {
    sender: 'Integration Leadership Team',
    senderRole: 'Integration Leader',
    recipientType: 'all',
    recipientId: 'all',
    recipientEmail: 'all@te.com',
    recipientName: 'All Legacy Employees',
    subject,
    template: 'custom',
    body: `${MARKER} synthetic body`,
  };
}

function kindDir(server, dealId) {
  return path.join(server.dealsDir, `${dealId}.files`, 'communications');
}

function listDir(dir) {
  try { return fs.readdirSync(dir).sort(); } catch (e) { return []; }
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** `rel:size:sha256` of every file under every `*.files` tree in a deals dir. */
function filesTreeSnapshot(dealsDir) {
  const out = [];
  function walk(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) out.push(`${r}:${fs.statSync(p).size}:${sha256(fs.readFileSync(p))}`);
    }
  }
  if (fs.existsSync(dealsDir)) {
    for (const e of fs.readdirSync(dealsDir, { withFileTypes: true })) {
      if (e.isDirectory() && e.name.endsWith('.files')) walk(path.join(dealsDir, e.name), e.name);
    }
  }
  return out.sort();
}

/** Plant a communication record (hostile or plain) in a SQLite store file. */
function plantRecord(dbPath, table, rec) {
  const conn = new Database(dbPath);
  try {
    conn.pragma('busy_timeout = 5000');
    const seq = conn.prepare(`SELECT COALESCE(MAX(seq), -1) + 1 AS n FROM ${table}`).get().n;
    conn.prepare(`INSERT INTO ${table} (id, project_id, seq, data) VALUES (?, NULL, ?, ?)`)
      .run(rec.id, seq, JSON.stringify(rec));
  } finally {
    conn.close();
  }
}

/** Which table (communications | customCommunications) holds `id` in a store file. */
function tableHolding(dbPath, id) {
  const conn = new Database(dbPath, { readonly: true });
  try {
    for (const table of ['communications', 'customCommunications']) {
      if (conn.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)) return table;
    }
  } finally {
    conn.close();
  }
  return null;
}

async function listIds(server, token) {
  const res = await server.request('/api/communications', { token });
  assert.strictEqual(res.status, 200, res.text);
  return res.body.map((c) => c.id);
}

// A SECOND OS PROCESS holding BEGIN IMMEDIATE on a deal database (the
// test/busy-503-contract.test.js pattern): prints READY once the lock is held and
// releases when the parent writes a line to its stdin (or exits).
const LOCK_HOLDER_SCRIPT = `
  const Database = require(${JSON.stringify(require.resolve('better-sqlite3'))});
  const conn = new Database(process.argv[1]);
  conn.pragma('busy_timeout = 0');
  conn.exec('BEGIN IMMEDIATE');
  console.log('READY');
  const release = () => { try { conn.exec('ROLLBACK'); conn.close(); } catch (e) { /* closing */ } process.exit(0); };
  process.stdin.once('data', release);
  process.stdin.once('end', release);
`;

function holdWriteLock(dbPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', LOCK_HOLDER_SCRIPT, '--', dbPath], { stdio: ['pipe', 'pipe', 'inherit'] });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('lock holder never reported READY within 10s')); }, 10000);
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      if (!buf.includes('READY')) return;
      clearTimeout(timer);
      resolve({
        release() {
          return new Promise((done) => {
            if (child.exitCode !== null) return done();
            child.once('exit', () => done());
            try { child.stdin.write('release\n'); } catch (e) { child.kill('SIGKILL'); }
            setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* gone */ } }, 5000).unref();
          });
        },
      });
    });
    child.once('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

// ---------------------------------------------------------------------------
// deal lane: delete is record FIRST, then the file; a missing file is not an error
// ---------------------------------------------------------------------------

test('deal lane: send -> read 200 -> DELETE 200 removes the record and the file; the URL then answers 404', async () => {
  const A = dev.dealIds.A;
  const sent = await dev.request('/api/communications/send', { token: 'il', method: 'POST', body: sendBody('lifecycle one') });
  assert.strictEqual(sent.status, 201, sent.text);
  const comm = sent.body.communication;
  assert.match(comm.htmlEmailPath, /^\/api\/files\/communications\/comm_[a-z0-9]+\.html$/);
  const name = path.basename(comm.htmlEmailPath);
  const file = path.join(kindDir(dev, A), name);
  assert.ok(fs.existsSync(file), 'the stored e-mail is in the per-deal kind directory');
  assert.ok((await dev.request(comm.htmlEmailPath, { token: 'il' })).status === 200, 'readable before the delete');

  const del = await dev.request(`/api/communications/${comm.id}`, { token: 'il', method: 'DELETE' });
  assert.strictEqual(del.status, 200, del.text);
  assert.strictEqual(del.body.success, true);

  assert.ok(!(await listIds(dev, 'il')).includes(comm.id), 'the record is gone from the ledger');
  assert.strictEqual((await dev.request(comm.htmlEmailPath, { token: 'il' })).status, 404, 'the URL answers 404 afterwards');
  assert.ok(!fs.existsSync(file), 'the file is gone from the kind directory');
  assert.ok(!listDir(kindDir(dev, A)).includes(name));
});

test('deal lane: a comm whose file was already removed out of band still deletes with 200', async () => {
  const A = dev.dealIds.A;
  const sent = await dev.request('/api/communications/send', { token: 'il', method: 'POST', body: sendBody('lifecycle two') });
  assert.strictEqual(sent.status, 201, sent.text);
  const comm = sent.body.communication;
  fs.unlinkSync(path.join(kindDir(dev, A), path.basename(comm.htmlEmailPath)));

  const del = await dev.request(`/api/communications/${comm.id}`, { token: 'il', method: 'DELETE' });
  assert.strictEqual(del.status, 200, del.text);
  assert.ok(!(await listIds(dev, 'il')).includes(comm.id));
});

test('deal lane: deleting an id nobody has answers 200 and touches no file (the legacy contract)', async () => {
  const A = dev.dealIds.A;
  const before = listDir(kindDir(dev, A));
  const del = await dev.request('/api/communications/comm_doesnotexist', { token: 'il', method: 'DELETE' });
  assert.strictEqual(del.status, 200, del.text);
  assert.deepStrictEqual(listDir(kindDir(dev, A)), before);
});

test('deal lane ORDER (second OS process holds the deal DB write lock): DELETE answers 503 and the file is STILL there - the record is removed first, so a refused record write leaves both', async () => {
  const A = dev.dealIds.A;
  const sent = await dev.request('/api/communications/send', { token: 'il', method: 'POST', body: sendBody('order proof') });
  assert.strictEqual(sent.status, 201, sent.text);
  const comm = sent.body.communication;
  const name = path.basename(comm.htmlEmailPath);
  const file = path.join(kindDir(dev, A), name);
  const bytes = fs.readFileSync(file);

  const lock = await holdWriteLock(path.join(dev.dealsDir, `${A}.db`));
  let del;
  try {
    del = await dev.request(`/api/communications/${comm.id}`, { token: 'il', method: 'DELETE' });
  } finally {
    await lock.release();
  }
  assert.strictEqual(del.status, 503, del.text);
  assert.deepStrictEqual(del.body, BUSY_BODY);
  assert.ok(fs.existsSync(file), 'the file survived: it is unlinked only AFTER the record write succeeded');
  assert.ok(fs.readFileSync(file).equals(bytes), 'byte-identical');
  assert.ok((await listIds(dev, 'il')).includes(comm.id), 'the record survived too');

  // the retry (lock released) completes both halves
  const retry = await dev.request(`/api/communications/${comm.id}`, { token: 'il', method: 'DELETE' });
  assert.strictEqual(retry.status, 200, retry.text);
  assert.ok(!fs.existsSync(file));
  assert.ok(!(await listIds(dev, 'il')).includes(comm.id));
});

test('deal lane FAILURE (second OS process holds the deal DB write lock): the send answers the fixed busy 503 and the published file is gone - no orphan in the kind dir', async () => {
  const A = dev.dealIds.A;
  const before = listDir(kindDir(dev, A));
  const lock = await holdWriteLock(path.join(dev.dealsDir, `${A}.db`));
  let res;
  try {
    res = await dev.request('/api/communications/send', { token: 'il', method: 'POST', body: sendBody('lock probe') });
  } finally {
    await lock.release();
  }
  assert.strictEqual(res.status, 503, res.text);
  assert.deepStrictEqual(res.body, BUSY_BODY);
  assert.strictEqual(res.headers['retry-after'], '1');
  assert.deepStrictEqual(listDir(kindDir(dev, A)), before, 'the kind directory listing is identical before and after (the published file was unlinked)');
  assert.ok(!listDir(kindDir(dev, A)).some((n) => n.startsWith('.')), 'no temp file either');

  // the retry succeeds and stores exactly one new file
  const ok = await dev.request('/api/communications/send', { token: 'il', method: 'POST', body: sendBody('lock probe retry') });
  assert.strictEqual(ok.status, 201, ok.text);
  assert.strictEqual(listDir(kindDir(dev, A)).length, before.length + 1);
});

// ---------------------------------------------------------------------------
// real mode, non-deal resolution: 409 before any read or write
// ---------------------------------------------------------------------------

test('real mode, non-deal resolution: send and DELETE answer 409 exactly DEAL_REQUIRED_BODY and touch neither the deal tree nor public/', async () => {
  // A real deal-bound IL round trip first, so the deal tree is non-empty (a
  // refused call must leave THAT exactly as it is, not just an empty tree).
  const A = real.dealIds.A;
  const keep = await real.request('/api/communications/send', { token: 'il', method: 'POST', body: sendBody('real keeper') });
  assert.strictEqual(keep.status, 201, keep.text);

  const treeBefore = filesTreeSnapshot(real.dealsDir);
  assert.ok(treeBefore.length > 0);
  const publicBefore = publicTreeHash(undefined, { exclude: ['sent_emails', 'uploads'] });

  const send = await real.request('/api/communications/send', { token: 'admin', method: 'POST', body: sendBody(`${MARKER} refused`) });
  assert.strictEqual(send.status, 409, send.text);
  assert.deepStrictEqual(send.body, dealFiles.DEAL_REQUIRED_BODY);
  assert.strictEqual(send.body.error, 'Choose a deal first: files are kept with a deal.');
  assert.strictEqual(send.body.dealRequired, true);
  assert.ok(!('conflict' in send.body), 'no `conflict` key (the client conflict dialog keys on it)');

  // DELETE of an id that exists in the DEAL store, from an unbound session: refused,
  // and the deal's record and file are untouched.
  const del = await real.request(`/api/communications/${keep.body.communication.id}`, { token: 'admin', method: 'DELETE' });
  assert.strictEqual(del.status, 409, del.text);
  assert.deepStrictEqual(del.body, dealFiles.DEAL_REQUIRED_BODY);
  assert.ok(!('conflict' in del.body));

  assert.deepStrictEqual(filesTreeSnapshot(real.dealsDir), treeBefore, 'the deal file trees are byte-identical');
  assert.strictEqual(publicTreeHash(undefined, { exclude: ['sent_emails', 'uploads'] }), publicBefore, 'public/ (outside the two legacy writable lanes) is byte-identical');
  assert.deepStrictEqual(publicTreeContains(MARKER), [], 'nothing of this run reached public/ (including sent_emails and uploads)');
  assert.ok((await listIds(real, 'il')).includes(keep.body.communication.id), 'the deal record survived the refused delete');
  assert.ok(fs.existsSync(path.join(kindDir(real, A), path.basename(keep.body.communication.htmlEmailPath))));

  // and the deal-bound delete in real mode works (the deal lane, not the legacy one)
  const ok = await real.request(`/api/communications/${keep.body.communication.id}`, { token: 'il', method: 'DELETE' });
  assert.strictEqual(ok.status, 200, ok.text);
  assert.ok(!fs.existsSync(path.join(kindDir(real, A), path.basename(keep.body.communication.htmlEmailPath))));
});

// ---------------------------------------------------------------------------
// demo lane (dev, unbound = demo store): containment of what a stored path can reach
// ---------------------------------------------------------------------------

const DEMO_DB = () => path.join(dev.dataDir, 'demo.db');

test('demo lane: send writes into the override dir; DELETE removes the record first and then exactly that file', async () => {
  const sent = await dev.request('/api/communications/send', { token: 'admin', method: 'POST', body: sendBody('demo lane') });
  assert.strictEqual(sent.status, 201, sent.text);
  const comm = sent.body.communication;
  assert.match(comm.htmlEmailPath, /^\/sent_emails\/comm_[a-z0-9]+\.html$/);
  const file = path.join(EMAILS_DIR, path.basename(comm.htmlEmailPath));
  assert.ok(fs.existsSync(file), 'the demo lane wrote into MA_DEMO_SENT_EMAILS_DIR');

  const del = await dev.request(`/api/communications/${comm.id}`, { token: 'admin', method: 'DELETE' });
  assert.strictEqual(del.status, 200, del.text);
  assert.ok(!fs.existsSync(file), 'the demo-lane file was removed from the override dir');
  assert.ok(!(await listIds(dev, 'admin')).includes(comm.id));
  assert.strictEqual(fs.readFileSync(CANARY, 'utf8'), CANARY_BYTES, 'the canary above the lane dir is untouched');
});

// The spellings a stored htmlEmailPath may carry. On POSIX each is merely a name
// that is not `comm_a.html`; on Windows several RESOLVE to it (see the matrix
// below). In both cases the record must go and `comm_a.html` must stay.
const TRAVERSAL_PATHS = ['/sent_emails/../canary.html', '/sent_emails/x/../../canary.html'];
const WIN_ALIAS_PATHS = [
  '/sent_emails/comm_a.html.',
  '/sent_emails/comm_a.html ',
  '/sent_emails/comm_a.html::$DATA',
  '/sent_emails/COMM_A~1.HTM',
  '/sent_emails/..\\comm_a.html',
  '/sent_emails/a\\comm_a.html',
  '/sent_emails/NUL',
  '/sent_emails/CON',
];

async function demoHostileRun(paths) {
  const real_a = path.join(EMAILS_DIR, 'comm_a.html');
  const realBytes = Buffer.from('<!doctype html><p>the real comm_a</p>', 'utf8');
  fs.writeFileSync(real_a, realBytes);
  const ids = [];
  paths.forEach((p, i) => {
    const id = `comm_hostile${process.pid}x${i}`;
    plantRecord(DEMO_DB(), 'communications', { id, subject: `hostile ${i}`, htmlEmailPath: p, sender: 'x', senderRole: 'x', timestamp: new Date().toISOString() });
    ids.push(id);
  });
  assert.deepStrictEqual((await listIds(dev, 'admin')).filter((i) => ids.includes(i)).sort(), ids.slice().sort(), 'planted records are listed');
  for (let i = 0; i < ids.length; i += 1) {
    const del = await dev.request(`/api/communications/${ids[i]}`, { token: 'admin', method: 'DELETE' });
    assert.strictEqual(del.status, 200, `${paths[i]}: ${del.text}`);
  }
  assert.deepStrictEqual((await listIds(dev, 'admin')).filter((i) => ids.includes(i)), [], 'every planted record lost its record');
  assert.ok(fs.readFileSync(real_a).equals(realBytes), 'comm_a.html survived byte-identical');
  assert.strictEqual(fs.readFileSync(CANARY, 'utf8'), CANARY_BYTES, 'the canary one level above the lane dir survived');
  fs.rmSync(real_a, { force: true });
}

test('demo lane: planted records whose htmlEmailPath traverses lose their record but unlink nothing outside the lane dir', async () => {
  await demoHostileRun(TRAVERSAL_PATHS);
});

test('demo lane: Windows-spelled htmlEmailPaths lose their record while the real comm_a.html survives byte-identical', async () => {
  await demoHostileRun(WIN_ALIAS_PATHS);
});

test('deal lane: hostile records planted in deal A (beside a real comm_a.html) delete 200, the record goes, comm_a.html survives', async () => {
  const A = dev.dealIds.A;
  const dealDb = path.join(dev.dealsDir, `${A}.db`);
  // Plant where the handler reads: whichever list the deal's settings select.
  const probe = await dev.request('/api/communications/send', { token: 'il', method: 'POST', body: sendBody('table probe') });
  assert.strictEqual(probe.status, 201, probe.text);
  const table = tableHolding(dealDb, probe.body.communication.id);
  assert.ok(table, 'the active communications table of the deal was found');
  await dev.request(`/api/communications/${probe.body.communication.id}`, { token: 'il', method: 'DELETE' });

  const dir = kindDir(dev, A);
  const realBytes = Buffer.from('<!doctype html><p>the real deal comm_a</p>', 'utf8');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'comm_a.html'), realBytes);
  const spellings = [
    '/api/files/communications/comm_a.html.',
    '/api/files/communications/comm_a.html::$DATA',
    '/api/files/communications/COMM_A~1.HTM',
    '/api/files/communications/..\\comm_a.html',
    '/api/files/communications/../communications/comm_a.html',
    '/sent_emails/comm_a.html',
    '/api/files/media/comm_a.html',
  ];
  const ids = [];
  spellings.forEach((p, i) => {
    const id = `comm_dealhostile${process.pid}x${i}`;
    plantRecord(dealDb, table, { id, subject: `deal hostile ${i}`, htmlEmailPath: p, sender: 'x', senderRole: 'x', timestamp: new Date().toISOString() });
    ids.push(id);
  });
  for (let i = 0; i < ids.length; i += 1) {
    const del = await dev.request(`/api/communications/${ids[i]}`, { token: 'il', method: 'DELETE' });
    assert.strictEqual(del.status, 200, `${spellings[i]}: ${del.text}`);
  }
  assert.deepStrictEqual((await listIds(dev, 'il')).filter((i) => ids.includes(i)), []);
  assert.ok(fs.readFileSync(path.join(dir, 'comm_a.html')).equals(realBytes), 'comm_a.html survived byte-identical');
  fs.rmSync(path.join(dir, 'comm_a.html'), { force: true });
});

// ---------------------------------------------------------------------------
// W-2: the Win32 spelling matrix (no server; the slide-upload-safety (i) rule)
// ---------------------------------------------------------------------------

const WIN_DEVICES = new Set(['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9']);

/**
 * What Win32 resolves `name` to inside `root` (simulated with path.win32 plus the
 * documented rule that trims trailing periods/spaces from every component and
 * resolves `::$DATA` to the default stream): { resolved, device, shortName }.
 */
function win32Reading(root, name) {
  const joined = path.win32.join(root, name);
  const resolved = joined.split('\\')
    .map((seg, i) => (i === 0 ? seg : seg.replace(/::\$DATA$/i, '').replace(/[. ]+$/, '')))
    .join('\\');
  const last = resolved.split('\\').pop();
  const stem = last.split('.')[0].toUpperCase();
  return { resolved, device: WIN_DEVICES.has(stem), shortName: /~\d/.test(last) };
}

test('W-2 matrix: each Windows spelling names comm_a.html, another directory or a device under Win32 yet fails isFileName', () => {
  const root = 'C:\\portal\\demo\\sent_emails';
  const real = `${root}\\comm_a.html`.toLowerCase();
  const rows = [
    ['comm_a.html.', 'alias'],
    ['comm_a.html ', 'alias'],
    ['comm_a.html::$DATA', 'alias'],
    ['COMM_A~1.HTM', 'short-name'],
    ['..\\comm_a.html', 'other-directory'],
    ['a\\comm_a.html', 'other-directory'],
    ['NUL', 'device'],
    ['CON', 'device'],
  ];
  for (const [spelling, expected] of rows) {
    const r = win32Reading(root, spelling);
    let kind = null;
    if (r.device) kind = 'device';
    else if (path.win32.dirname(r.resolved).toLowerCase() !== root.toLowerCase()) kind = 'other-directory';
    else if (r.resolved.toLowerCase() === real) kind = 'alias';
    else if (r.shortName) kind = 'short-name';
    assert.strictEqual(kind, expected, `${JSON.stringify(spelling)}: Win32 reads it as ${kind} (${r.resolved})`);
    assert.strictEqual(dealFiles.isFileName('communications', spelling), false, `${JSON.stringify(spelling)} must fail isFileName`);
    // the server-side step the stored path goes through: a basename taken after
    // the /sent_emails/ prefix is judged by the same regex
    assert.strictEqual(dealFiles.isFileName('communications', `/sent_emails/${spelling}`.slice('/sent_emails/'.length)), false);
  }
  // every ACCEPTED name stays one plain file name in the lane directory, and
  // Win32 trimming leaves it unchanged
  for (const ok of ['comm_a.html', 'comm_mv4rvd3z0e6b460b.html', 'comm_1783454326531.html']) {
    assert.strictEqual(dealFiles.isFileName('communications', ok), true, ok);
    assert.strictEqual(path.win32.dirname(path.win32.join(root, ok)), root, `${ok}: stays directly in the lane directory`);
    assert.strictEqual(win32Reading(root, ok).resolved, `${root}\\${ok}`, `${ok}: Win32 trimming leaves it unchanged`);
    assert.strictEqual(win32Reading(root, ok).device, false);
  }
});

test('W-2 live (Windows host only): spelled demo-lane records delete 200, lose their record, comm_a.html survives byte-identical',
  { skip: process.platform !== 'win32' ? 'Windows-only: proves the Win32 resolution itself (the platform-independent proof is the matrix above)' : false },
  async () => {
    await demoHostileRun([
      '/sent_emails/comm_a.html.',
      '/sent_emails/comm_a.html ',
      '/sent_emails/comm_a.html::$DATA',
      '/sent_emails/COMM_A~1.HTM',
      '/sent_emails/NUL',
    ]);
  });
