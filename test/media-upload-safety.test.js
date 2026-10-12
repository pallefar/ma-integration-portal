// Phase 13 quick task 13-QUICK-media: POST /api/media must not store active
// content. public/uploads/ is the PUBLIC static root (same origin, app CSP), so an
// uploaded .html/.htm/.svg — or an .html loading an uploaded same-origin .js —
// would run with the viewer's session. The write side now allows only
// png/jpg/jpeg/webp/pdf: FINAL extension AND declared type AND magic bytes, <= 10
// MiB decoded (lib/slideUpload.js checkMediaUpload), with the fixed refusal bodies
// Phase 14 (D-14-04) specifies. DELETE /api/media/:id unlinks only a regular file
// directly inside public/uploads/.
//
// Isolation: every MA_* path is a throwaway directory. The upload directory itself
// is this checkout's gitignored public/uploads (the route's fixed location), so
// every file this suite creates is tracked by exact name and removed in `finally`;
// "unchanged listing" assertions ignore the names other suites own (busy-503's
// probe) and only compare what a refusal could have written.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-media-upload-safety-'));
process.env.MA_CONTROL_DB_PATH = path.join(TMP_DIR, 'control.db');
process.env.MA_RUNTIME_DB_PATH = path.join(TMP_DIR, 'runtime.db');
process.env.MA_DEMO_DB_PATH = path.join(TMP_DIR, 'demo.db');
process.env.MA_DEALS_DIR = path.join(TMP_DIR, 'deals');
process.env.MA_AUDIT_DB_PATH = path.join(TMP_DIR, 'audit.db');
process.env.MA_SLIDES_UPLOAD_DIR = path.join(TMP_DIR, 'slides');
process.env.ADMIN_TOKEN = '';
for (const key of ['MA_MODE', 'MA_DATA_DIR', 'DEMO_OPEN']) delete process.env[key];

const { listenLocal } = require('./helpers/listen-local');
const store = require('../db/store.js');
const dbFiles = require('../db/dbFiles.js');
const sessionsDb = require('../db/sessions.js');
const { ensureUser } = require('./helpers/seed-identity.js');
const slideUpload = require('../lib/slideUpload.js');

const app = require('../server.js');

const controlConn = store.getOrOpenConnection(dbFiles.CONTROL_DB_PATH, dbFiles.CONTROL_SCHEMA_PATH);
const runtimeConn = store.getOrOpenConnection(dbFiles.RUNTIME_DB_PATH, dbFiles.RUNTIME_SCHEMA_PATH);

const REPO = path.join(__dirname, '..');
const UPLOADS = path.join(REPO, 'public', 'uploads');
const PUBLIC_DIR = path.join(REPO, 'public');
const MIB = 1024 * 1024;

const TYPE_REFUSED = { error: 'This file type is not allowed.', code: 'media-type-refused' };
const TOO_LARGE = { error: 'This file is too large.', code: 'media-too-large' };

// One marker per run: every upload name carries it, so a refusal that wrote
// anything — under any stored name — is visible in the listing.
const RUN = 'mus' + crypto.randomBytes(3).toString('hex');
const nm = (suffix) => `${RUN}-${suffix}`;

// ---- minimal REAL bytes of each allowed type (only the signatures matter) ----
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'), Buffer.from([0xff, 0xd9])]);
const WEBP = Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.from([0x1a, 0, 0, 0]), Buffer.from('WEBPVP8 ', 'latin1'), Buffer.alloc(14)]);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');
const HTML = Buffer.from('<!doctype html><title>x</title><script>fetch("/api/sessions")</script>', 'utf8');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>', 'utf8');

const dataUrl = (mime, buf) => `data:${mime};base64,${buf.toString('base64')}`;

function adminToken(username) {
  ensureUser(controlConn, { username, role: 'admin' });
  return sessionsDb.createSession(runtimeConn, { username, role: 'admin', ttlMs: 12 * 60 * 60 * 1000 });
}
function roleToken(username, role) {
  ensureUser(controlConn, { username, role });
  return sessionsDb.createSession(runtimeConn, { username, role, ttlMs: 12 * 60 * 60 * 1000 });
}
const cookie = (token) => `ma_session=${token}`;

async function call(base, token, method, urlPath, body) {
  const opts = { method, headers: {} };
  if (token) opts.headers.Cookie = cookie(token);
  if (body !== undefined && body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, opts);
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}
const post = (base, token, body) => call(base, token, 'POST', '/api/media', body);

const withServer = async (fn) => {
  const server = await listenLocal(app);
  try { return await fn(`http://127.0.0.1:${server.address().port}`); } finally { server.close(); }
};

// Names this suite created under public/uploads (and elsewhere) — removed at the end.
const created = new Set();
function track(p) { created.add(p); return p; }
test.after(() => {
  for (const p of created) { try { fs.rmSync(p, { force: true }); } catch (e) { /* best effort */ } }
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (e) { /* best effort */ }
});

/** Listing of public/uploads limited to names this run could have written (null = no such directory). */
function ownListing() {
  try { return fs.readdirSync(UPLOADS).filter((n) => n.includes(RUN)).sort(); } catch (e) { return null; }
}
/** The whole listing minus the one name family another suite (busy-503) owns. */
function wholeListing() {
  try { return fs.readdirSync(UPLOADS).filter((n) => !n.includes('busy-503-contract-probe')).sort(); } catch (e) { return null; }
}
const storedPath = (url) => path.join(UPLOADS, path.basename(url));

