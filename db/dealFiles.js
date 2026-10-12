'use strict';
// SAFE-04 / D-14-01..D-14-05 (Phase 14, plan 14-01): the per-deal FILE store.
//
// A real deal's communications (rendered e-mails), media and slide uploads live in
// `<DEALS_DIR>/<dealId>.files/<kind>/<server-minted-name>` beside the deal's own
// database file. This module is the ONLY owner of that layout: every plan that
// writes, reads, lists or removes a deal file calls the functions below and
// builds no path of its own (the directory itself comes from
// db/dbFiles.js dealFilesDir()).
//
// [security] R1-06 / R1-10: before this module a rendered communication was
// written to public/sent_emails/<id>.html and served sessionless by
// express.static to anyone who could guess or be handed the URL, shared by every
// deal and never audited — pre-announcement MNPI left the deal boundary. The
// mitigation is layered, not one fix:
//   1. LOCATION: the store sits outside every static root, so no static handler
//      or path spelling (Windows `%5C`, `.`-trailing, 8.3, `::$DATA`) can resolve
//      into it; only the gated route (server.js, /api/files/<kind>/:file) reads it.
//   2. NAMES: server-minted, one segment, `^<prefix>_[a-z0-9]{1,64}\.<ext>$`,
//      checked CASE-SENSITIVELY and BEFORE any filesystem call. Every
//      Windows-only alias fails the regex by construction, so a request name
//      never reaches fs unless it is exactly a minted name.
//   3. CONTAINMENT: the directory is built by dbFiles.dealFilesDir() (id regex +
//      kind allowlist), the joined path's dirname must equal that directory,
//      directories are lstat'ed (no symlinked store), the file is lstat'ed as a
//      regular file, opened O_NOFOLLOW where the platform defines it and fstat'ed
//      again on the descriptor (and compared by dev/ino to the lstat on POSIX).
//   4. PUBLISH: temp -> fsync -> no-overwrite link (EEXIST-atomic), so a failed
//      or partial write never leaves a servable fragment; temp names start with
//      `.` so neither the route regex nor the byte counters ever see them.
//   5. PRIVACY: directories 0700, files 0600 (POSIX), assertTestIsolation() before
//      every write so `node --test` can never write the committed data/ tree.
//
// Never a file NAME in an event or log line here (names are MNPI-adjacent;
// removal events carry counts only).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dbFiles = require('./dbFiles');
const { SLIDE_SANDBOX_CSP } = require('../lib/slideUpload');

const REPO_ROOT = path.join(__dirname, '..');

// ---------------------------------------------------------------------------
// Kinds and names (PD-1 / PD-2)
// ---------------------------------------------------------------------------

// `clearanceScoped` is the Phase 18 seam: a kind marked true must call
// recordVisibleTo() before serving. None is today (a flag, not a code path).
const FILE_KINDS = Object.freeze({
  communications: Object.freeze({
    prefix: 'comm',
    exts: Object.freeze(['html']),
    nameRe: /^comm_[a-z0-9]{1,64}\.html$/,
    clearanceScoped: false,
  }),
  media: Object.freeze({
    prefix: 'media',
    exts: Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'pdf']),
    nameRe: /^media_[a-z0-9]{1,64}\.(?:png|jpg|jpeg|webp|pdf)$/,
    clearanceScoped: false,
  }),
  slides: Object.freeze({
    prefix: 'slidefile',
    exts: Object.freeze(['html', 'htm', 'pdf', 'png', 'jpg', 'jpeg', 'webp']),
    nameRe: /^slidefile_[a-z0-9]{1,64}\.(?:html|htm|pdf|png|jpg|jpeg|webp)$/,
    clearanceScoped: false,
  }),
});

/** True only when `kind` is a known kind and `name` is exactly a server-minted name of it. */
function isFileName(kind, name) {
  if (typeof kind !== 'string' || typeof name !== 'string') return false;
  if (!Object.prototype.hasOwnProperty.call(FILE_KINDS, kind)) return false;
  return FILE_KINDS[kind].nameRe.test(name);
}

