'use strict';
// [security] SAFE-04 / D-14-06 / T-14-50..T-14-55 (plan 14-05): the ONE static
// guard. express.static and the terminal `.html` middleware serve the legacy
// `/sent_emails` and `/uploads` trees sessionless, before the /api gate — in a
// real-deal deployment an e-mail rendered for a target (MNPI) would be a file any
// anonymous caller could fetch. Prefix tests written in POSIX terms have been
// walked around twice (12-REVIEW CR-01, 13-REVIEW CR-A01), so this guard judges
// FILE IDENTITY, not just spelling:
//
//   1. spelling  — every comparable form of the request path (raw, decoded,
//      `\` folded, Windows dot/space/`:stream` folded, posix-normalised, `//`
//      collapsed, lowercased: lib/requestPath.js windowsFoldedForms) against the
//      rule prefixes;
//   2. Windows   — the Phase 13 first-middleware predicate (windowsAmbiguousPath:
//      `\`, NUL, trailing dot/space, `:`/`~` outside /api) re-judged here on its
//      own, so either layer alone refuses `/SENT_E~1/x` and `/sent_emails::$DATA/x`;
//   3. identity  — for GET/HEAD outside /api, the file the public static root
//      would serve is resolved with fs.realpathSync.native (symlinks, 8.3 and
//      case-insensitive volumes resolve to their on-disk spelling) and refused
//      when it lies under a ruled prefix. A path that does not exist has no
//      identity and falls through to the normal handlers (-> index.html / 404).
//
// A refused request is a fixed 404 `text/plain` `Not found` (+ nosniff) that
// echoes nothing and never reaches express.static or the SPA fallback.
//
// Cost / blast radius: rules exist ONLY in real mode (rulesForMode). With no
// rule the middleware is a plain next() and makes ZERO fs calls — dev and demo
// keep the legacy mounts byte-for-byte (the showcase e-mail is a committed demo
// asset). In real mode the identity step is one realpath per non-/api GET/HEAD.
//
// ---- Phase 15 seam (named here, NOT built here) -------------------------------
// Rule table: the single `real-mode-legacy-file-mounts` rule below is the table
// Phase 15's module rules join — module page/asset rules and the `/` fallback are
// further entries in this same table, judged by the same forms/identity code.
// `moduleAllows(forms)` joins gatePolicy (the consolidated /api gate's policy
// module) BEFORE the isOpenMode short-circuit, so a module the deployment has not
// enabled is unreachable by page and asset spelling exactly as it is by API.
// `/api/files/<kind>/` maps communications -> comms, media/slides -> cms. None of
// that code exists in this file: it contains no Phase 15 code path.

const fs = require('fs');
const path = require('path');
const { windowsFoldedForms, windowsAmbiguousPath } = require('./requestPath');

const REAL_MODE_RULE = Object.freeze({
  id: 'real-mode-legacy-file-mounts',
  prefixes: Object.freeze(['/sent_emails', '/uploads']),
});

/** The rule table for a deployment mode: real-deal mode refuses the legacy file trees; dev/demo have no rule. */
function rulesForMode(isReal) {
  return isReal ? [REAL_MODE_RULE] : [];
}

const PASS = Object.freeze({ refuse: false });

function underPrefix(form, prefix) {
  return form === prefix || form.startsWith(prefix + '/');
}

function isApiForm(form) {
  return form === '/api' || form.startsWith('/api/');
}

/**
 * @param {{ publicDir: string, rules: Array<{id: string, prefixes: string[]}> }} opts
 * @returns {{ middleware: Function, judge: (rawPath: string, method?: string) => ({refuse: boolean, via?: string, rule?: string}) }}
 */
function createStaticGuard(opts) {
  const o = opts || {};
  const ruled = []; // { id, prefix } — prefixes lowercased, no trailing slash
  for (const rule of Array.isArray(o.rules) ? o.rules : []) {
    for (const p of (rule && rule.prefixes) || []) {
      const prefix = String(p).toLowerCase().replace(/\/+$/, '');
      if (prefix.startsWith('/') && prefix.length > 1) ruled.push({ id: rule.id, prefix });
    }
  }
  const publicDir = o.publicDir ? path.resolve(o.publicDir) : null;
  let realPublicDir = null;

  function realRoot() {
    if (realPublicDir === null) {
      try { realPublicDir = fs.realpathSync.native(publicDir); } catch (e) { return publicDir; }
    }
    return realPublicDir;
  }

  /** The rule whose tree the file `rawPath` would be served from lies in, or null. */
  function identityRule(rawPath) {
    if (!publicDir) return null;
    let decoded;
    try { decoded = decodeURIComponent(rawPath); } catch (e) { return null; } // static answers these itself
    if (decoded.indexOf('\0') !== -1) return null;
    // What `send` resolves: decode once, normalise (a leading `/..` cannot climb above the root).
    const rel = path.posix.normalize('/' + decoded.split('\\').join('/'));
    let real;
    try { real = fs.realpathSync.native(path.join(publicDir, rel)); } catch (e) { return null; } // absent -> no identity
    const within = path.relative(realRoot(), real);
    if (within !== '' && !within.startsWith('..') && !path.isAbsolute(within)) {
      const form = ('/' + within.split(path.sep).join('/')).toLowerCase();
      const hit = ruled.find((r) => underPrefix(form, r.prefix));
      return hit || null;
    }
    // Outside the static root's real path: a ruled directory that is itself a symlink to elsewhere.
    for (const r of ruled) {
      let tree;
      try { tree = fs.realpathSync.native(path.join(publicDir, r.prefix.split('/').join(path.sep))); } catch (e) { continue; }
      if (real === tree || real.startsWith(tree + path.sep)) return r;
    }
    return null;
  }

  function judge(rawPath, method) {
    if (ruled.length === 0) return PASS; // dev / demo: no rule, no fs call
    const raw = String(rawPath || '');
    const forms = windowsFoldedForms(raw);
    for (const r of ruled) {
      if (forms.some((f) => underPrefix(f, r.prefix))) return { refuse: true, via: 'spelling', rule: r.id };
    }
    const api = isApiForm(raw) || forms.some(isApiForm);
    if (!api && windowsAmbiguousPath(raw)) return { refuse: true, via: 'windows-spelling', rule: ruled[0].id };
    const m = String(method || 'GET').toUpperCase();
    if (api || (m !== 'GET' && m !== 'HEAD')) return PASS; // static never serves /api; only reads have an identity
    const hit = identityRule(raw);
    return hit ? { refuse: true, via: 'identity', rule: hit.id } : PASS;
  }

  function middleware(req, res, next) {
    if (ruled.length === 0) return next();
    if (!judge(req.path, req.method).refuse) return next();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(404).type('text/plain').send('Not found');
  }

  return { middleware, judge };
}

module.exports = { createStaticGuard, rulesForMode, REAL_MODE_RULE };
