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
// Task 2: every spelling and identity — raw-path HTTP matrix, symlink alias, a
// Unicode case-fold that only the file system resolves, the Windows spellings
// (two independent layers + a win32-gated live row), dev rules with zero fs
// calls, and "real mode never touches public/" (no slides mount, no legacy move).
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
const express = require('express');
const { startFilesServer, rawRequest, publicTreeHash } = require('./helpers/deal-files-server');
const { listenLocal } = require('./helpers/listen-local');
const { createStaticGuard, rulesForMode } = require('../lib/staticGuard.js');
const { windowsAmbiguousPath, windowsFoldedForms } = require('../lib/requestPath.js');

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

// ================================================================== Task 2 ===
const POSIX = process.platform !== 'win32';
const N = TRACKED_NAME;

/** A refused request: fixed 404, text/plain, body `Not found`, never markup or the stored e-mail. */
function assertRefused(r, label) {
  assert.strictEqual(r.status, 404, `${label}: expected 404, got ${r.status}`);
  assert.match(String(r.headers['content-type']), /^text\/plain/, `${label}: content type`);
  assert.strictEqual(r.text, 'Not found', `${label}: fixed body`);
  assert.ok(!r.text.includes('<html'), `${label}: no markup`);
}

/** A throw-away public/ with the two legacy trees, a normal asset and lookalike names. */
function buildTree(label) {
  const root = tmpDir(label || 'tree');
  const pub = path.join(root, 'public');
  fs.mkdirSync(path.join(pub, 'sent_emails'), { recursive: true });
  fs.mkdirSync(path.join(pub, 'uploads', 'slides'), { recursive: true });
  fs.mkdirSync(path.join(pub, 'js'), { recursive: true });
  fs.writeFileSync(path.join(pub, 'sent_emails', 'comm_1.html'), '<html>SECRET-EMAIL</html>');
  fs.writeFileSync(path.join(pub, 'uploads', 'a.png'), 'png');
  fs.writeFileSync(path.join(pub, 'uploads', 'slides', '1_aa_x.html'), '<p>slide</p>');
  fs.writeFileSync(path.join(pub, 'js', 'app.js'), 'ok');
  fs.writeFileSync(path.join(pub, 'index.html'), '<html>home</html>');
  fs.writeFileSync(path.join(pub, 'sent_emails_extra.html'), '<html>extra</html>');
  fs.writeFileSync(path.join(pub, 'uploads-help.html'), '<html>help</html>');
  return { root, pub };
}

// ---- real child, raw-path HTTP: every spelling of the two trees ----------------
const HTTP_SPELLINGS = [
  ['canonical', `/sent_emails/${N}`],
  ['canonical + query string', `/sent_emails/${N}?v=1`],
  ['upper case', `/SENT_EMAILS/${N}`],
  ['mixed case', `/Sent_Emails/${N}`],
  ['percent-encoded letter', `/%73ent_emails/${N}`],
  ['percent-encoded slash', `/sent_emails%2F${N}`],
  ['dot segment, sent raw', `/js/../sent_emails/${N}`],
  ['encoded dot segment', `/js/%2e%2e/sent_emails/${N}`],
  ['duplicate slashes', `//sent_emails//${N}`],
  ['trailing dot', `/sent_emails./${N}`],
  ['trailing space', `/sent_emails%20/${N}`],
  ['backslash separator', `/sent_emails%5C${N}`],
  ['NTFS stream', `/sent_emails::$DATA/${N}`],
  ['8.3 short name', `/SENT_E~1/${N}`],
  ['bare prefix', '/sent_emails'],
  ['bare prefix with slash', '/sent_emails/'],
  ['uploads', '/uploads'],
  ['uploads with slash', '/uploads/'],
  ['uploads slide file', '/uploads/slides/1_aa_probe.html'],
  ['uploads arbitrary path (index.html otherwise)', '/uploads/foo'],
  ['uploads upper case', '/UPLOADS/foo'],
  ['uploads encoded letter', '/%75ploads/slides/x.html'],
  ['uploads dot segment', '/js/../uploads/foo'],
];