/** The extension (lower-case, no dot) of a name that already passed isFileName(). */
function extOf(name) {
  return name.slice(name.lastIndexOf('.') + 1);
}

// ---------------------------------------------------------------------------
// Lanes (D-14-01: the lane follows the RESOLVED STORE, not a settings flag)
// ---------------------------------------------------------------------------

// The fixed body of the real-mode "no deal" refusal. Exactly this object: no
// `conflict` key (the client's conflict dialog keys on `conflict: true`).
const DEAL_REQUIRED_BODY = Object.freeze({
  error: 'Choose a deal first: files are kept with a deal.',
  dealRequired: true,
});

/**
 * Which store a file write belongs to, from `req.dealContext` (set by the deal
 * resolver before any handler runs):
 *   { lane: 'deal', dealId }  a deal-bound request, in EVERY mode;
 *   { lane: 'demo' }          the demo store, outside real mode only (legacy
 *                             public/ layout, byte-for-byte unchanged);
 *   { lane: 'refused' }       everything else — in real mode a request that did
 *                             not resolve to a deal never writes a file.
 */
function fileLane(dealContext) {
  const kind = dealContext && dealContext.kind;
  if (kind === 'deal' && typeof dealContext.dealId === 'string' && dbFiles.DEAL_ID_RE.test(dealContext.dealId)) {
    return { lane: 'deal', dealId: dealContext.dealId };
  }
  if (kind === 'demo' && !dbFiles.IS_REAL_MODE) return { lane: 'demo' };
  return { lane: 'refused' };
}

// ---------------------------------------------------------------------------
// Containment helpers
// ---------------------------------------------------------------------------

/** A real directory — never a symlink or a file standing in for one. */
function isPlainDir(p) {
  try { return fs.lstatSync(p).isDirectory(); } catch (e) { return false; }
}

// Errors that mean "this is not a servable file" (-> null); anything else
// (EMFILE, EIO, ...) is a host fault and propagates to the central 500.
const NOT_A_FILE_CODES = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'EISDIR', 'EACCES', 'EPERM', 'EINVAL', 'ENAMETOOLONG']);
const NO_HARDLINK_CODES = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS']);

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// ---------------------------------------------------------------------------
// Write (PD-3)
// ---------------------------------------------------------------------------

/**
 * Publish `buffer` as `<dealId>.files/<kind>/<name>`: temp (exclusive, 0600) ->
 * fsync -> link(2) to the final name (fails with EEXIST rather than replacing
 * an existing file) -> unlink temp. Where hard links are unsupported
 * (EPERM/ENOTSUP/ENOSYS) the temp is copied with COPYFILE_EXCL instead. Any
 * failure removes the temp and rethrows. Returns { path, bytes, sha256 }.
 * Throws for an invalid deal id, kind or name — it never sanitises.
 */
