'use strict';
// SAFE-08 / D-14-08 (plan 14-07): the legacy admin hazards are gone or fenced.
//
//   (a) `GET /api/admin/download-zip` (a synchronous `zip -r` of the whole
//       checkout) no longer exists: 404 `{ error: 'Not found' }` for EVERY
//       caller, mode and spelling - an anonymous caller included - via the
//       pre-gate tombstone row of UNMOUNTED_API_ROUTES (PD-19).
//   (b) real-deal mode does not mount `POST /api/settings/new-ma` and
//       `POST /api/admin/migrate-db` at all (404 before the gate, no denial row).
//   (c) inside a deal the custom-lane switches (reset, migrate, project writes,
//       `demoMode`) are refused demo-only and the deal's database file is
//       byte-identical; the demo store keeps working.
//   (d) the demo-store reset deletes only the files it created.
//
// Every row boots the REAL app in a child process (test/helpers/deal-files-
// server.js) on isolated temp MA_* paths; nothing here touches data/ or
// public/. node:test - run via `node --test test/legacy-hazards.test.js`.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { startFilesServer } = require('./helpers/deal-files-server');

const REPO = path.join(__dirname, '..');
const NOT_FOUND = { error: 'Not found' };

function tmpDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `gsd-legacy-hazards-${tag}-`));
}

/**
 * Source with comments removed. Deliberately line-anchored: server.js carries
 * glob strings such as `"node_modules/*"` / `"*\/.DS_Store"` inside template
 * literals that a naive block-comment regex would swallow (and with them the
 * very text a structural assertion looks for).
 */
function stripComments(src) {
  return src
    .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
}

/** Every `access-denied` audit row whose serialised form names `needle`. */
async function denialRowsNaming(server, needle) {
  const res = await server.request('/api/admin/audit?limit=500', { token: 'admin' });
  assert.strictEqual(res.status, 200, 'the admin audit viewer answers');
  return res.body.filter((r) => r.action === 'access-denied' && JSON.stringify(r).includes(needle));
}

const ZIP_SPELLINGS = [
  '/api/admin/download-zip',
  '/api/admin//download-zip',
  '/api/Admin/download-zip',
  '/api/admin/download-zip/',
  '/api/admin/%64ownload-zip',
];

// ---------------------------------------------------------------------------
// Task 1 (tracer) - download-zip is gone everywhere
// ---------------------------------------------------------------------------

