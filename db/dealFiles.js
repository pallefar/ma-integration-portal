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
  responseHeadersFor,
};
