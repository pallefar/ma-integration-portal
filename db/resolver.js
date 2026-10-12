// ISO-01 / ISO-03 / D-01 / D-03: the deal-resolver — the single choke point
// deciding which physical SQLite file THIS request is bound to (demo.db, a
// specific deals/<id>.db, or control.db for the deal-management surface)
// BEFORE any route handler runs. Every readDb()/writeDb() call downstream of
// this middleware resolves the SAME connection this module obtained — see
// db/store.js's requestDbStorage/runWithDb.
//
// Pitfall 3 (03-RESEARCH.md): membership is refused at BIND TIME, never as a
// post-hoc read-time filter. A non-member session simply never obtains a
// connection handle to that deal's file — a bug in any one of the ~60 write
// endpoints therefore cannot become a cross-deal write, because that
// connection was never created for this request in the first place.

const dbFiles = require('./dbFiles');
const controlStore = require('./controlStore');
const { getOrOpenConnection, runWithDb } = require('./store');
const { pathForms } = require('../lib/requestPath');

// The deal-management control-plane surface (list/select/create/archive/
// delete a deal, edit its membership — Plan 04) is deliberately resolved to
// control.db regardless of the session's CURRENT deal binding. Without this
// escape hatch, a session bound to a deal that was archived or deleted
// underneath it would be refused on EVERY route — including the one route
// that would let it rebind — locking the user out of the whole app. This
// covers BOTH `/api/deals*` (create/list/select/members) AND
// `/api/admin/deals*` (archive/delete) — the second family matters because
// ADMIN is always a member of every deal (isDealMember()), so an admin's OWN
// session can be bound to some unrelated, since-archived deal at the moment
// they try to archive/delete a DIFFERENT one; without this, that stale
// binding would 404 the admin out of the very endpoint meant to fix it.
//
// D-10 (Phase 3 Plan 05): `/api/admin/audit` joins this set for the exact
// same reason — the admin audit viewer must stay reachable regardless of
// the admin's OWN current deal binding (the viewer's handler never reads
// req.dealContext at all; it talks to audit.db directly via
// db/auditHook.js's queryAudit()), so a missing/archived stale binding must
// never lock the admin out of the one place they can inspect the trail.
//
// WR-03: `/api/admin/users/:username/revoke-sessions` (operates on
// runtime.db's sessions table only) joins this set for the SAME reason — it
// never calls readDb()/writeDb() against the resolved deal database at all,
// so gating it behind a bind-time deal check is pure incidental coupling.
// Without this, a calling admin whose OWN session happens to be bound to a
// deal that has since been archived/deleted would get a confusing (and, per
// WR-02, anti-enumeration-forbidden) refusal from an action unrelated to
// any deal. (`/api/admin/download-zip`, the filesystem-only route that used to
// be listed here, was removed in Phase 14 / D-14-08 and is now a pre-gate
// 404 tombstone in server.js's UNMOUNTED_API_ROUTES.)
const CONTROL_PLANE_PATHS = new Set(['/api/deals', '/api/admin/audit']);
function isControlPlanePath(fullPath) {
  return CONTROL_PLANE_PATHS.has(fullPath)
    || fullPath.startsWith('/api/deals/')
    || fullPath === '/api/admin/deals'
    || fullPath.startsWith('/api/admin/deals/')
    || fullPath.startsWith('/api/admin/users/')
    // [security] D-10-03/D-10-07 (T-10-13): the account surfaces are
    // control-plane — never deal-bound (a session pointing at an archived deal
    // must still be able to change its password / end its sessions) and, because
    // a control-plane path resolves to kind 'control' (req.isDemo false), never
    // open under DEMO_OPEN=1. The EXACT `/api/admin/users` (list/create) is not
    // covered by the trailing-slash prefix above.
    || fullPath === '/api/admin/users'
    || fullPath === '/api/auth/sessions'
    || fullPath.startsWith('/api/auth/sessions/')
    || fullPath === '/api/auth/change-password';
}

/** Thrown by resolveDatabase() when a session's deal binding cannot be
 * honored — carries the HTTP status the gate should respond with. Resolving
 * to demo.db instead of throwing here would let an operator believe they are
 * looking at a real deal while actually reading demo rows (Pitfall 3). */
class DealAccessError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'DealAccessError';
    this.status = status;
  }
}

/**
 * Resolve which database THIS request is bound to. Never falls back to demo
 * on a failed deal bind — throws DealAccessError instead, so a missing,
 * archived, or non-member deal binding is always refused, never silently
 * downgraded.
 *
 * Returns `{ kind: 'control'|'demo'|'deal', dealId, dbPath, schemaPath }`.
 */