// =============================================================== unit: the checker ===
test('media-upload-safety (unit a): the allowlist is exactly png/jpg/jpeg/webp/pdf, sharing the slide type table', () => {
  assert.deepStrictEqual(Object.keys(slideUpload.MEDIA_TYPES).sort(), ['jpeg', 'jpg', 'pdf', 'png', 'webp']);
  for (const ext of Object.keys(slideUpload.MEDIA_TYPES)) {
    assert.strictEqual(slideUpload.MEDIA_TYPES[ext], slideUpload.SLIDE_TYPES[ext], `${ext}: one definition per type`);
  }
  assert.deepStrictEqual(slideUpload.MEDIA_REFUSALS.type, TYPE_REFUSED);
  assert.deepStrictEqual(slideUpload.MEDIA_REFUSALS.tooLarge, TOO_LARGE);
});

test('media-upload-safety (unit b): every allowed type is judged ok with its MIME; the verdict carries the decoded bytes', () => {
  const cases = [['a.png', 'image/png', PNG], ['a.JPG', 'image/jpeg', JPEG], ['a.jpeg', 'image/jpeg', JPEG],
    ['a.webp', 'image/webp', WEBP], ['a.Pdf', 'application/pdf', PDF]];
  for (const [fileName, mime, buf] of cases) {
    const v = slideUpload.checkMediaUpload({ fileName, fileData: dataUrl(mime, buf) });
    assert.strictEqual(v.ok, true, fileName);
    assert.strictEqual(v.mime, mime);
    assert.strictEqual(v.safeName, fileName);
    assert.ok(Buffer.compare(v.buffer, buf) === 0, `${fileName}: decoded bytes round-trip`);
    // the `kind` field alone also declares the type (bare base64 payload)
    const k = slideUpload.checkMediaUpload({ fileName, fileData: buf.toString('base64'), declaredType: mime });
    assert.strictEqual(k.ok, true, `${fileName} via kind`);
  }
});

test('media-upload-safety (unit c): the size is judged on the arithmetic size BEFORE any base64 decode; exactly 10 MiB is fine, one byte more is refused', () => {
  const at = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(10 * MIB - 8)]);
  const over = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(10 * MIB + 1 - 8)]);
  assert.strictEqual(at.length, 10 * MIB);
  assert.strictEqual(slideUpload.checkMediaUpload({ fileName: 'big.png', fileData: dataUrl('image/png', at) }).ok, true, 'exactly 10 MiB');

  const overUrl = dataUrl('image/png', over);
  const realFrom = Buffer.from;
  let base64Decodes = 0;
  Buffer.from = function patched(...a) { if (a[1] === 'base64') base64Decodes += 1; return realFrom.apply(this, a); };
  let v;
  try { v = slideUpload.checkMediaUpload({ fileName: 'big.png', fileData: overUrl }); } finally { Buffer.from = realFrom; }
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.status, 413);
  assert.deepStrictEqual(v.body, TOO_LARGE);
  assert.strictEqual(base64Decodes, 0, 'an oversize payload is refused without being decoded');
});

test('media-upload-safety (unit d): extension is judged on the FINAL extension of the sanitized stored name', () => {
  const refused = (fileName, fileData) => slideUpload.checkMediaUpload({ fileName, fileData });
  const png = dataUrl('image/png', PNG);
  for (const name of ['x.png.html', 'x.html', 'x.htm', 'x.svg', 'x.js', 'x.exe', 'x.txt', 'noext', 'png', '.png', 'x.png.', 'x.png ', 'x.png\u0000.html', 'x.png/../y.html', '', 'x.php.png.php']) {
    const v = refused(name, png);
    assert.strictEqual(v.ok, false, JSON.stringify(name));
    assert.strictEqual(v.status, 415, JSON.stringify(name));
    assert.deepStrictEqual(v.body, TYPE_REFUSED, JSON.stringify(name));
  }
  // not a string at all -> still a fixed refusal, never a throw
  for (const bad of [null, undefined, 42, {}, []]) {
    assert.strictEqual(slideUpload.checkMediaUpload({ fileName: bad, fileData: png }).ok, false);
    assert.strictEqual(slideUpload.checkMediaUpload({ fileName: 'a.png', fileData: bad }).ok, false);
  }
  assert.strictEqual(slideUpload.checkMediaUpload(undefined).ok, false);
});

test('media-upload-safety (unit e): resolveMediaFile names only a file DIRECTLY inside the uploads root', () => {
  const root = path.join(os.tmpdir(), 'ma-uploads-root');
  const ok = slideUpload.resolveMediaFile('/uploads/1760000000000_logo.png', root);
  assert.strictEqual(ok, path.join(root, '1760000000000_logo.png'));
  for (const bad of ['/uploads/slides/x.html', '/uploads/slides/', '/uploads/../server.js', '/uploads/..%2fserver.js',
    '/uploads/a/b.png', '/uploads/..\\server.js', '/uploads/.hidden.png', '/uploads/x.png:stream', '/uploads/PROGRA~1.png',
    '/uploads/', '/uploads', '/server.js', '', null, undefined, 7, '/uploads/x y.png', '/uploads//etc/passwd',
    '/uploads/' + 'a'.repeat(300)]) {
    assert.strictEqual(slideUpload.resolveMediaFile(bad, root), null, JSON.stringify(bad));
  }
});

