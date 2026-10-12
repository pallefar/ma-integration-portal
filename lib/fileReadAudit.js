'use strict';
// SAFE-04 / D-14-03 (Phase 14, plan 14-01): the windowed deal-file READ auditor.
//
// Every read of a deal file (communication, media, slide) is MNPI leaving the
// deal store, so it must be accountable: one `deal-file-read` row naming actor,
// deal and `<kind>/<file>`, written BEFORE the first byte leaves the server.
// But a browser re-fetches an embedded file on every render (an <iframe> or
// <img> reloads, a tab restores), and audit.db rows are permanent and
// append-only (AUD-02) — one row per fetch would let a page left open fill the
// trail. The bound is: at most ONE immediate row per (actor, deal, kind, file)
// per window (default 15 minutes).
//
// Sibling of lib/denialAudit.js (the Phase 11 denial auditor, which stays
// untouched) with the same shape: this module issues no SQL; `write` is injected
// (server.js passes a function that looks up db/auditHook.js recordSecurityEvent
// at CALL time, so a test that patches it is honoured).
//
// Semantics (PD-5), key = actor|dealId|kind|file:
//   - no live entry (never seen, or its window expired): if the expired entry had
//     folded reads, write the FOLDED row `{ kind, file, count: n, folded: true,
//     windowStartedAt }` first, then write the immediate row `{ kind, file,
//     count: 1 }` and open a fresh window;
//   - a live entry: `pending += 1`, no row.
// The opportunistic sweep (at record(), throttled) and the unref'd sweeper flush
// expired folded counts AND delete the entry, so the next read after a quiet
// window always opens with an immediate row.
//
// [security] CAP. The map is bounded (`maxKeys`, default 10,000). When it is full
// after a sweep, a NEW key's read is written immediately with `untracked: true`
// and never inserted: an overflow read is neither dropped nor does it grow
// memory.
//
// [security] NO SWALLOW. A `write` that throws (a busy audit.db — Phase 8) is
// NOT caught here: record() propagates, the caller answers the read with the
// central 503 and ZERO file bytes, and the in-memory state is left exactly as it
// was (a failed write advances nothing), so the retry writes the row.
//
// ACCEPTED LOSS: pending (folded, not yet written) counts live in process memory;
// a crash or kill loses at most one window's folded counts per key. The first
// read of every window is always already durable. Phase 20 adds the SIGTERM
// flush. The bound is per process (replicas: 1).

const ANONYMOUS = '(anonymous)';
const MAX_FIELD_CHARS = 256;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_KEYS = 10000;

function clip(s) {
  const v = typeof s === 'string' ? s : '';
  return v.length > MAX_FIELD_CHARS ? v.slice(0, MAX_FIELD_CHARS) : v;
}

/**
 * @param {object} opts
 * @param {number}   [opts.windowMs=900000]  the fold window per key
 * @param {number}   [opts.maxKeys=10000]    cap on distinct live keys
 * @param {Function} [opts.now=Date.now]     injectable clock (ms)
 * @param {Function} opts.write              (event) => void — synchronous, may throw
 */