test('static-guard real mode: every spelling of /sent_emails and /uploads is a fixed 404 text/plain `Not found` (GET and HEAD, anonymous)', async () => {
  for (const [label, p] of HTTP_SPELLINGS) {
    assertRefused(await servers.real.request(p), `${label} ${p}`);
    const head = await servers.real.request(p, { method: 'HEAD' });
    assert.strictEqual(head.status, 404, `HEAD ${label} ${p}`);
    assert.match(String(head.headers['content-type']), /^text\/plain/, `HEAD ${label}`);
    assert.strictEqual(head.buffer.length, 0, `HEAD ${label}: no body`);
  }
  // an authenticated caller gets the same answer: the guard is above the session gate.
  assertRefused(await servers.real.request(TRACKED_URL, { token: 'il' }), 'authenticated Integration Lead');
  assertRefused(await servers.real.request(TRACKED_URL, { token: 'admin' }), 'authenticated admin');
  // positive controls: neighbours and the app shell are untouched.
  for (const ok of ['/index.html', '/js/transitions.js']) {
    assert.strictEqual((await servers.real.request(ok)).status, 200, `${ok} still serves`);
  }
});

test('static-guard dev: with no rule an extensionless /uploads path reaches the SPA fallback (200 html), never the guard 404', async () => {
  const spa = await servers.dev.request('/uploads/foo');
  assert.strictEqual(spa.status, 200, 'an extensionless /uploads path reaches the SPA fallback in dev');
  assert.match(String(spa.headers['content-type']), /^text\/html/);
  assert.notStrictEqual(spa.text, 'Not found');
  const demo = await servers.demo.request('/uploads/foo');
  assert.strictEqual(demo.status, 200, 'and in demo-open');
});

test('static-guard real mode: a symlink alias of public/sent_emails answers 404 (identity, not spelling); dev serves it',
  { skip: POSIX ? false : 'symlink creation needs privileges on Windows' }, async () => {
    const alias = path.join(REPO, 'public', '__p14_alias');
    let exists = true;
    try { fs.lstatSync(alias); } catch (e) { exists = false; }
    if (exists) throw new Error('refusing to overwrite an existing public/__p14_alias');
    fs.symlinkSync('sent_emails', alias);
    try {
      assertRefused(await servers.real.request(`/__p14_alias/${N}`), 'file through the alias');
      assertRefused(await servers.real.request('/__p14_alias'), 'the alias directory itself');
      const head = await servers.real.request(`/__p14_alias/${N}`, { method: 'HEAD' });
      assert.strictEqual(head.status, 404, 'HEAD through the alias');
      // teeth: where no rule applies the alias really does serve the e-mail (the bypass is live).
      const dev = await servers.dev.request(`/__p14_alias/${N}`);
      assert.strictEqual(dev.status, 200, 'control: the alias is a working path to the e-mail without the guard');
    } finally {
      try { fs.unlinkSync(alias); } catch (e) { /* already gone */ }
    }
  });

// ---- unit: judge() over a temp public/ ------------------------------------------
test('static-guard judge: ruled spellings are refused, lookalikes / assets / /api / undecodable paths pass, a non-read method is judged by spelling only', () => {
  const { pub } = buildTree('judge');
  const guard = createStaticGuard({ publicDir: pub, rules: rulesForMode(true) });
  const refused = [
    '/sent_emails', '/sent_emails/', '/sent_emails/comm_1.html', '/sent_emails/missing.html',
    '/SENT_EMAILS/comm_1.html', '/%73ent_emails/comm_1.html', '/js/../sent_emails/comm_1.html',
    '//sent_emails//comm_1.html', '/sent_emails./comm_1.html', '/sent_emails%20/comm_1.html',
    '/sent_emails%5Ccomm_1.html', '/uploads', '/uploads/', '/uploads/a.png', '/uploads/slides/1_aa_x.html',
    '/uploads/foo', '/Uploads/FOO', '/js./../uploads/a.png',
  ];
  for (const p of refused) assert.strictEqual(guard.judge(p, 'GET').refuse, true, `${p} is refused`);
  const passed = [
    '/', '/index.html', '/js/app.js', '/sent_emails_extra.html', '/uploads-help.html', '/some/page',
    '/api/files/communications/comm_x.html', '/api/uploads', '/%zz',
  ];
  for (const p of passed) assert.strictEqual(guard.judge(p, 'GET').refuse, false, `${p} passes`);
  assert.strictEqual(guard.judge('/sent_emails/comm_1.html', 'POST').refuse, true, 'a spelling match is refused for any method');
  assert.strictEqual(guard.judge('/sent_emails/comm_1.html').refuse, true, 'the method defaults to GET');
});