// ========================================================== route: POST /api/media ===
test('media-upload-safety (a): refusals — active content, double extensions, type mismatch, bad magic, bad encoding, oversize — are fixed 415/413 and create NOTHING', async () => {
  const token = adminToken('media-admin-a');
  await withServer(async (base) => {
    const before = { whole: wholeListing(), own: ownListing(), media: (await call(base, token, 'GET', '/api/media')).body };
    const png = dataUrl('image/png', PNG);
    const html = dataUrl('text/html', HTML);
    const bigPng = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(10 * MIB + 1 - 8)]);

    const type415 = [
      // active content by extension — with the declared type and bytes of the format itself
      [nm('a.html'), html, undefined], [nm('a.htm'), html, undefined],
      [nm('a.svg'), dataUrl('image/svg+xml', SVG), undefined], [nm('a.js'), dataUrl('text/javascript', Buffer.from('alert(1)')), undefined],
      [nm('a.exe'), dataUrl('application/octet-stream', Buffer.from('MZ')), undefined], [nm('a.txt'), dataUrl('text/plain', Buffer.from('hi')), undefined],
      [nm('noext'), png, undefined], [nm('a.png.html'), png, undefined], [nm('a.png.svg'), png, undefined],
      [nm('a.PNG.php'), png, undefined], [nm('a.html.'), html, undefined],
      // a polyglot: HTML bytes under an image extension -> magic mismatch
      [nm('a.html.png'), dataUrl('image/png', HTML), undefined],
      [nm('b.png'), dataUrl('image/png', SVG), undefined],
      [nm('c.jpg'), dataUrl('image/jpeg', PNG), undefined],
      [nm('d.webp'), dataUrl('image/webp', Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1')), undefined],
      [nm('e.pdf'), dataUrl('application/pdf', HTML), undefined],
      // declared type must name the extension's MIME
      [nm('f.png'), dataUrl('image/jpeg', PNG), undefined],
      [nm('g.png'), dataUrl('text/html', PNG), undefined],
      [nm('h.png'), png, 'text/html'],                    // header ok, kind lies
      [nm('i.png'), PNG.toString('base64'), undefined],   // no declared type at all
      [nm('j.png'), PNG.toString('base64'), 'image/svg+xml'],
      // not a base64 data URL / not base64
      [nm('k.png'), 'data:image/png,' + encodeURIComponent(PNG.toString('latin1')), undefined],
      [nm('l.png'), 'data:image/png;base64,@@@not-base64@@@', undefined],
      [nm('m.png'), 'data:image/png;base64', undefined],
    ];
    for (const [fileName, fileData, kind] of type415) {
      const r = await post(base, token, kind === undefined ? { fileName, fileData } : { fileName, fileData, kind });
      assert.strictEqual(r.status, 415, `${fileName} -> ${r.status} ${JSON.stringify(r.body)}`);
      assert.deepStrictEqual(r.body, TYPE_REFUSED, fileName);
      assert.ok(!JSON.stringify(r.body).includes(RUN), 'a refusal never echoes the file name');
    }

    const big = await post(base, token, { fileName: nm('big.png'), fileData: dataUrl('image/png', bigPng) });
    assert.strictEqual(big.status, 413);
    assert.deepStrictEqual(big.body, TOO_LARGE);

    // an oversize payload with a refused extension is the TYPE refusal (extension is judged first)
    const bigHtml = await post(base, token, { fileName: nm('big.html'), fileData: dataUrl('image/png', bigPng) });
    assert.strictEqual(bigHtml.status, 415);

    const afterOwn = ownListing();
    assert.deepStrictEqual(afterOwn === null ? [] : afterOwn, [], 'no refused upload wrote a file (under any stored name)');
    if (before.whole === null) {
      // the directory did not exist: a refusal must not have created it (others may legitimately race — only our marker matters)
      assert.deepStrictEqual(ownListing() || [], []);
    } else {
      const afterWhole = wholeListing() || [];
      assert.deepStrictEqual(afterWhole.filter((n) => n.includes(RUN)), before.own || []);
    }
    const mediaAfter = (await call(base, token, 'GET', '/api/media')).body;
    assert.deepStrictEqual(mediaAfter, before.media, 'no media record was added by a refusal');
  });
});

test('media-upload-safety (b): PNG, JPEG, WebP and PDF are stored and served with the right Content-Type (nosniff)', async () => {
  const token = adminToken('media-admin-b');
  await withServer(async (base) => {
    const cases = [
      ['logo.png', 'image/png', PNG], ['photo.jpg', 'image/jpeg', JPEG], ['photo2.jpeg', 'image/jpeg', JPEG],
      ['pic.webp', 'image/webp', WEBP], ['doc.pdf', 'application/pdf', PDF],
    ];
    for (const [suffix, mime, buf] of cases) {
      const fileName = nm(suffix);
      const r = await post(base, token, { fileName, fileData: dataUrl(mime, buf), kind: mime });
      assert.strictEqual(r.status, 200, `${suffix}: ${JSON.stringify(r.body)}`);
      assert.strictEqual(r.body.success, true);
      const m = r.body.media;
      assert.deepStrictEqual(Object.keys(m).sort(), ['fileName', 'id', 'kind', 'timestamp', 'url']);
      assert.strictEqual(m.fileName, fileName);
      assert.strictEqual(m.kind, mime);
      assert.match(m.url, new RegExp(`^/uploads/\\d+_${fileName.replace(/\./g, '\\.')}$`));
      track(storedPath(m.url));
      assert.ok(Buffer.compare(fs.readFileSync(storedPath(m.url)), buf) === 0, `${suffix}: the stored bytes are the decoded upload`);

      const res = await fetch(base + m.url, { headers: { Cookie: cookie(token) } });
      assert.strictEqual(res.status, 200, `${suffix}: served`);
      assert.strictEqual((res.headers.get('content-type') || '').split(';')[0], mime, `${suffix}: Content-Type`);
      assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(Buffer.compare(Buffer.from(await res.arrayBuffer()), buf) === 0, `${suffix}: served bytes`);
    }
    const list = (await call(base, token, 'GET', '/api/media')).body;
    for (const [suffix] of cases) assert.ok(list.some((m) => m.fileName === nm(suffix)), `${suffix} listed`);
  });
});