function createFileReadAuditor({ windowMs = DEFAULT_WINDOW_MS, maxKeys = DEFAULT_MAX_KEYS, now = Date.now, write } = {}) {
  if (typeof write !== 'function') {
    throw new Error('createFileReadAuditor: `write` is required');
  }
  const entries = new Map();
  // The opportunistic sweep at the start of record() walks the whole map, so it
  // runs at most once per sweepEveryMs.
  const sweepEveryMs = Math.max(1, Math.min(1000, Math.floor(windowMs / 10)));
  let lastSweepAt = -Infinity;
  let timer = null;

  function rowFor(entry, after) {
    return {
      actor: { username: entry.actorName, role: entry.role, sessionId: entry.sessionId },
      action: 'deal-file-read',
      dealId: entry.dealId,
      subject: `${entry.kind}/${entry.file}`,
      after,
      request: entry.request,
    };
  }

  function emitImmediate(entry, untracked) {
    const after = { kind: entry.kind, file: entry.file, count: 1 };
    if (untracked) after.untracked = true;
    write(rowFor(entry, after));
  }

  function emitFolded(entry) {
    write(rowFor(entry, {
      kind: entry.kind,
      file: entry.file,
      count: entry.pending,
      folded: true,
      windowStartedAt: new Date(entry.windowStart).toISOString(),
    }));
  }

  /** Flush every expired window's folded count and evict the entry. Returns rows written. */
  function sweepAt(t) {
    let rows = 0;
    for (const [key, entry] of entries) {
      if (t - entry.windowStart < windowMs) continue;
      if (entry.pending > 0) {
        emitFolded(entry); // may throw: the entry (and its count) stays
        rows += 1;
      }
      entries.delete(key);
    }
    return rows;
  }

  function sweep() {
    lastSweepAt = now();
    return sweepAt(lastSweepAt);
  }

  /**
   * Record one read. Returns true when this call wrote the immediate row of a
   * window (including an untracked overflow read), false when the read was
   * folded into the open window's count. THROWS when the audit write fails.
   */
  function record({ actor, dealId, kind, file, request }) {
    const t = now();
    if (t - lastSweepAt >= sweepEveryMs) {
      lastSweepAt = t;
      sweepAt(t);
    }

    const actorName = actor && typeof actor.username === 'string' && actor.username ? actor.username : ANONYMOUS;
    const deal = typeof dealId === 'string' ? dealId : '';
    const req = {
      method: (request && request.method) || null,
      path: clip(request && request.path) || null,
      ip: (request && request.ip) || null,
    };
    const key = `${actorName}|${deal}|${kind}|${file}`;

    const live = entries.get(key);
    if (live && t - live.windowStart < windowMs) {
      live.pending += 1;
      live.request = req; // the folded row names the most recent request of its window
      return false;
    }

    if (live) {
      // Expired window. A folded count is written first; once it is durable it is
      // cleared, so a failure of the immediate row below can never write it twice.
      if (live.pending > 0) {
        emitFolded(live); // may throw: untouched
        live.pending = 0;
      }
      live.request = req;
      emitImmediate(live, false); // may throw: the entry stays expired with no count
      live.windowStart = t;
      return true;
    }

    const fresh = {
      actorName,
      role: (actor && actor.role) || null,
      sessionId: (actor && actor.sessionId) || null,
      dealId: deal || null,
      kind,
      file,
      request: req,
      windowStart: t,
      pending: 0,
    };
    if (entries.size >= maxKeys) {
      emitImmediate(fresh, true); // written, never tracked, never dropped
      return true;
    }
    emitImmediate(fresh, false); // may throw: nothing recorded in memory
    entries.set(key, fresh);
    return true;
  }

  /** Write every pending count now (test helper / graceful-shutdown hook). */
  function flushAll() {
    let rows = 0;
    for (const entry of entries.values()) {
      if (entry.pending > 0) {
        emitFolded(entry);
        entry.pending = 0;
        rows += 1;
      }
    }
    return rows;
  }

  /** Start the unref'd periodic sweep (idempotent) — never holds the process open. */
  function startSweeper() {
    if (timer) return;
    timer = setInterval(() => {
      try {
        sweep();
      } catch (e) {
        // A busy audit.db: folded counts are kept and retried next tick. Fixed
        // text — never the error object (it can carry a file path).
        console.error('[security] deal-file-read audit sweep deferred (audit write failed).');
      }
    }, Math.min(windowMs, 60 * 1000));
    if (typeof timer.unref === 'function') timer.unref();
  }

  function stopSweeper() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  return { record, sweep, flushAll, size: () => entries.size, startSweeper, stopSweeper };
}

module.exports = { createFileReadAuditor, DEFAULT_WINDOW_MS, DEFAULT_MAX_KEYS };