test('static-guard identity: a symlink alias, a file symlink and an out-of-root symlinked tree are refused by identity alone',
  { skip: POSIX ? false : 'symlink creation needs privileges on Windows' }, () => {
    const { root, pub } = buildTree('identity');
    fs.symlinkSync('sent_emails', path.join(pub, 'alias'));
    fs.symlinkSync(path.join('sent_emails', 'comm_1.html'), path.join(pub, 'alias.html'));
    const guard = createStaticGuard({ publicDir: pub, rules: rulesForMode(true) });
    for (const p of ['/alias', '/alias/comm_1.html', '/alias.html']) {
      const v = guard.judge(p, 'GET');
      assert.strictEqual(v.refuse, true, `${p} resolves into /sent_emails`);
      assert.strictEqual(v.via, 'identity', `${p}: no spelling form names the ruled prefix — only identity catches it`);
      assert.strictEqual(guard.judge(p, 'HEAD').refuse, true, `HEAD ${p}`);
    }
    assert.strictEqual(guard.judge('/alias/nope.html', 'GET').refuse, false, 'a path with no file has no identity (static answers it)');
    assert.strictEqual(guard.judge('/js/app.js', 'GET').refuse, false, 'an ordinary asset is not refused');

    // The ruled tree is itself a symlink to somewhere outside the static root.
    const pub2 = path.join(root, 'public2');
    const outside = path.join(root, 'outside-emails');
    fs.mkdirSync(pub2);
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'x.html'), '<html>SECRET</html>');
    fs.symlinkSync(outside, path.join(pub2, 'sent_emails'));
    fs.symlinkSync(outside, path.join(pub2, 'alias2'));
    const guard2 = createStaticGuard({ publicDir: pub2, rules: rulesForMode(true) });
    const v2 = guard2.judge('/alias2/x.html', 'GET');
    assert.strictEqual(v2.refuse, true, 'an alias of a ruled tree that lives outside the static root');
    assert.strictEqual(v2.via, 'identity');
  });

test('static-guard identity: a Unicode case-fold that only the file system resolves (U+017F -> s) is refused by identity (probed; skipped on volumes that do not fold)', (t) => {
  const { pub } = buildTree('casefold');
  const folded = path.join(pub, '\u017Fent_emails', 'comm_1.html');
  if (!fs.existsSync(folded)) { t.skip('this volume does not fold U+017F to s'); return; }
  const guard = createStaticGuard({ publicDir: pub, rules: rulesForMode(true) });
  const v = guard.judge('/%C5%BFent_emails/comm_1.html', 'GET');
  assert.strictEqual(v.refuse, true, 'the file system resolves the spelling to the ruled tree');
  assert.strictEqual(v.via, 'identity', 'no textual form matches — identity is the only layer that can');
  // and the plain upper-case spelling on a case-insensitive volume (spelling forms already cover it).
  assert.strictEqual(guard.judge('/SENT_EMAILS/comm_1.html', 'GET').refuse, true);
});

test('static-guard identity (HTTP): the file-system case-fold spelling is 404 in a real child (probed against the repo volume)', async (t) => {
  const probe = path.join(REPO, 'public', '\u017Fent_emails', TRACKED_NAME);
  if (!fs.existsSync(probe)) { t.skip('the repo volume does not fold U+017F to s'); return; }
  assertRefused(await servers.real.request(`/%C5%BFent_emails/${N}`), 'U+017F spelling');
  const dev = await servers.dev.request(`/%C5%BFent_emails/${N}`);
  assert.strictEqual(dev.status, 200, 'control: the fold is a live bypass without the guard');
});