test('media-upload-safety (c): a data-URL upload without `kind` uses the header; a bare base64 upload needs `kind`; the upload name is sanitised exactly as before', async () => {
  const token = adminToken('media-admin-c');
  await withServer(async (base) => {
    const a = await post(base, token, { fileName: nm('no kind.png'), fileData: dataUrl('image/png', PNG) });
    assert.strictEqual(a.status, 200, JSON.stringify(a.body));
    track(storedPath(a.body.media.url));
    assert.strictEqual(a.body.media.fileName, nm('no_kind.png'), 'spaces and other characters -> `_`');
    assert.strictEqual(a.body.media.kind, 'image/png');

    const b = await post(base, token, { fileName: nm('bare.png'), fileData: PNG.toString('base64'), kind: 'image/png' });
    assert.strictEqual(b.status, 200, JSON.stringify(b.body));
    track(storedPath(b.body.media.url));
  });
});

test('media-upload-safety (d): admin-only — pmo/hrbp/employee/anonymous are refused before any decoding or write', async () => {
  const before = ownListing();
  await withServer(async (base) => {
    for (const role of ['pmo', 'hrbp', 'employee']) {
      const t = roleToken(`media-${role}-d`, role);
      const r = await post(base, t, { fileName: nm(`${role}.png`), fileData: dataUrl('image/png', PNG) });
      assert.ok(r.status === 403, `${role} -> ${r.status}`);
    }
    const anon = await post(base, null, { fileName: nm('anon.png'), fileData: dataUrl('image/png', PNG) });
    assert.ok(anon.status === 401 || anon.status === 403, `anonymous -> ${anon.status}`);
    assert.deepStrictEqual(ownListing(), before, 'nothing written');
  });
});

test('media-upload-safety (e): the check runs before any filesystem call in the route; the busy-503 / 500 handling is kept', () => {
  const src = fs.readFileSync(path.join(REPO, 'server.js'), 'utf8');
  const start = src.indexOf("app.post('/api/media'");
  const end = src.indexOf("app.delete('/api/media/:id'");
  assert.ok(start > 0 && end > start);
  const handler = src.slice(start, end);
  const check = handler.indexOf('checkMediaUpload(');
  assert.ok(check > 0, 'the handler calls checkMediaUpload');
  for (const fsCall of ['fs.existsSync', 'fs.mkdirSync', 'fs.writeFileSync']) {
    assert.ok(handler.indexOf(fsCall) > check, `${fsCall} comes after the verdict`);
  }
  assert.ok(/res\.status\(verdict\.status\)\.json\(verdict\.body\)/.test(handler), 'the fixed refusal body is returned verbatim');
  assert.ok(/isBusyError\(e\)\)\s*throw e/.test(handler), 'writeDb contention still reaches the central 503 middleware');
  assert.ok(handler.includes("`${Date.now()}_${safeName}`"), 'the stored name keeps its `${Date.now()}_` prefix');
});

test('media-upload-safety (h) / SC-05: a failed upload logs the error CODE only — never the fs error object, its path or the admin-chosen file name', async () => {
  const token = adminToken('media-admin-h');
  const name = nm('quarterly-target-acme-deal.png');
  const realWrite = fs.writeFileSync;
  const realError = console.error;
  const logged = [];
  fs.writeFileSync = function (target, ...rest) {
    if (typeof target === 'string' && target.includes(RUN)) {
      throw Object.assign(new Error(`ENAMETOOLONG: name too long, open '${target}'`), { code: 'ENAMETOOLONG', path: target, syscall: 'open', errno: -63 });
    }
    return realWrite.call(this, target, ...rest);
  };
  console.error = (...args) => { logged.push(args); };
  let res;
  const before = ownListing();
  try {
    res = await withServer((base) => post(base, token, { fileName: name, fileData: dataUrl('image/png', PNG) }));
  } finally {
    fs.writeFileSync = realWrite;
    console.error = realError;
  }
  assert.strictEqual(res.status, 500);
  assert.deepStrictEqual(res.body, { error: 'Media upload failed.' });
  const line = logged.map((args) => args.map((a) => (typeof a === 'string' ? a : require('util').inspect(a))).join(' ')).join('\n');
  assert.ok(/Media upload failed:/.test(line) && /ENAMETOOLONG/.test(line), `the code is logged (got: ${line})`);
  assert.ok(!line.includes(RUN) && !line.includes('quarterly-target') && !line.includes('acme'), 'no part of the file name is logged');
  assert.ok(!line.includes('public') && !line.includes('uploads') && !line.includes(REPO), 'no filesystem path is logged');
  assert.deepStrictEqual(ownListing(), before, 'the induced failure wrote nothing');
});

// ======================================================= route: DELETE /api/media/:id ===
test('media-upload-safety (f): deleting an uploaded media item removes its file and its record', async () => {
  const token = adminToken('media-admin-f');
  await withServer(async (base) => {
    const up = await post(base, token, { fileName: nm('del.png'), fileData: dataUrl('image/png', PNG) });
    assert.strictEqual(up.status, 200);
    const file = track(storedPath(up.body.media.url));
    assert.ok(fs.existsSync(file));
    const del = await call(base, token, 'DELETE', `/api/media/${up.body.media.id}`);
    assert.strictEqual(del.status, 200);
    assert.deepStrictEqual(del.body, { success: true, message: 'Media deleted.' });
    assert.strictEqual(fs.existsSync(file), false, 'the file is gone');
    const list = (await call(base, token, 'GET', '/api/media')).body;
    assert.ok(!list.some((m) => m.id === up.body.media.id), 'the record is gone');
  });
});

