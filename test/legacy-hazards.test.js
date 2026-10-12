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