test('static-guard dev rules: judge never refuses and makes ZERO fs calls over 1,000 requests; real rules do (positive control for the spy)', () => {
  const { pub } = buildTree('spy');
  const names = ['statSync', 'lstatSync', 'existsSync', 'accessSync', 'openSync', 'readdirSync', 'readlinkSync'];
  const calls = [];
  const originals = {};
  const realpathOriginal = fs.realpathSync;
  const nativeOriginal = fs.realpathSync.native;
  const install = () => {
    for (const n of names) {
      originals[n] = fs[n];
      fs[n] = function spy(...a) { calls.push(n); return originals[n].apply(this, a); };
    }
    const wrapped = function realpathSync(...a) { calls.push('realpathSync'); return realpathOriginal.apply(this, a); };
    wrapped.native = function native(...a) { calls.push('realpathSync.native'); return nativeOriginal.apply(this, a); };
    fs.realpathSync = wrapped;
  };
  const uninstall = () => {
    for (const n of names) fs[n] = originals[n];
    fs.realpathSync = realpathOriginal;
  };
  const dev = createStaticGuard({ publicDir: pub, rules: rulesForMode(false) });
  const real = createStaticGuard({ publicDir: pub, rules: rulesForMode(true) });
  const paths = ['/sent_emails/comm_1.html', '/uploads/a.png', '/SENT_EMAILS/x', '/js/app.js', '/', '/uploads/slides/1_aa_x.html', '/api/me', '/x/../sent_emails/y'];
  let refused = 0;
  let nexted = 0;
  let devCalls = -1;
  let realCalls = 0;
  install();
  try {
    for (let i = 0; i < 1000; i += 1) {
      if (dev.judge(paths[i % paths.length], i % 2 ? 'GET' : 'HEAD').refuse) refused += 1;
    }
    // the middleware as well: a no-rule guard is a bare next() that never touches the response.
    const res = { setHeader() { throw new Error('touched res'); }, status() { throw new Error('touched res'); } };
    for (let i = 0; i < 1000; i += 1) {
      dev.middleware({ path: paths[i % paths.length], method: 'GET' }, res, () => { nexted += 1; });
    }
    devCalls = calls.length;
    real.judge('/js/app.js', 'GET');
    realCalls = calls.length - devCalls;
  } finally {
    uninstall();
  }
  assert.strictEqual(refused, 0, 'dev rules never refuse');
  assert.strictEqual(nexted, 1000, 'every dev request is passed on');
  assert.strictEqual(devCalls, 0, `dev made ${devCalls} fs call(s): ${[...new Set(calls)].join(',')}`);
  assert.ok(realCalls > 0, 'spy positive control: a real-rules identity check does call realpath');
});

test('static-guard dev rules: the guard is transparent — an express.static app answers every legacy spelling identically with and without it', async () => {
  const { pub } = buildTree('transparent');
  const build = (guarded) => {
    const a = express();
    if (guarded) a.use(createStaticGuard({ publicDir: pub, rules: rulesForMode(false) }).middleware);
    a.use(express.static(pub));
    a.use((req, res) => res.status(404).type('text/plain').send('fallback'));
    return a;
  };
  const plain = await listenLocal(build(false));
  const guarded = await listenLocal(build(true));
  try {
    const paths = ['/sent_emails/comm_1.html', '/SENT_EMAILS/comm_1.html', '/uploads/a.png', '/uploads/', '/uploads/slides/1_aa_x.html',
      '/js/../sent_emails/comm_1.html', '/sent_emails', '/index.html', '/nope'];
    const strip = (h) => { const c = { ...h }; delete c.date; return c; };
    for (const p of paths) {
      const a = await rawRequest(plain.address().port, 'GET', p, { 'Accept-Encoding': 'identity' });
      const b = await rawRequest(guarded.address().port, 'GET', p, { 'Accept-Encoding': 'identity' });
      assert.strictEqual(b.status, a.status, `${p}: status`);
      assert.ok(b.buffer.equals(a.buffer), `${p}: bytes`);
      assert.deepStrictEqual(strip(b.headers), strip(a.headers), `${p}: headers`);
    }
  } finally {
    plain.close();
    guarded.close();
  }
});

// ---- Windows spellings: two independent layers ---------------------------------
// What `send` + the Win32 file system resolve a request path to (8.3 names are file-system dependent and not simulated).
function win32Resolve(root, urlPath) {
  const decoded = decodeURIComponent(urlPath);
  const joined = path.win32.join(root, path.win32.normalize('.' + path.win32.sep + decoded));
  return joined.split('\\').map((seg, i) => (i === 0 ? seg : seg.replace(/::\$DATA$/i, '').replace(/[. ]+$/, ''))).join('\\');
}