test('media-upload-safety (g): delete containment — a record whose url is a traversal, the slides subtree or a symlink drops the record but never unlinks outside public/uploads or a non-regular file', async () => {
  const token = adminToken('media-admin-g');
  // Decoys: one outside the repo (reached by `..` from public/), one in the slides subtree
  // (name is not a servable slide ext, so the legacy-slide boot move never touches it), one
  // symlink inside uploads pointing at a third file.
  const outside = track(path.join(TMP_DIR, `${RUN}-outside.txt`));
  fs.writeFileSync(outside, 'must survive');
  const slidesDir = path.join(UPLOADS, 'slides');
  fs.mkdirSync(slidesDir, { recursive: true });
  const inSlides = track(path.join(slidesDir, `${RUN}-decoy.txt`));
  fs.writeFileSync(inSlides, 'must survive');
  const linkTarget = track(path.join(TMP_DIR, `${RUN}-link-target.png`));
  fs.writeFileSync(linkTarget, PNG);
  fs.mkdirSync(UPLOADS, { recursive: true });
  const linkName = `1760000000000_${RUN}-link.png`;
  const linkPath = track(path.join(UPLOADS, linkName));
  let symlinked = true;
  try { fs.symlinkSync(linkTarget, linkPath); } catch (e) { symlinked = false; /* no symlink privilege (Windows) */ }

  const relOutside = '/' + path.relative(PUBLIC_DIR, outside).split(path.sep).join('/');
  assert.ok(relOutside.startsWith('/../'), 'the decoy is reached by traversal from public/');
  const seeds = [
    { id: `media_${RUN}_trav`, url: relOutside },
    { id: `media_${RUN}_slides`, url: `/uploads/slides/${RUN}-decoy.txt` },
    { id: `media_${RUN}_dots`, url: `/uploads/../${path.basename(outside)}` },
  ];
  if (symlinked) seeds.push({ id: `media_${RUN}_link`, url: `/uploads/${linkName}` });

  const db = store.readDb();
  db.media = db.media || [];
  for (const s of seeds) db.media.push({ id: s.id, fileName: 'x', kind: 'application/octet-stream', url: s.url, timestamp: new Date().toISOString() });
  store.writeDb(db);

  await withServer(async (base) => {
    for (const s of seeds) {
      const del = await call(base, token, 'DELETE', `/api/media/${s.id}`);
      assert.strictEqual(del.status, 200, s.id);
    }
    const list = (await call(base, token, 'GET', '/api/media')).body;
    for (const s of seeds) assert.ok(!list.some((m) => m.id === s.id), `${s.id}: the record is dropped`);
  });
  assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'must survive', 'a traversal url never unlinked a file outside public/uploads');
  assert.strictEqual(fs.readFileSync(inSlides, 'utf8'), 'must survive', 'the slides subtree is not touched');
  if (symlinked) {
    assert.ok(fs.lstatSync(linkPath).isSymbolicLink(), 'a symlink is not a regular file — not unlinked');
    assert.ok(Buffer.compare(fs.readFileSync(linkTarget), PNG) === 0, 'and its target is untouched');
  }
});

// ---- Phase 14 (D-14-04): lanes, quota, deletes ----------------------------------
// Plan 14-03 EXTENDS the contract above (the rows above are untouched): the per-deal
// destination, the per-lane quota (`MA_MEDIA_QUOTA_MB`, 413 `media-quota-exceeded`),
// lane routing (deal store / demo lane / real-mode 409) and record-then-file deletes.
// Rows that need MA_DEMO_MEDIA_DIR, MA_MEDIA_QUOTA_MB or MA_MODE=real boot CHILD
// servers through test/helpers/deal-files-server.js on throwaway MA_* paths; the
// in-process app above keeps its unset-override demo-store contract.
const { startFilesServer } = require('./helpers/deal-files-server');

const QUOTA_REFUSED = { error: 'The media library is full.', code: 'media-quota-exceeded' };
const DEAL_REQUIRED = { error: 'Choose a deal first: files are kept with a deal.', dealRequired: true };
const P14_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-media-p14-'));
const p14Started = [];

test.after(async () => {
  for (const s of p14Started) { try { await s.stop(); } catch (e) { /* best effort */ } }
  try { fs.rmSync(P14_ROOT, { recursive: true, force: true }); } catch (e) { /* best effort */ }
});

/** Start (once per label) a child server under P14_ROOT/<label>; `makeEnv(dir)` returns its extra MA_* env. */
const p14Memo = new Map();
function p14Server(label, mode, makeEnv) {
  if (!p14Memo.has(label)) {
    const dir = path.join(P14_ROOT, label);
    fs.mkdirSync(dir, { recursive: true });
    const env = makeEnv ? makeEnv(dir) : {};
    p14Memo.set(label, startFilesServer({ dir, mode, env }).then((s) => { s.root = dir; p14Started.push(s); return s; }));
  }
  return p14Memo.get(label);
}
// The dev child most rows share: its own demo lane dir (MA_DEMO_MEDIA_DIR), so no row
// here writes the checkout's public/uploads. `quotaServer()` adds a 1 MB lane quota.
const devLaneDir = (dir) => path.join(dir, 'lane', 'media');
const devServer = () => p14Server('dev', 'dev', (dir) => ({ MA_DEMO_MEDIA_DIR: devLaneDir(dir) }));
const quotaServer = () => p14Server('quota', 'dev', (dir) => ({ MA_DEMO_MEDIA_DIR: devLaneDir(dir), MA_MEDIA_QUOTA_MB: '1' }));
const realServer = () => p14Server('real', 'real');