test('download-zip, dev: 404 { error: "Not found" } + no-store for every caller and every spelling', async () => {
  const dir = tmpDir('zip-dev');
  const server = await startFilesServer({ dir, mode: 'dev' });
  try {
    const callers = [undefined, 'emp', 'pmo', 'il', 'admin', 'adminA'];
    for (const token of callers) {
      for (const spelling of ZIP_SPELLINGS) {
        const res = await server.request(spelling, { token });
        const who = token || 'anonymous';
        assert.strictEqual(res.status, 404, `${who} GET ${spelling} -> 404, got ${res.status} ${res.text.slice(0, 80)}`);
        assert.deepStrictEqual(res.body, NOT_FOUND, `${who} GET ${spelling} body`);
        assert.strictEqual(res.headers['cache-control'], 'no-store', `${who} GET ${spelling} cache-control`);
      }
    }
    // any method: the tombstone is not a GET-only route
    const post = await server.request('/api/admin/download-zip', { token: 'admin', method: 'POST', body: {} });
    assert.strictEqual(post.status, 404);
    assert.deepStrictEqual(post.body, NOT_FOUND);
    // probes of the old URL stay out of the denial audit (PD-19)
    const rows = await denialRowsNaming(server, 'download-zip');
    assert.deepStrictEqual(rows, [], `no access-denied row may name download-zip, got ${JSON.stringify(rows)}`);
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('download-zip, real mode: 404 for an admin, an Integration Lead and an anonymous caller', async () => {
  const dir = tmpDir('zip-real');
  const server = await startFilesServer({ dir, mode: 'real' });
  try {
    for (const token of ['admin', 'il', undefined]) {
      for (const spelling of ZIP_SPELLINGS) {
        const res = await server.request(spelling, { token });
        assert.strictEqual(res.status, 404, `${token || 'anonymous'} GET ${spelling} -> 404, got ${res.status}`);
        assert.deepStrictEqual(res.body, NOT_FOUND);
      }
    }
    const rows = await denialRowsNaming(server, 'download-zip');
    assert.deepStrictEqual(rows, [], 'real mode writes no denial row for the old URL');
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('download-zip, demo-open (DEMO_OPEN=1): an anonymous caller gets 404, not a zip', async () => {
  const dir = tmpDir('zip-open');
  const server = await startFilesServer({ dir, mode: 'dev', env: { DEMO_OPEN: '1' } });
  try {
    for (const spelling of ZIP_SPELLINGS) {
      const res = await server.request(spelling);
      assert.strictEqual(res.status, 404, `anonymous GET ${spelling} -> 404, got ${res.status}`);
      assert.deepStrictEqual(res.body, NOT_FOUND);
      assert.ok(!/zip/i.test(String(res.headers['content-type'] || '')), 'no zip content type');
    }
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('download-zip, structural: no `zip -r` shell-out, no route registration, not control-plane', () => {
  const src = stripComments(fs.readFileSync(path.join(REPO, 'server.js'), 'utf8'));
  assert.ok(!/zip\s+-r/.test(src), 'server.js (comments stripped) holds no `zip -r` shell-out');
  assert.ok(
    !/app\.(get|post|put|patch|delete|all|use)\(\s*['"`]\/api\/admin\/download-zip/.test(src),
    'no route is registered for the old path'
  );
  const resolverSrc = stripComments(fs.readFileSync(path.join(REPO, 'db', 'resolver.js'), 'utf8'));
  const set = /CONTROL_PLANE_PATHS\s*=\s*new Set\(\[([^\]]*)\]\)/.exec(resolverSrc);
  assert.ok(set, 'CONTROL_PLANE_PATHS literal found');
  assert.ok(!/download-zip/.test(set[1]), 'download-zip is no longer control-plane');
});

// ---------------------------------------------------------------------------
// Task 2 - real-mode unmount + deal-bound demo-only refusals
// ---------------------------------------------------------------------------

const crypto = require('crypto');

const DEMO_ONLY_BODY = { error: 'This showcase-only feature is unavailable inside a real deal.' };
// The tracked showcase communication: the old reset's `comm_*` sweep deleted it.
const SHOWCASE_EMAIL = 'comm_1783454326531.html';

const NEW_MA_SPELLINGS = [
  '/api/settings/new-ma',
  '/api/settings//new-ma',
  '/api/Settings/new-ma',
  '/api/settings/new-ma/',
  '/api/settings/%6eew-ma',
];
const MIGRATE_SPELLINGS = [
  '/api/admin/migrate-db',
  '/api/admin//migrate-db',
  '/api/Admin/migrate-db',
  '/api/admin/migrate-db/',
  '/api/admin/%6digrate-db',
];

/** sha256 of a file, or null when it is absent. */
function sha256File(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch (e) { return null; }
}

/** { db, wal } hashes of a deal's database file (the -wal is null when absent). */
function dealDbHashes(server, dealId) {
  const base = path.join(server.dealsDir, `${dealId}.db`);
  return { db: sha256File(base), wal: sha256File(`${base}-wal`) };
}

test('real mode: POST new-ma and migrate-db are 404 for every caller and spelling, before the gate (no denial row); rag/upload still 404', async () => {
  const dir = tmpDir('unmount-real');
  const server = await startFilesServer({ dir, mode: 'real' });
  try {
    const callers = [undefined, 'admin', 'il', 'emp'];
    for (const token of callers) {
      const who = token || 'anonymous';
      for (const spelling of [...NEW_MA_SPELLINGS, ...MIGRATE_SPELLINGS]) {
        const body = spelling.toLowerCase().includes('migrate') ? { provider: 'postgres' } : {};
        const res = await server.request(spelling, { token, method: 'POST', body });
        assert.strictEqual(res.status, 404, `${who} POST ${spelling} -> 404, got ${res.status} ${res.text.slice(0, 80)}`);
        assert.deepStrictEqual(res.body, NOT_FOUND, `${who} POST ${spelling} body`);
      }
    }
    const rag = await server.request('/api/rag/upload', { token: 'admin', method: 'POST', body: {} });
    assert.strictEqual(rag.status, 404, 'rag/upload is still unmounted in real mode');
    const named = [
      ...(await denialRowsNaming(server, 'new-ma')),
      ...(await denialRowsNaming(server, 'migrate-db')),
    ];
    assert.deepStrictEqual(named, [], `the unmount answers before the gate: no denial row, got ${JSON.stringify(named)}`);
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dev, session bound to a deal: every custom-lane switch is 403 demo-only and the deal database (+ -wal) is byte-identical', async () => {
  const dir = tmpDir('demo-only');
  // new-ma is among the calls: a temp demo-lane dir keeps even a regression that
  // reaches the handler away from the repo's tracked public/sent_emails.
  const emailsDir = path.join(dir, 'demo-emails');
  fs.mkdirSync(emailsDir, { recursive: true });
  assert.ok(emailsDir.startsWith(os.tmpdir()), 'the demo-lane dir is a temp dir');
  const server = await startFilesServer({ dir, mode: 'dev', env: { MA_DEMO_SENT_EMAILS_DIR: emailsDir } });
  const showcase = path.join(REPO, 'public', 'sent_emails', SHOWCASE_EMAIL);
  const showcaseBytes = fs.readFileSync(showcase);
  try {
    const A = server.dealIds.A;
    // warm the deal connection first: opening it may touch the file once
    const warm = await server.request('/api/settings', { token: 'adminA' });
    assert.strictEqual(warm.status, 200);
    const before = dealDbHashes(server, A);
    assert.ok(before.db, 'the deal database file exists');

    const calls = [
      { name: 'new-ma', method: 'POST', path: '/api/settings/new-ma', body: {} },
      { name: 'migrate-db', method: 'POST', path: '/api/admin/migrate-db', body: { provider: 'postgres' } },
      { name: 'create project', method: 'POST', path: '/api/projects', body: { name: 'X' } },
      { name: 'activate project', method: 'POST', path: '/api/projects/proj_demo/activate', body: {} },
      { name: 'delete project', method: 'DELETE', path: '/api/projects/proj_x' },
      { name: 'settings demoMode', method: 'POST', path: '/api/settings', body: { demoMode: false } },
    ];
    for (const c of calls) {
      const res = await server.request(c.path, { token: 'adminA', method: c.method, body: c.body });
      assert.strictEqual(res.status, 403, `${c.name}: deal-bound admin -> 403, got ${res.status} ${res.text.slice(0, 120)}`);
      assert.deepStrictEqual(res.body, DEMO_ONLY_BODY, `${c.name}: exact demo-only body`);
    }
    assert.deepStrictEqual(dealDbHashes(server, A), before, 'the deal database file and its -wal are byte-identical after every refusal');
    assert.ok(fs.readFileSync(showcase).equals(showcaseBytes), 'the repo showcase e-mail is untouched');

    // each refusal is a `demo-only` denial (the gate's existing auditor), not a silent drop
    const res = await server.request('/api/admin/audit?limit=500', { token: 'admin' });
    const reasons = res.body
      .filter((r) => r.action === 'access-denied')
      .map((r) => ({ path: r.request_path, reason: JSON.parse(r.after_json).reason }))
      .filter((r) => r.reason === 'demo-only');
    for (const p of ['/api/settings/new-ma', '/api/admin/migrate-db', '/api/projects', '/api/settings']) {
      assert.ok(reasons.some((r) => r.path === p), `a demo-only denial row names ${p}; got ${JSON.stringify(reasons)}`);
    }
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dev, demo store (unbound admin): demoMode, project create/activate/delete keep working (showcase behaviour unchanged)', async () => {
  const dir = tmpDir('demo-store');
  const server = await startFilesServer({ dir, mode: 'dev' });
  try {
    const mode = await server.request('/api/settings', { token: 'admin', method: 'POST', body: { demoMode: false } });
    assert.strictEqual(mode.status, 200, `demoMode write on the demo store -> 200, got ${mode.status} ${mode.text.slice(0, 120)}`);
    const created = await server.request('/api/projects', { token: 'admin', method: 'POST', body: { name: 'Hazard Test Co' } });
    assert.strictEqual(created.status, 200, `create project -> 200, got ${created.status} ${created.text.slice(0, 120)}`);
    const id = created.body.activeProjectId;
    assert.ok(/^proj_/.test(id), 'the new project id is returned');
    const back = await server.request('/api/projects/proj_demo/activate', { token: 'admin', method: 'POST', body: {} });
    assert.strictEqual(back.status, 200, `activate demo -> 200, got ${back.status}`);
    const again = await server.request(`/api/projects/${id}/activate`, { token: 'admin', method: 'POST', body: {} });
    assert.strictEqual(again.status, 200, `activate project -> 200, got ${again.status}`);
    const del = await server.request(`/api/projects/${id}`, { token: 'admin', method: 'DELETE' });
    assert.strictEqual(del.status, 200, `delete project -> 200, got ${del.status}`);
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Task 3 - the demo-store reset deletes only the files it owns (R5-08)
// ---------------------------------------------------------------------------

test('demo-store new-ma deletes only the unreferenced files its pre-reset customCommunications named, inside the demo-lane dir', async () => {
  const dir = tmpDir('new-ma');
  const emailsDir = path.join(dir, 'demo-emails');
  fs.mkdirSync(emailsDir, { recursive: true });
  // asserted BEFORE the call: the reset must never be pointed at a real tree
  assert.ok(path.resolve(emailsDir).startsWith(path.resolve(os.tmpdir()) + path.sep), 'MA_DEMO_SENT_EMAILS_DIR is inside os.tmpdir()');

  // The in-process store seeds the TEMP demo.db copy only (never data/).
  const { seedDevDir } = require('./helpers/egress-server');
  seedDevDir(dir);
  const demoDbPath = path.join(dir, 'demo.db');
  const ipDir = tmpDir('new-ma-inproc');
  process.env.MA_CONTROL_DB_PATH = path.join(ipDir, 'control.db');
  process.env.MA_RUNTIME_DB_PATH = path.join(ipDir, 'runtime.db');
  process.env.MA_DEMO_DB_PATH = path.join(ipDir, 'demo.db');
  process.env.MA_AUDIT_DB_PATH = path.join(ipDir, 'audit.db');
  process.env.MA_DEALS_DIR = path.join(ipDir, 'deals');
  const store = require('../db/store.js');
  const dbFiles = require('../db/dbFiles.js');

  const repoEmails = path.join(REPO, 'public', 'sent_emails');
  const repoBefore = fs.readdirSync(repoEmails).sort();
  const showcaseBytes = fs.readFileSync(path.join(repoEmails, SHOWCASE_EMAIL));

  const files = {
    [SHOWCASE_EMAIL]: showcaseBytes,                       // referenced by a `communications` record
    'comm_a.html': Buffer.from('<p>a: the reset created me</p>'),
    'comm_b.html': Buffer.from('<p>b: a project bundle still points at me</p>'),
    'comm_c.html': Buffer.from('<p>c: named only as comm_c.html.</p>'),
    'comm_d.html': Buffer.from('<p>d: named only as COMM_D~1.HTM</p>'),
    'comm_other.html': Buffer.from('<p>other: named only through a traversal spelling</p>'),
    'comm_unnamed.html': Buffer.from('<p>nobody names me</p>'),
  };
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(emailsDir, name), bytes);

  const rec = (id, htmlEmailPath) => ({ id, timestamp: '2026-01-01T00:00:00.000Z', sender: 'seed', subject: id, htmlEmailPath, status: 'Sent' });
  const conn = store.getOrOpenConnection(demoDbPath, dbFiles.DEAL_SCHEMA_PATH);
  store.runWithDb({ conn, kind: 'demo', dealId: null, dbPath: demoDbPath }, () => {
    const db = store.readDb();
    db.customCommunications = [
      rec('comm_a', '/sent_emails/comm_a.html'),
      rec('comm_b', '/sent_emails/comm_b.html'),
      rec('comm_showcase', `/sent_emails/${SHOWCASE_EMAIL}`),
      rec('comm_c', '/sent_emails/comm_c.html.'),
      rec('comm_d', '/sent_emails/COMM_D~1.HTM'),
      rec('comm_trav', '/sent_emails/../comm_other.html'),
    ];
    db.projects = (db.projects || []).concat([{
      id: 'proj_hazard', isDemo: false, name: 'Hazard Co', targetCompany: 'Hazard Co',
      data: { settings: { demoMode: false }, communications: [rec('comm_b_saved', '/sent_emails/comm_b.html')] },
    }]);
    store.writeDb(db);
  });
  store.closeConnection(demoDbPath);

  const server = await startFilesServer({ dir, mode: 'dev', env: { MA_DEMO_SENT_EMAILS_DIR: emailsDir } });
  try {
    const res = await server.request('/api/settings/new-ma', { token: 'admin', method: 'POST', body: {} });
    assert.strictEqual(res.status, 200, `reset -> 200, got ${res.status} ${res.text.slice(0, 120)}`);
    assert.strictEqual(res.body.success, true);
  } finally {
    await server.stop();
  }

  try {
    // only the file the reset itself had created (named, unreferenced) is gone
    assert.strictEqual(fs.existsSync(path.join(emailsDir, 'comm_a.html')), false, 'comm_a.html (named + unreferenced) is deleted');
    for (const name of Object.keys(files)) {
      if (name === 'comm_a.html') continue;
      assert.ok(fs.existsSync(path.join(emailsDir, name)), `${name} survives`);
      assert.ok(fs.readFileSync(path.join(emailsDir, name)).equals(files[name]), `${name} is byte-identical`);
    }
    assert.deepStrictEqual(fs.readdirSync(emailsDir).sort(), Object.keys(files).filter((n) => n !== 'comm_a.html').sort(), 'nothing else changed in the demo-lane dir');

    // the records: customCommunications is reset, the showcase record and the project bundle are not
    const after = store.getOrOpenConnection(demoDbPath, dbFiles.DEAL_SCHEMA_PATH);
    assert.strictEqual(after.prepare('SELECT COUNT(*) AS n FROM customCommunications').get().n, 0, 'customCommunications is empty');
    assert.strictEqual(after.prepare('SELECT COUNT(*) AS n FROM communications').get().n, 1, 'the showcase communications record is untouched');
    assert.strictEqual(after.prepare("SELECT COUNT(*) AS n FROM projects WHERE id = 'proj_hazard'").get().n, 1, 'the project bundle is untouched');
    store.closeConnection(demoDbPath);

    // the repo tree: nothing deleted, the tracked showcase e-mail intact
    const repoAfter = new Set(fs.readdirSync(repoEmails));
    for (const name of repoBefore) assert.ok(repoAfter.has(name), `public/sent_emails/${name} still exists`);
    assert.ok(fs.readFileSync(path.join(repoEmails, SHOWCASE_EMAIL)).equals(showcaseBytes), 'the tracked showcase e-mail is byte-identical');
    for (const name of Object.keys(files)) {
      if (name !== SHOWCASE_EMAIL) assert.ok(!repoAfter.has(name), `the test's ${name} never reached the repo's public/sent_emails`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(ipDir, { recursive: true, force: true });
  }
});