const WIN_SPELLINGS = [
  { url: '/sent_emails./x', names: 'sent_emails\\x', via: 'spelling' },
  { url: '/sent_emails%20/x', names: 'sent_emails\\x', via: 'spelling' },
  { url: '/uploads%5Cslides%5Cx.html', names: 'uploads\\slides\\x.html', via: 'spelling' },
  { url: '/sent_emails::$DATA/x', names: 'sent_emails\\x', via: 'spelling' },
  { url: '/SENT_E~1/x', names: null, via: 'windows-spelling' },
];

test('static-guard windows: each spelling is refused by the guard on its own AND by the Phase 13 first-middleware predicate on its own', () => {
  const { pub } = buildTree('win');
  const guard = createStaticGuard({ publicDir: pub, rules: rulesForMode(true) });
  const root = 'C:\\portal\\public';
  for (const s of WIN_SPELLINGS) {
    if (s.names) {
      assert.strictEqual(win32Resolve(root, s.url).toLowerCase(), `${root}\\${s.names}`.toLowerCase(),
        `${s.url}: under Win32 this spelling names the legacy file (the threat is real)`);
    }
    assert.strictEqual(windowsAmbiguousPath(s.url), true, `${s.url}: windowsAmbiguousPath (the first middleware) refuses it alone`);
    const v = guard.judge(s.url, 'GET');
    assert.strictEqual(v.refuse, true, `${s.url}: the guard refuses it alone`);
    assert.strictEqual(v.via, s.via, `${s.url}: refused by ${s.via}`);
  }
  // The folding layer is independent of the predicate: these are named WITHOUT consulting windowsAmbiguousPath.
  assert.ok(windowsFoldedForms('/sent_emails./x').includes('/sent_emails/x'));
  assert.ok(windowsFoldedForms('/sent_emails%20/x').includes('/sent_emails/x'));
  assert.ok(windowsFoldedForms('/uploads%5Cslides%5Cx.html').includes('/uploads/slides/x.html'));
  assert.ok(windowsFoldedForms('/sent_emails::$DATA/x').includes('/sent_emails/x'));
});

test('static-guard windowsFoldedForms (PD-16): decode once, fold, strip, normalise, collapse, lowercase, de-duplicate', () => {
  const has = (p, want) => assert.ok(windowsFoldedForms(p).includes(want), `${p} -> ${want} in ${JSON.stringify(windowsFoldedForms(p))}`);
  has('/SENT_EMAILS/x', '/sent_emails/x');
  has('/%73ent_emails/x', '/sent_emails/x');
  has('//sent_emails//x/', '/sent_emails/x');
  has('/js./../sent_emails/x', '/sent_emails/x');
  has('/a%5Cb', '/a/b');
  has('/sent_emails/x/', '/sent_emails/x');
  has('/a/../b', '/b');
  assert.deepStrictEqual(windowsFoldedForms('/%zz'), ['/%zz'], 'an undecodable path yields its raw spelling only');
  assert.deepStrictEqual(windowsFoldedForms('/'), ['/']);
  assert.deepStrictEqual(windowsFoldedForms(''), ['/']);
  const forms = windowsFoldedForms('/sent_emails/x');
  assert.strictEqual(new Set(forms).size, forms.length, 'de-duplicated');
});

test('static-guard windows (live): on a Windows host the spellings are 404 in a real child',
  { skip: process.platform !== 'win32' ? 'Windows-only: proves the Win32 path resolution itself (the platform-independent proof is the two-layer row above)' : false },
  async () => {
    const live = [...WIN_SPELLINGS.map((w) => w.url), `/sent_emails./${N}`, `/sent_emails%20/${N}`,
      '/uploads%5Cslides%5C1_aa_probe.html', `/sent_emails::$DATA/${N}`, `/SENT_E~1/${N}`];
    for (const s of live) assertRefused(await servers.real.request(s), s);
  });