/** `name:size` listing of a directory, sorted (null = no such directory). */
function dirListing(dir) {
  try { return fs.readdirSync(dir).sort().map((n) => `${n}:${fs.statSync(path.join(dir, n)).size}`); } catch (e) { return null; }
}
const dealMediaDir = (s, which) => path.join(s.dealsDir, `${s.dealIds[which]}.files`, 'media');
const mediaPost = (s, token, body) => s.request('/api/media', { method: 'POST', token, body });
const sizedPng = (bytes) => Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(bytes - 8)]);

// ------------------------------------------------------------ Task 1: the tracer ---
test('media-upload-safety (P14 unit): checkMediaUpload(input, { dir, quotaBytes }) judges the lane quota AFTER the type and size verdicts; one-argument verdicts are unchanged', () => {
  const dir = fs.mkdtempSync(path.join(P14_ROOT, 'quota-unit-'));
  fs.writeFileSync(path.join(dir, 'existing.png'), Buffer.alloc(Math.floor(0.9 * MIB)));
  const png = (bytes) => dataUrl('image/png', sizedPng(bytes));
  const opts = { dir, quotaBytes: MIB };

  const full = slideUpload.checkMediaUpload({ fileName: 'a.png', fileData: png(Math.floor(0.2 * MIB)) }, opts);
  assert.strictEqual(full.ok, false);
  assert.strictEqual(full.status, 413);
  assert.deepStrictEqual(full.body, QUOTA_REFUSED);
  assert.deepStrictEqual(slideUpload.MEDIA_REFUSALS.quota, QUOTA_REFUSED);

  assert.strictEqual(slideUpload.checkMediaUpload({ fileName: 'a.png', fileData: png(Math.floor(0.2 * MIB)) }).ok, true, 'one argument: no quota is judged');
  assert.strictEqual(slideUpload.checkMediaUpload({ fileName: 'a.png', fileData: png(Math.floor(0.05 * MIB)) }, opts).ok, true, 'under the quota');

  const svg = slideUpload.checkMediaUpload({ fileName: 'a.svg', fileData: dataUrl('image/svg+xml', SVG) }, opts);
  assert.strictEqual(svg.status, 415);
  assert.deepStrictEqual(svg.body, TYPE_REFUSED, 'the type verdict precedes the quota verdict');
  const big = slideUpload.checkMediaUpload({ fileName: 'a.png', fileData: png(10 * MIB + 1) }, { dir, quotaBytes: 1 });
  assert.strictEqual(big.status, 413);
  assert.deepStrictEqual(big.body, TOO_LARGE, 'the size verdict precedes the quota verdict');

  assert.deepStrictEqual(slideUpload.MEDIA_REFUSALS.type, TYPE_REFUSED);
  assert.deepStrictEqual(slideUpload.MEDIA_REFUSALS.tooLarge, TOO_LARGE);
  assert.strictEqual(typeof slideUpload.mediaQuotaBytes(), 'number');
  assert.ok(slideUpload.mediaQuotaBytes() > 0);
});

test('media-upload-safety (P14 tracer): an admin bound to deal A stores a PNG in the deal store, the record carries no original name, and the gated route serves it sandboxed', async () => {
  const s = await devServer();
  const dir = dealMediaDir(s, 'A');
  assert.strictEqual(dirListing(dir), null, 'deal A has no media directory yet');

  const r = await mediaPost(s, 'adminA', { fileName: 'logo.png', fileData: dataUrl('image/png', PNG) });
  assert.strictEqual(r.status, 200, r.text);
  assert.strictEqual(r.body.success, true);
  const m = r.body.media;
  assert.deepStrictEqual(Object.keys(m).sort(), ['fileBytes', 'fileSha256', 'id', 'kind', 'timestamp', 'url']);
  assert.match(m.url, /^\/api\/files\/media\/media_[a-z0-9]+\.png$/);
  const name = path.basename(m.url);
  assert.strictEqual(name, `${m.id}.png`, 'the stored name is the record id + extension');
  assert.strictEqual(m.kind, 'image/png');
  assert.strictEqual(m.fileBytes, PNG.length);
  assert.strictEqual(m.fileSha256, crypto.createHash('sha256').update(PNG).digest('hex'));
  assert.ok(Buffer.compare(fs.readFileSync(path.join(dir, name)), PNG) === 0, 'the stored bytes are the decoded upload');
  assert.deepStrictEqual(fs.readdirSync(dir), [name], 'nothing else (no temp file) is left in the kind directory');
  assert.strictEqual(dirListing(devLaneDir(s.root)), null, 'the demo lane directory was not touched');

  const served = await s.request(m.url, { token: 'adminA' });
  assert.strictEqual(served.status, 200);
  assert.strictEqual(served.headers['content-type'], 'image/png');
  assert.strictEqual(served.headers['content-security-policy'], slideUpload.SLIDE_SANDBOX_CSP);
  assert.strictEqual(served.headers['x-content-type-options'], 'nosniff');
  assert.strictEqual(served.headers['cache-control'], 'no-store');
  assert.ok(Buffer.compare(served.buffer, PNG) === 0);

  // D-14-02 / PD-12: the original file name is nowhere.
  const list = await s.request('/api/media', { token: 'adminA' });
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.some((x) => x.id === m.id), 'the record is listed in deal A');
  const audit = await s.request(`/api/admin/audit?deal=${s.dealIds.A}&limit=500`, { token: 'admin' });
  assert.strictEqual(audit.status, 200);
  assert.ok(audit.text.includes(m.id), 'the record write reached the deal audit trail (positive control)');
  for (const [label, text] of [['response', r.text], ['list', list.text], ['file headers', served.rawHeaders.join('\n')], ['audit', audit.text], ['url', m.url]]) {
    assert.ok(!/logo/i.test(text), `the original file name must not appear in the ${label}`);
  }
});

