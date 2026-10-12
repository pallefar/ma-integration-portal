'use strict';
// SAFE-04 / D-14-06 (plan 14-05): ONE identity-based static guard, mounted once at
// the edge, answers every spelling of the legacy `/sent_emails` and `/uploads`
// file trees with a fixed 404 in REAL-deal mode, while dev and demo-open keep the
// legacy mounts byte-for-byte.
//
// Task 1 (the tracer): the tracked showcase e-mail is 404 text/plain in a REAL
// child and a byte-identical 200 in a dev child and a demo-open child (anonymous);
// the guard is registered once, in the right place in server.js.
//
// Children boot the REAL app (`require('./server.js')`) on loopback with isolated
// temp MA_* paths (test/helpers/deal-files-server.js); nothing here binds a fixed
// port or touches the committed data/ databases.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { startFilesServer } = require('./helpers/deal-files-server');

const REPO = path.join(__dirname, '..');
const TRACKED_NAME = 'comm_1783454326531.html';
const TRACKED_REL = `public/sent_emails/${TRACKED_NAME}`;
const TRACKED_URL = `/sent_emails/${TRACKED_NAME}`;

const dirs = [];
const servers = {};

function tmpDir(label) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `gsd-static-guard-${label}-`));
  dirs.push(d);
  return d;
}

/** The committed bytes of the tracked showcase e-mail (git blob; the working copy when git is unavailable). */
function committedBytes() {
  const r = spawnSync('git', ['show', `HEAD:${TRACKED_REL}`], { cwd: REPO });
  if (r.status === 0 && r.stdout && r.stdout.length > 0) return r.stdout;
  return fs.readFileSync(path.join(REPO, TRACKED_REL));
}

/** server.js with full-line comments, block comments and trailing ` // ...` comments removed (offsets are only compared, never reported). */
function stripComments(src) {
  return src
    .replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/[ \t]\/\/ .*$/gm, '');
}

test.before(async () => {
  const [real, dev, demo] = await Promise.all([
    startFilesServer({ dir: tmpDir('real'), mode: 'real' }),
    startFilesServer({ dir: tmpDir('dev'), mode: 'dev' }),
    startFilesServer({ dir: tmpDir('demo'), mode: 'dev', env: { DEMO_OPEN: '1' } }),
  ]);
  servers.real = real;
  servers.dev = dev;
  servers.demo = demo;
});

test.after(async () => {
  await Promise.all(Object.values(servers).map((s) => s.stop()));
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

test('static-guard tracer: real mode answers the tracked e-mail 404 text/plain `Not found`, never its bytes and never index.html', async () => {
  const r = await servers.real.request(TRACKED_URL);
  assert.strictEqual(r.status, 404);
  assert.match(String(r.headers['content-type']), /^text\/plain/);
  assert.strictEqual(r.text, 'Not found');
  assert.strictEqual(r.headers['x-content-type-options'], 'nosniff');
  assert.ok(!r.buffer.includes(Buffer.from('<html')), 'no markup in the refusal');
  // positive control: the guard is not a blanket refusal — an ordinary public page still serves.
  const home = await servers.real.request('/index.html');
  assert.strictEqual(home.status, 200, 'an ordinary public page is untouched by the guard');
});

test('static-guard tracer: dev and demo-open serve the tracked e-mail anonymously, byte-identical to its committed blob', async () => {
  const want = committedBytes();
  assert.ok(want.length > 0);
  for (const lane of ['dev', 'demo']) {
    const r = await servers[lane].request(TRACKED_URL);
    assert.strictEqual(r.status, 200, `${lane}: anonymous GET of the tracked e-mail`);
    assert.match(String(r.headers['content-type']), /^text\/html/, `${lane}: content type`);
    assert.ok(r.buffer.equals(want), `${lane}: the bytes equal the committed git blob`);
  }
});

test('static-guard tracer: structural — server.js registers the one guard after the lockdown middleware and before every body parser, route and static handler', () => {
  const src = stripComments(fs.readFileSync(path.join(REPO, 'server.js'), 'utf8'));
  const lockdown = src.indexOf('lockdownMiddleware(credentialLockdown');
  const guard = src.indexOf('staticGuard.middleware');
  assert.ok(lockdown > 0, 'the credential-lockdown middleware is mounted');
  assert.ok(guard > 0, 'the static guard is mounted');
  assert.strictEqual(src.split('staticGuard.middleware').length - 1, 1, 'the guard middleware is registered exactly once');
  assert.ok(lockdown < guard, 'the guard is registered after the lockdown middleware');
  const after = [
    'express.json(',
    "app.get('/'",
    "app.use('/uploads/slides'",
    'htmlRequestVerdict(req.path)',
    'rewriteAsset(',
    "express.static(path.join(__dirname, 'public')",
  ];
  for (const needle of after) {
    const at = src.indexOf(needle);
    assert.ok(at > 0, `${needle} exists in server.js`);
    assert.ok(guard < at, `the guard is registered before ${needle}`);
  }
  // the /api no-store middleware: the first `no-store` set-then-`next()` that follows the lockdown mount.
  const apiNoStore = src.indexOf("res.setHeader('Cache-Control', 'no-store');\n  }\n  next();", lockdown);
  assert.ok(apiNoStore > 0, 'the /api no-store middleware follows the lockdown mount');
  assert.ok(guard < apiNoStore, 'the guard is registered before the /api no-store middleware');
});