// ---- real mode never touches public/ -------------------------------------------
test('static-guard real mode: no /uploads/slides mount and no legacy slide move — a planted public/uploads/slides file stays byte-identical, unserved (move opted in)', async () => {
  const uploadsDir = path.join(REPO, 'public', 'uploads');
  const legacyDir = path.join(uploadsDir, 'slides');
  const name = '1_aa_probe.html';
  const planted = path.join(legacyDir, name);
  const otherSuiteCopy = path.join(REPO, 'data', 'slides', name);
  const body = Buffer.from('<p id="p14-legacy-probe">legacy</p>');
  assert.ok(!fs.existsSync(path.join(REPO, 'public', 'api')), 'public/api does not exist: static never serves /api, so the guard may skip it');
  const hadUploads = fs.existsSync(uploadsDir);
  const hadLegacy = fs.existsSync(legacyDir);
  try {
    for (let attempt = 1; ; attempt += 1) {
      fs.mkdirSync(legacyDir, { recursive: true });
      fs.writeFileSync(planted, body, { flag: 'wx' });
      // Everything outside the two legacy writable lanes (other suites write those in parallel).
      const before = publicTreeHash(undefined, { exclude: ['sent_emails', 'uploads'] });
      const s = await startFilesServer({ dir: tmpDir('legacy-move'), mode: 'real', env: { MA_TEST_LEGACY_SLIDE_MOVE: '1' } });
      try {
        const r = await s.request(`/uploads/slides/${name}`);
        assert.ok(!fs.existsSync(path.join(s.dataDir, 'slides', name)), 'the real-mode boot did not move the legacy slide into its slide directory');
        const inPlace = fs.existsSync(planted) ? fs.readFileSync(planted) : null;
        if (inPlace === null && attempt < 2 && fs.existsSync(otherSuiteCopy)) {
          // A parallel suite's DEV boot (slide-upload-safety (d), move opted in) swept the shared legacy dir; retry once.
          if (fs.readFileSync(otherSuiteCopy).equals(body)) fs.rmSync(otherSuiteCopy, { force: true });
          continue;
        }
        assert.ok(inPlace && inPlace.equals(body), 'the planted legacy slide is still in public/uploads/slides, byte-identical');
        assertRefused(r, `GET /uploads/slides/${name}`);
        assert.strictEqual(publicTreeHash(undefined, { exclude: ['sent_emails', 'uploads'] }), before, 'the rest of public/ is unchanged');
        break;
      } finally {
        await s.stop();
      }
    }
  } finally {
    fs.rmSync(planted, { force: true });
    if (fs.existsSync(otherSuiteCopy) && fs.readFileSync(otherSuiteCopy).equals(body)) fs.rmSync(otherSuiteCopy, { force: true });
    if (!hadLegacy) { try { fs.rmdirSync(legacyDir); } catch (e) { /* not empty or absent */ } }
    if (!hadUploads) { try { fs.rmdirSync(uploadsDir); } catch (e) { /* not empty or absent */ } }
  }
});

test('static-guard structural: the legacy slide move and the four /uploads/slides registrations are skipped in real mode', () => {
  const src = stripComments(fs.readFileSync(path.join(REPO, 'server.js'), 'utf8'));
  assert.ok(/if \(!dbFiles\.IS_REAL_MODE\) slideUpload\.migrateLegacySlidesAtBoot\(\);/.test(src), 'the legacy move call is gated on !IS_REAL_MODE');
  assert.ok(/^slideUpload\.sweepStaleTmp\(\);/m.test(src), 'sweepStaleTmp stays ungated (it works outside public/)');
  const constants = src.indexOf('const slideNotFound');
  assert.ok(constants > 0, 'the slide constants stay outside the gated block');
  const gate = src.indexOf('if (!dbFiles.IS_REAL_MODE) {', constants);
  const terminal = src.indexOf('htmlRequestVerdict(req.path)');
  assert.ok(gate > constants && gate < terminal, 'a real-mode gate follows the slide constants and precedes the terminal .html middleware');
  const registrations = [
    'SLIDE_MOUNT_PREFIX_RE.test(req.path)',
    'slideUpload.mountFileName(req.path)',
    'express.static(slideUpload.slidesDir()',
    "app.use('/uploads/slides', slideNotFound)",
  ];
  for (const needle of registrations) {
    const at = src.indexOf(needle, constants);
    assert.ok(at > gate && at < terminal, `${needle} sits inside the real-mode gate`);
  }
  assert.ok(src.indexOf("app.use('/uploads/slides'") > gate, 'no /uploads/slides registration precedes the gate');
});