// ------------------------------------- Task 2: refusals in every lane, quota, 409 ---
// One fixture list, run against each lane (demo store, dev deal-bound, real deal-bound).
const LANE_REFUSALS = [
  ['a.svg', dataUrl('image/svg+xml', SVG), 415, TYPE_REFUSED],
  ['a.html', dataUrl('text/html', HTML), 415, TYPE_REFUSED],
  ['a.txt', dataUrl('text/plain', Buffer.from('hi')), 415, TYPE_REFUSED],
  ['a.exe', dataUrl('application/octet-stream', Buffer.from('MZ')), 415, TYPE_REFUSED],
  ['noext', dataUrl('image/png', PNG), 415, TYPE_REFUSED],
  ['declared.png', dataUrl('image/jpeg', PNG), 415, TYPE_REFUSED], // declared type disagrees with the extension
  ['polyglot.png', dataUrl('image/png', HTML), 415, TYPE_REFUSED], // bad magic bytes
  ['big.png', dataUrl('image/png', sizedPng(10 * MIB + 1)), 413, TOO_LARGE],
];

async function assertLaneRefusals(label, s, token, laneDir) {
  const first = await mediaPost(s, token, { fileName: 'seed.png', fileData: dataUrl('image/png', PNG) });
  assert.strictEqual(first.status, 200, `${label}: the lane accepts a valid PNG (positive control): ${first.text}`);
  const listingBefore = dirListing(laneDir);
  assert.ok(listingBefore && listingBefore.length >= 1, `${label}: the positive control landed in ${laneDir}`);
  const mediaBefore = (await s.request('/api/media', { token })).text;
  for (const [fileName, fileData, status, body] of LANE_REFUSALS) {
    const r = await mediaPost(s, token, { fileName, fileData });
    assert.strictEqual(r.status, status, `${label}: ${fileName} -> ${r.status} ${r.text.slice(0, 120)}`);
    assert.deepStrictEqual(r.body, body, `${label}: ${fileName}`);
  }
  assert.deepStrictEqual(dirListing(laneDir), listingBefore, `${label}: no refusal wrote or changed a file in the lane directory`);
  assert.strictEqual((await s.request('/api/media', { token })).text, mediaBefore, `${label}: no refusal changed the media collection`);
}

test('media-upload-safety (P14 lanes): the shipped 415/413 bodies are answered in the demo lane, the dev deal lane and the real deal lane, and nothing is written', async () => {
  const dev = await devServer();
  await assertLaneRefusals('demo lane', dev, 'admin', devLaneDir(dev.root));
  await assertLaneRefusals('dev deal lane', dev, 'adminA', dealMediaDir(dev, 'A'));
  const real = await realServer();
  await assertLaneRefusals('real deal lane', real, 'adminA', dealMediaDir(real, 'A'));
});

test('media-upload-safety (P14 quota): the quota is per lane — a full deal A refuses media-quota-exceeded while deal B and the demo lane accept the same PNG', async () => {
  const s = await quotaServer();
  const fill = await mediaPost(s, 'adminA', { fileName: 'fill.png', fileData: dataUrl('image/png', sizedPng(Math.floor(0.9 * MIB))) });
  assert.strictEqual(fill.status, 200, fill.text);
  const dirA = dealMediaDir(s, 'A');
  const listingA = dirListing(dirA);
  const mediaA = (await s.request('/api/media', { token: 'adminA' })).text;

  const over = dataUrl('image/png', sizedPng(Math.floor(0.2 * MIB)));
  const refused = await mediaPost(s, 'adminA', { fileName: 'over.png', fileData: over });
  assert.strictEqual(refused.status, 413);
  assert.deepStrictEqual(refused.body, QUOTA_REFUSED);
  assert.deepStrictEqual(dirListing(dirA), listingA, 'the refused upload wrote nothing');
  assert.strictEqual((await s.request('/api/media', { token: 'adminA' })).text, mediaA, 'and no record');

  // The demo lane (an unbound admin session) has its own directory and its own quota use.
  const demo = await mediaPost(s, 'admin', { fileName: 'over.png', fileData: over });
  assert.strictEqual(demo.status, 200, demo.text);
  assert.match(demo.body.media.url, /^\/uploads\/\d+_over\.png$/);
  assert.ok(fs.existsSync(path.join(devLaneDir(s.root), path.basename(demo.body.media.url))));

  // Deal B: bind the admin session to it for this one upload, then back to the demo store.
  const sel = await s.request('/api/deals/select', { method: 'POST', token: 'admin', body: { dealId: s.dealIds.B } });
  assert.strictEqual(sel.status, 200, sel.text);
  try {
    const b = await mediaPost(s, 'admin', { fileName: 'over.png', fileData: over });
    assert.strictEqual(b.status, 200, b.text);
    assert.match(b.body.media.url, /^\/api\/files\/media\/media_[a-z0-9]+\.png$/);
    assert.deepStrictEqual(fs.readdirSync(dealMediaDir(s, 'B')), [path.basename(b.body.media.url)]);
  } finally {
    await s.request('/api/deals/select', { method: 'POST', token: 'admin', body: { dealId: null } });
  }
  assert.deepStrictEqual(dirListing(dirA), listingA, 'deal A is unchanged by the other lanes');
});