function resolveDatabase(req) {
  const fullPath = (req.baseUrl || '') + (req.path || '');
  // [security] CR-01 (Phase 10 review): a control-plane path is never open
  // under DEMO_OPEN=1 — so a spelling variant (`/api/admin/audit/`,
  // `/api/Admin/users`) must NOT be classified as a demo path. The gate hands
  // over every canonical spelling (lib/requestPath.js); ANY control-plane form
  // makes the request control-plane (most restrictive).
  const forms = Array.isArray(req.gatePathForms) && req.gatePathForms.length
    ? req.gatePathForms
    : pathForms(fullPath).forms.concat(fullPath);

  if (forms.some(isControlPlanePath)) {
    return { kind: 'control', dealId: null, dbPath: dbFiles.CONTROL_DB_PATH, schemaPath: dbFiles.CONTROL_SCHEMA_PATH };
  }

  const dealId = (req.portalUser && req.portalUser.dealId) || null;
  if (!dealId) {
    return { kind: 'demo', dealId: null, dbPath: dbFiles.DEMO_DB_PATH, schemaPath: dbFiles.DEAL_SCHEMA_PATH };
  }

  // WR-02: a uniform 403 for BOTH "deal missing/archived" and "not a
  // member" — matching POST /api/deals/select's own documented
  // anti-enumeration rule (server.js). A distinct 404-for-missing vs
  // 403-for-non-member here would let a caller enumerate which deal ids
  // exist purely from the status code, exactly what T-03-17 forbids for a
  // pre-announcement target's very existence. This runs on EVERY request a
  // deal-bound session makes (not just at select time), so it must not
  // reintroduce the distinction /api/deals/select deliberately closed.
  const deal = controlStore.getDeal(dealId);
  if (!deal || deal.status === 'archived' || !controlStore.isDealMember(dealId, req.portalUser)) {
    throw new DealAccessError(403, 'You are not a member of that deal.');
  }
  return { kind: 'deal', dealId, dbPath: dbFiles.dealDbPath(dealId), schemaPath: dbFiles.DEAL_SCHEMA_PATH };
}

/**
 * Express middleware: resolves this request's database, sets
 * `req.dealContext`/`req.isDemo`, obtains (or reuses, from the shared
 * connection cache) the connection, and binds it via db/store.js's
 * runWithDb() so the binding covers the WHOLE downstream chain — every
 * readDb()/writeDb() call the route handler (and anything it awaits) makes.
 * A DealAccessError becomes its carried HTTP status with the existing
 * `{ error: '...' }` body shape, matching every other short-circuit in the
 * consolidated /api gate.
 *
 * AUD-01/D-11 (Phase 3 Plan 05): the bound context ALSO carries `actor` and
 * `request` — this is how the request-bound identity reaches db/store.js's
 * writeDb() audit hook with NO new parameter threaded through the ~90
 * existing readDb()/writeDb() call sites (03-RESEARCH.md's own named
 * anti-pattern rules that out). `actor` is captured HERE from
 * `req.portalUser`, a session identity or the attributed break-glass
 * identity the Phase-2 gate already resolved — NEVER synthesized, and
 * captured before the caller's isOpenMode(req) check (server.js's gate) may
 * null `req.portalUser` for an open-mode demo request; that nulling only
 * ever applies to a resolved 'demo' kind, which is never audited (D-08), so
 * it cannot affect an audited write's actor.
 */
function dealResolverMiddleware(req, res, next, onDenied) {
  let resolved;
  try {
    resolved = resolveDatabase(req);
  } catch (e) {
    if (e instanceof DealAccessError) {
      // D-11-05: the resolver keeps NO audit dependency (same isolation rule as
      // db/accessPolicy.js) — the optional caller-supplied hook is told about
      // the refusal immediately before it is sent. A throw from the hook (a
      // busy audit.db) propagates to the central error middleware.
      if (typeof onDenied === 'function') onDenied(e.status, 'deal-access');
      return res.status(e.status).json({ error: e.message });
    }
    throw e;
  }

  req.dealContext = resolved;
  req.isDemo = resolved.kind === 'demo';

  const conn = getOrOpenConnection(resolved.dbPath, resolved.schemaPath);
  const actor = req.portalUser
    ? { username: req.portalUser.username, role: req.portalUser.role, sessionId: req.portalUser.sessionId || null }
    : null;
  const request = { method: req.method, path: (req.baseUrl || '') + (req.path || ''), ip: req.ip };
  runWithDb({ conn, kind: resolved.kind, dealId: resolved.dealId, dbPath: resolved.dbPath, actor, request }, () => next());
}

module.exports = {
  resolveDatabase, dealResolverMiddleware, DealAccessError,
  CONTROL_PLANE_PATHS, isControlPlanePath,
};