function writeDealFile(dealId, kind, name, buffer) {
  const dir = dbFiles.dealFilesDir(dealId, kind); // throws on a bad id / kind
  if (!isFileName(kind, name)) {
    throw new Error('db/dealFiles.js: writeDealFile() rejected a file name that is not a server-minted name for this kind');
  }
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('db/dealFiles.js: writeDealFile() needs a Buffer');
  }
  const final = path.join(dir, name);
  if (path.dirname(final) !== dir) {
    throw new Error('db/dealFiles.js: writeDealFile() rejected a name that escapes the kind directory');
  }
  // [security] D-12-06: BEFORE anything is created — a refused path creates nothing.
  dbFiles.assertTestIsolation(final);
  dbFiles.ensurePrivateDir(dir);
  const root = path.dirname(dir);
  if (!isPlainDir(root) || !isPlainDir(dir)) {
    throw new Error('db/dealFiles.js: the deal file store is not a plain directory — refusing to write');
  }

  const temp = path.join(dir, `.${name}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  let fd = null;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    let offset = 0;
    while (offset < buffer.length) {
      offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    // Tighten BEFORE publishing: the link / copy below carries the temp's mode.
    dbFiles.chmodPrivateFile(temp);
    try {
      fs.linkSync(temp, final);
    } catch (e) {
      if (!e || !NO_HARDLINK_CODES.has(e.code)) throw e;
      fs.copyFileSync(temp, final, fs.constants.COPYFILE_EXCL);
    }
  } catch (e) {
    if (fd !== null) { try { fs.closeSync(fd); } catch (closeErr) { /* surface the original error */ } }
    try { fs.unlinkSync(temp); } catch (unlinkErr) { /* never created or already gone */ }
    throw e;
  }
  // The file is published; a temp that cannot be removed is a dotfile no route
  // regex matches and no byte counter reads — never a reason to fail the write.
  try { fs.unlinkSync(temp); } catch (unlinkErr) { /* ignore */ }
  return { path: final, bytes: buffer.length, sha256: sha256Hex(buffer) };
}

// ---------------------------------------------------------------------------
// Read (PD-4)
// ---------------------------------------------------------------------------

/**
 * Open a stored file for reading. Returns `{ fd, size }` (the CALLER owns the
 * descriptor and must close it or hand it to a stream) or null when the name,
 * the directory or the file is not exactly a regular file this store wrote.
 * The name regex runs first: a name failing it reaches no fs call at all.
 */
function openDealFile(dealId, kind, name) {
  if (!isFileName(kind, name)) return null;
  let dir;
  try { dir = dbFiles.dealFilesDir(dealId, kind); } catch (e) { return null; }
  const full = path.join(dir, name);
  if (path.dirname(full) !== dir) return null;
  let fd = null;
  try {
    if (!isPlainDir(path.dirname(dir)) || !isPlainDir(dir)) return null;
    const lst = fs.lstatSync(full);
    if (!lst.isFile()) return null; // a symlink is not a regular file under lstat
    const noFollow = typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0;
    fd = fs.openSync(full, fs.constants.O_RDONLY | noFollow);
    const st = fs.fstatSync(fd);
    if (!st.isFile()) { fs.closeSync(fd); return null; }
    // POSIX: the descriptor must be the very file lstat saw (a swap between the
    // two calls is refused). Windows reports no stable ino, so the regular-file
    // fstat above is the check there.
    if (process.platform !== 'win32' && (st.ino !== lst.ino || st.dev !== lst.dev)) {
      fs.closeSync(fd);
      return null;
    }
    return { fd, size: st.size };
  } catch (e) {
    if (fd !== null) { try { fs.closeSync(fd); } catch (closeErr) { /* ignore */ } }
    if (e && NOT_A_FILE_CODES.has(e.code)) return null;
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Unlink / byte counting (PD-4, D-14-03 quota seam)
// ---------------------------------------------------------------------------

/**
 * Remove ONE stored file. Only a regex-valid name that is a regular file
 * directly inside the kind directory is ever unlinked: a symlink, a directory,
 * a name failing the regex and an absent file all return false and are left
 * exactly as they were. Returns true when a file was removed. A failure to
 * unlink logs ONE counts-only line (the error code) that names no file or deal
 * and returns false — the stored record is the caller's to drop or keep.
 */
function unlinkDealFile(dealId, kind, name) {
  if (!isFileName(kind, name)) return false;
  let dir;
  try { dir = dbFiles.dealFilesDir(dealId, kind); } catch (e) { return false; }
  const full = path.join(dir, name);
  if (path.dirname(full) !== dir) return false;
  try {
    if (!isPlainDir(path.dirname(dir)) || !isPlainDir(dir)) return false;
    if (!fs.lstatSync(full).isFile()) return false; // symlink / directory: untouched
    fs.unlinkSync(full);
    return true;
  } catch (e) {
    const code = e && typeof e.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(e.code) ? e.code : 'UNKNOWN';
    if (code === 'ENOENT') return false; // already gone: not a failure
    console.warn(`[security] a deal file could not be removed (${code}) — it was left in place`);
    return false;
  }
}

/**
 * Run `write` (the record write that follows a file publish); if it throws,
 * remove the file that was just stored and rethrow the ORIGINAL error untouched
 * (a busy write still reaches the central 503). A stored file no record names
 * would count against the deal's byte quota and never be reachable or removable
 * (T-14-11). Every "file first, then the record" call site uses this.
 */
function removeOnFailure(dealId, kind, name, write) {
  try {
    return write();
  } catch (e) {
    unlinkDealFile(dealId, kind, name);
    throw e;
  }
}

/**
 * Total bytes of the regular files in a deal's kind directory whose names are
 * server-minted names. Dot/temp files (an in-progress or crashed publish) and
 * strays are NOT counted, so a failed write can never consume quota. An absent
 * directory is 0. Throws for an invalid deal id or kind (the caller bug).
 */
function kindBytes(dealId, kind) {
  const dir = dbFiles.dealFilesDir(dealId, kind);
  let names;
  try { names = fs.readdirSync(dir); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return 0;
    throw e;
  }
  let total = 0;
  for (const name of names) {
    if (!isFileName(kind, name)) continue;
    try {
      const st = fs.lstatSync(path.join(dir, name));
      if (st.isFile()) total += st.size;
    } catch (e) { /* raced away */ }
  }
  return total;
}

// ---------------------------------------------------------------------------
// End of life (D-14-05)
// ---------------------------------------------------------------------------

/** Count + size of every regular file under `root`, never following a symlink. */
function treeTotals(root) {
  let count = 0;
  let bytes = 0;
  (function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      try {
        const st = fs.lstatSync(p);
        if (st.isFile()) { count += 1; bytes += st.size; }
      } catch (err) { /* raced away */ }
    }
  }(root));
  return { count, bytes };
}

/**
 * Remove a deal's whole file store (`<id>.files/`) as ONE audited unit.
 *
 *   recordEvent({ action: 'deal-files-removed', after: { count, bytes, trigger } })
 *
 * is called FIRST — before the first unlink — so a deal can never lose its files
 * without a durable trail, and a recorder that throws (a busy audit.db) leaves
 * every file in place. The event carries totals only: never a file name.
 * `trigger` is one of 'deal-delete' | 'audit-purge' | 'rerun-finish'.
 *
 * Returns { removed: true, count, bytes }, or { removed: false } — recording
 * nothing — for `legacy`, an id failing DEAL_ID_RE, or an absent root (so a
 * rerun or a second delete is idempotent). ANY removal failure records
 * `deal-files-remove-failed` { trigger, code } (code 'UNKNOWN' when it is not a
 * plain token) right after the removal row. EBUSY/EPERM (a Windows handle held by
 * another process) then throws an error whose code is SQLITE_BUSY_FSLOCK, which
 * the central error middleware answers as the fixed 503 + Retry-After (the
 * controlStore.deleteDeal remap precedent); the retry removes what is left. Every
 * other failure (EACCES, EIO, ENOTEMPTY, ...) throws a path-free error carrying
 * the plain code, so the route answers 500 and the CLI prints the code only.
 */
function removeDealFiles(dealId, opts) {
  const { recordEvent, trigger } = opts || {};
  if (typeof dealId !== 'string' || !dbFiles.DEAL_ID_RE.test(dealId)) return { removed: false };
  const root = dbFiles.dealFilesDir(dealId);
  if (!isPlainDir(root)) return { removed: false };
  if (typeof recordEvent !== 'function') {
    throw new TypeError('db/dealFiles.js: removeDealFiles() needs a recordEvent function (deletion is always audited)');
  }
  const totals = treeTotals(root);
  recordEvent({ action: 'deal-files-removed', after: { count: totals.count, bytes: totals.bytes, trigger } });
  try {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 2, retryDelay: 25 });
  } catch (e) {
    // [security] The `deal-files-removed` row above already claims the removal, so
    // EVERY failure leaves a `deal-files-remove-failed` row beside it (a trail that
    // says "removed" for a tree still on disk is the wrong failure mode for a legal
    // control). The code is recorded only when it is a plain token; anything else
    // (no code, a path-shaped value) is 'UNKNOWN' - never echoed.
    const code = e && typeof e.code === 'string' && /^[A-Z][A-Z0-9_]{1,39}$/.test(e.code) ? e.code : 'UNKNOWN';
    recordEvent({ action: 'deal-files-remove-failed', after: { trigger, code } });
    if (code === 'EBUSY' || code === 'EPERM') {
      const busy = new Error(`db/dealFiles.js: removeDealFiles() could not remove the deal file store — held open by another process (${code})`);
      busy.code = 'SQLITE_BUSY_FSLOCK';
      busy.cause = e;
      throw busy;
    }
    // Any other failure stays a REAL failure (the route answers 500, not the
    // retryable 503). Node's fs error message embeds the absolute store path and
    // the central handler logs err.stack, so it is re-thrown under a fixed,
    // path-free message that keeps only the plain code; the original rides on
    // `cause` for in-process diagnosis and is never printed.
    const failure = new Error(`db/dealFiles.js: removeDealFiles() could not remove the deal file store (${code})`);
    if (code !== 'UNKNOWN') failure.code = code;
    failure.cause = e;
    throw failure;
  }
  return { removed: true, count: totals.count, bytes: totals.bytes };
}

// ---------------------------------------------------------------------------
// Demo lane directories (PD-7)
// ---------------------------------------------------------------------------

const demoDirs = new Map();

/**
 * Where the DEMO store keeps a kind's files: communications =
 * MA_DEMO_SENT_EMAILS_DIR || <repo>/public/sent_emails; media =
 * MA_DEMO_MEDIA_DIR || <repo>/public/uploads; slides = the Phase 13 slides
 * directory. Resolved once per process. Throws in real-deal mode: the demo lane
 * never writes files there. The overrides exist for dev/demo hosts and tests
 * (so a suite never writes the repo's public/ tree); unset = byte-for-byte the
 * legacy location.
 */
function demoLaneDir(kind) {
  if (dbFiles.IS_REAL_MODE) {
    throw new Error('db/dealFiles.js: demoLaneDir() is unavailable in real-deal mode — the demo lane never writes files there');
  }
  if (demoDirs.has(kind)) return demoDirs.get(kind);
  let dir;
  if (kind === 'communications') {
    dir = process.env.MA_DEMO_SENT_EMAILS_DIR || path.join(REPO_ROOT, 'public', 'sent_emails');
  } else if (kind === 'media') {
    dir = process.env.MA_DEMO_MEDIA_DIR || path.join(REPO_ROOT, 'public', 'uploads');
  } else if (kind === 'slides') {
    dir = require('../lib/slideUpload').slidesDir();
  } else {
    throw new Error(`db/dealFiles.js: demoLaneDir() has no directory for kind ${JSON.stringify(kind)}`);
  }
  const resolved = path.resolve(dir);
  demoDirs.set(kind, resolved);
  return resolved;
}

// ---------------------------------------------------------------------------
// Response headers (D-14-02)
// ---------------------------------------------------------------------------

// The communication reply document: no script, no network, no forms; inline
// styles and data: images only (compileHtmlEmail() emits inline styles and an
// inline SVG, no external resource). `sandbox` with no allow-* token gives the
// document an opaque origin even when the URL is opened top-level.
const COMM_RESPONSE_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'";

const CONTENT_TYPES = Object.freeze({
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
});

/**
 * { contentType, csp } for a served file. `csp` replaces the app CSP on the
 * response; null means "keep the app CSP" (a PDF cannot render inside a
 * sandboxed document — Chromium refuses — so it keeps the app headers + nosniff
 * + the magic-byte check done at upload, PD-17 of Phase 13).
 */
function responseHeadersFor(kind, ext) {
  const e = String(ext || '').replace(/^\./, '').toLowerCase();
  const contentType = CONTENT_TYPES[e] || 'application/octet-stream';
  if (kind === 'communications') return { contentType, csp: COMM_RESPONSE_CSP };
  if (e === 'pdf') return { contentType, csp: null };
  return { contentType, csp: SLIDE_SANDBOX_CSP };
}

module.exports = {
  FILE_KINDS,
  isFileName,
  extOf,
  fileLane,
  DEAL_REQUIRED_BODY,
  COMM_RESPONSE_CSP,
  writeDealFile,
  openDealFile,
  unlinkDealFile,
  removeOnFailure,
  kindBytes,
  removeDealFiles,
  demoLaneDir,
  responseHeadersFor,
};