test('media-upload-safety (P14 real 409): real mode, no deal — POST and DELETE /api/media answer exactly the dealRequired body before the payload is judged; nothing is written', async () => {
  const s = await realServer();
  const marker = `MEDIA-409-${RUN}`;
  const png = Buffer.concat([PNG, Buffer.from(marker)]); // still a PNG: only the signature is judged
  const post409 = await mediaPost(s, 'admin', { fileName: 'seed.png', fileData: dataUrl('image/png', png) });
  assert.strictEqual(post409.status, 409);
  assert.deepStrictEqual(post409.body, DEAL_REQUIRED);
  assert.ok(!('conflict' in post409.body), 'no `conflict` key');
  // Refused BEFORE the checker: even a payload the checker would refuse is a 409, not a 415.
  const worse = await mediaPost(s, 'admin', { fileName: 'a.svg', fileData: dataUrl('image/svg+xml', SVG) });
  assert.strictEqual(worse.status, 409);
  assert.deepStrictEqual(worse.body, DEAL_REQUIRED);
  const del = await s.request('/api/media/media_unknown', { method: 'DELETE', token: 'admin' });
  assert.strictEqual(del.status, 409);
  assert.deepStrictEqual(del.body, DEAL_REQUIRED);
  assert.ok(!('conflict' in del.body));

  const { publicTreeContains } = require('./helpers/deal-files-server');
  assert.deepStrictEqual(publicTreeContains(marker, s.dataDir), [], 'nothing of this request reached the real data dir');
  assert.deepStrictEqual(publicTreeContains(marker), [], 'nor the public/ tree');
  assert.strictEqual(fs.existsSync(path.join(s.dealsDir, `${s.dealIds.B}.files`)), false);
});

test('media-upload-safety (P14 override mount): with MA_DEMO_MEDIA_DIR set the demo-lane upload is served at its legacy /uploads URL; /uploads/slides stays the slides mount', async () => {
  const s = await devServer();
  const up = await mediaPost(s, 'admin', { fileName: 'mount.png', fileData: dataUrl('image/png', PNG) });
  assert.strictEqual(up.status, 200, up.text);
  assert.match(up.body.media.url, /^\/uploads\/\d+_mount\.png$/);
  assert.ok(fs.existsSync(path.join(devLaneDir(s.root), path.basename(up.body.media.url))), 'the file is in the override directory');
  assert.strictEqual(fs.existsSync(path.join(REPO, 'public', 'uploads', path.basename(up.body.media.url))), false, 'and not in the checkout');

  const served = await s.request(up.body.media.url);
  assert.strictEqual(served.status, 200);
  assert.strictEqual(served.headers['content-type'], 'image/png');
  assert.strictEqual(served.headers['x-content-type-options'], 'nosniff');
  assert.ok(Buffer.compare(served.buffer, PNG) === 0);

  // The override mount never reaches a dotfile, a directory or the slides subtree.
  fs.mkdirSync(path.join(devLaneDir(s.root), 'slides'), { recursive: true });
  fs.writeFileSync(path.join(devLaneDir(s.root), 'slides', 'x.png'), PNG);
  fs.writeFileSync(path.join(devLaneDir(s.root), '.hidden.png'), PNG);
  for (const p of ['/uploads/slides/x.png', '/uploads/slides/anything', '/uploads/.hidden.png', '/uploads/slides']) {
    const r = await s.request(p);
    assert.strictEqual(r.status, 404, `${p} -> ${r.status}`);
    assert.ok(Buffer.compare(r.buffer, PNG) !== 0, `${p} does not carry the planted bytes`);
  }
});

test('media-upload-safety (P14 quota env): MA_MEDIA_QUOTA_MB is a positive integer, else 100 MiB with exactly one [media] warning that names no path', () => {
  const { spawnSync } = require('child_process');
  const probe = "const s = require('./lib/slideUpload.js'); process.stdout.write(String(s.mediaQuotaBytes()) + ',' + String(s.mediaQuotaBytes()));";
  const run = (value) => {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (k.startsWith('MA_')) delete env[k];
    if (value !== undefined) env.MA_MEDIA_QUOTA_MB = value;
    return spawnSync(process.execPath, ['-e', probe], { cwd: REPO, env, encoding: 'utf8' });
  };
  const warnings = (r) => r.stderr.split('\n').filter((l) => l.includes('[media]'));
  const unset = run(undefined);
  assert.strictEqual(unset.status, 0, unset.stderr);
  assert.strictEqual(unset.stdout, `${100 * MIB},${100 * MIB}`);
  assert.deepStrictEqual(warnings(unset), []);
  const two = run('2');
  assert.strictEqual(two.stdout, `${2 * MIB},${2 * MIB}`);
  assert.deepStrictEqual(warnings(two), []);
  for (const bad of ['abc', '0', '-5', '1.5']) {
    const r = run(bad);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, `${100 * MIB},${100 * MIB}`, `${bad}: falls back to 100 MiB`);
    assert.strictEqual(warnings(r).length, 1, `${bad}: exactly one warning, got ${JSON.stringify(warnings(r))}`);
    assert.ok(!warnings(r)[0].includes(REPO), 'the warning names no path');
  }
});

test('media-upload-safety (P14 structural): the POST handler calls checkMediaUpload once, with the lane directory, after the lane check', () => {
  const src = fs.readFileSync(path.join(REPO, 'server.js'), 'utf8');
  const start = src.indexOf("app.post('/api/media'");
  const end = src.indexOf("app.delete('/api/media/:id'");
  const handler = src.slice(start, end);
  assert.strictEqual(handler.split('checkMediaUpload(').length - 1, 1, 'exactly one checker call');
  assert.ok(/checkMediaUpload\([^;]*\{\s*dir:/.test(handler), 'the call passes the lane directory as its second argument');
  assert.ok(handler.indexOf('fileLane(') > -1 && handler.indexOf('fileLane(') < handler.indexOf('checkMediaUpload('), 'the lane is resolved first');
  assert.ok(handler.indexOf('DEAL_REQUIRED_BODY') < handler.indexOf('checkMediaUpload('), 'and refused before the payload is judged');
});
