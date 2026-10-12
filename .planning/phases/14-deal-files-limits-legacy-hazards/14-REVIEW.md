---
phase: 14-deal-files-limits-legacy-hazards
reviewed: 2026-10-12T14:00:00Z
depth: standard
files_reviewed: 18
files_reviewed_list:
  - DEPLOYMENT.md
  - db/auditLifecycle.js
  - db/dbFiles.js
  - db/dealFiles.js
  - db/resolver.js
  - lib/fileReadAudit.js
  - lib/readPolicy.js
  - lib/requestPath.js
  - lib/slideUpload.js
  - lib/staticGuard.js
  - public/admin.html
  - public/js/admin.js
  - public/js/pmo.js
  - public/js/transitions.js
  - public/pmo.html
  - scripts/audit-admin.js
  - server.js
  - validators/settings.js
findings:
  critical: 0
  warning: 4
  info: 5
  total: 9
status: issues_found
---

# Phase 14: Code Review Report

**Reviewed:** 2026-10-12
**Depth:** standard (changed hunks of server.js via `git diff d25bcfc..HEAD`, small new files read whole, tests judged for revert-sensitivity)
**Files Reviewed:** 18
**Status:** issues_found

## Summary

No Critical or High finding. The deal-file boundary holds under adversarial reading: name regex is case-sensitive,
anchored and runs before any fs call; the store path comes only from `dbFiles.dealFilesDir()`; reads are
lstat -> `O_NOFOLLOW` open -> fstat/ino compare; the route answers one fixed 404 for wrong deal, missing record,
missing file and bad spelling; the audit row is written before the first byte and a busy audit.db yields 503 with zero
bytes. The static guard is identity-based and fail-closed (invalid `MA_MODE` throws at require time, the guard is
mounted before every parser and static handler). Large-body parsing happens only after the gate's session, deal bind,
demo-only and role checks. Record-first deletes, `removeOnFailure`, and the rerun (`finished-removal`) path are correct
and scoped per partition.

The defects found are an audit-accuracy gap in the removal-failure path (Medium), three Low functional/UX regressions
the server-side refusals introduced in unchanged client code, and a handful of Info items.

### Checked and found sound (no finding)

- (a) Containment: `isFileName` regexes (`db/dealFiles.js:55-68`) reject every Windows alias by construction;
  `req.params.file` decoded-once strings (`%2F`, `%5C`, `..`, NUL, trailing dot/space, `::$DATA`, `~1`, case variants)
  all fail the regex; `openDealFile`/`unlinkDealFile` re-check regex + dirname + `isPlainDir` + lstat; `removeDealFiles`
  never follows symlinks (`rmSync` + Dirent-based `treeTotals`).
- (b) Authorization: bound deal comes from the session row, never the URL; a non-member bound session is 403 on every
  route (file-independent, so no oracle); an unbound real-mode session resolves `demo` -> 404; employee on
  communications is 403 `role-read` regardless of file; comm/media require the record in the bound deal DB; slides have
  no record gate by design (names carry ms + 32 random bits). `HEAD` is judged as read and audited.
- (c) Ordering: comm/media/slide DELETE are record-first; comm send/media upload/slide upload unlink their published
  file on any later failure and re-throw busy errors to the central 503; `writeDb` + audit append are one transaction
  (db/store.js:805-865) so "record committed, audit failed" cannot dangle. Quota check -> write is synchronous in one
  process, so no race. `MA_MEDIA_QUOTA_MB` parsing is strict.
- (d) Static guard: spelling forms + Windows-ambiguous predicate + `realpathSync.native` identity; `/api/..%2fuploads`,
  `//sent_emails`, `/Sent_Emails`, `/uploads./`, `/uploads%20/`, `::$DATA`, symlink aliases and U+017F case-fold are all
  refused; the `.html` terminal middleware never appends an extension so an extension-less alias cannot dodge identity.
- (e) Body limits: the default `type` function skips exactly the pinned large routes; `parseLargeBody` is reached only
  at the two gate sites; 413/400/415 mapping is shared; no form post exists in `public/`; csp-report keeps its own 4 KB
  parser and local mapper.
- (f) SAFE-08: tombstone covers every mode and spelling before the gate; `DEMO_ONLY_PREFIXES` rows plus the inline
  `demoMode` refusal cover every `settings.demoMode` writer (`/api/settings`, `/api/projects` POST/:id/activate/DELETE);
  new-ma candidate set = pre-reset `customCommunications` minted names minus `communications` and project bundles,
  unlinked only after `writeDb`, dirname-checked and lstat-regular. `customLane` is `!IS_REAL_MODE && !sess.dealId &&
  write-role`.
- (g) Purge/delete: `findEvents` is scoped to the partition id so the rerun-finish branch cannot fire for another deal;
  `legacy` and malformed ids are no-ops; audit events live in the audit.db control chain, so recording after the
  partition file is gone cannot resurrect a partition.
- Phase 13 gap closures (`loadEgressPanel` gate, `__portalAuthEnabled`): no regression; a failed probe never reads as
  "auth off".
- ALS context across the post-auth async parse: probed with a loopback script (Node 22.23.3, body-parser 1.20.5,
  bodies 1 KB .. 5 MB parsed inside `als.run`); the store survived every case, so `readDb()` in the upload handlers
  stays bound to the deal connection. (Disclosure: this was a sub-second, in-process loopback probe in the scratchpad,
  slightly outside the "start no servers" guidance; nothing else was run.)

## Warnings

### WR-01: Removal failures other than EBUSY/EPERM leave a "removed" audit row and a bare 500 (Medium)

**File:** `db/dealFiles.js:354-366` (caller paths: `db/auditLifecycle.js:631-633`, `server.js:2681-2686`)
**Issue:** `removeDealFiles()` records `deal-files-removed {count, bytes}` *before* the first unlink (by design), then
`fs.rmSync(..., { force: true })`. Only `EBUSY`/`EPERM` are mapped to a `deal-files-remove-failed` row + the
`SQLITE_BUSY_FSLOCK` 503. Any other failure code is re-thrown raw:
- Windows: Node's rimraf retries `ENOTEMPTY` then throws it when a child is delete-pending (an AV scanner or indexer
  holding a handle opened with FILE_SHARE_DELETE is the classic case); POSIX: `EACCES` on a store dir.
- Result: the trail carries a `deal-files-removed` row asserting N files / B bytes were removed while part of the tree
  is still on disk; no `deal-files-remove-failed` row exists; the caller gets the generic 500 (not the documented
  retryable 503 - DEPLOYMENT.md "a blocked removal is answered `503`, never half-done silently"); the CLI prints
  `audit-admin failed: <e.message>` and that message embeds the absolute store path. The retry then writes a second
  `deal-files-removed` row (`rerun-finish` or `deal-delete`), so the trail shows two removals of overlapping content.
  For a compliance trail whose point is "files left the host", an unqualified "removed" row for a partial removal is
  the wrong failure mode. (Windows variant not reproducible on this macOS host; the unmapped-code path is certain from
  the source.)
**Fix:**
```js
} catch (e) {
  const code = e && typeof e.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(e.code) ? e.code : 'UNKNOWN';
  recordEvent({ action: 'deal-files-remove-failed', after: { trigger, code } });
  const BUSY_CLASS = new Set(['EBUSY', 'EPERM', 'ENOTEMPTY', 'EACCES']);
  const err = new Error(`db/dealFiles.js: removeDealFiles() could not remove the deal file store (${code})`); // no path
  if (BUSY_CLASS.has(code)) err.code = 'SQLITE_BUSY_FSLOCK';
  err.cause = e;
  throw err;
}
```
Also add the failure variant to `test/deal-files-store.test.js:249` (today it only exercises EBUSY/EPERM).

### WR-02: Admin "Projects" panel is not gated by `customLane`; "Switch to" reports success on a refused request (Low)

**File:** `public/js/admin-cms.js:1257-1263` (not in the changed set, regression caused by `server.js:1121`)
**Issue:** 14-07 made `POST|DELETE /api/projects…` demo-only (403 inside any deal, and every real-deal session is
deal-bound). The console hides the pill and the two cards behind `customLane`, but the Projects list still renders its
"Switch to", "Delete" and "New M&A Project" controls for a deal-bound admin. "Switch to" does
`fetch(...).then(r => r.json()).then(() => toast('Switched to "..."'))` with no `res.error` / status check, so a 403
produces a false "Switched to X" toast and a reload that shows nothing changed. Delete and Create do surface the error
text. The gate is the control and holds; this is a misleading control in the exact surface SAFE-08 is about.
**Fix:** in `loadProjects()` render the activate/delete/new controls only when `window.maCan('customLane')` is not
false (same advisory pattern as admin.js:3033), and in the activate handler:
```js
fetch(...).then(r => r.json()).then(res => {
  if (res && res.error) { toast(res.error, true); return; }
  toast('Switched to "' + p.name + '".');
  ...
```

### WR-03: Replacing a slide record's `url` through `POST /api/slides` orphans the old deal file (Low)

**File:** `server.js:3736-3750` (upsert) vs `server.js:3754-3790` (only the DELETE path reclaims)
**Issue:** the deal-lane reclaim exists only on `DELETE /api/slides/:id`. The upsert branch
`db.slides[i] = { ...db.slides[i], ...s }` happily changes `url` from `/api/files/slides/slidefile_A.html` to another
URL; file A is then referenced by no record, still counts against `MA_SLIDE_QUOTA_MB`, is still readable by every role
that knows the name (slides have no record gate, `server.js:9608-9627`), and is only removed when the whole deal is
deleted/purged. The same is true of an upload whose slide record is never created. Bounded and admin-only, but it
contradicts DEPLOYMENT.md's "a slide uploaded into a deal store is reclaimed when its last record is deleted" for the
edit path and lets the 100 MB deal quota be consumed without any record.
**Fix:** in the upsert branch, capture the previous `url` and after `writeDb(db)` run the same
`isFileName`/other-record-reference check used by DELETE (factor it into one helper `reclaimDealSlide(lane, url, db.slides)`).

### WR-04: Deal-lane media records have no display name, so the admin media list renders blank rows (Low)

**File:** `server.js:4098-4101` (record shape), `public/js/admin.js:2510` (consumer)
**Issue:** D-14-02 intentionally drops the original file name; the deal-lane record is
`{ id, kind, url, fileBytes, fileSha256, timestamp }`. `loadMediaAdmin()` renders
`summaryRow(m.fileName, m.kind, 'Uploaded', 'on')` and `escapeHtml(undefined)` returns `''`, so every real-deal media row
has an empty title and a bare MIME type: an admin cannot tell two uploads apart (the list has no delete affordance
either). Functional regression versus the demo lane, not a security issue.
**Fix:** render a fallback in `loadMediaAdmin()` (`m.fileName || m.url.split('/').pop() || 'Media'` plus
`fileBytes` and `timestamp` in the sub line), or have the server store the *sanitized* label the admin typed in a
separate non-path field if names are acceptable in the record (not in logs/audit).

## Info

### IN-01: Quota is enforced with `libraryBytes()` but measured/tested with the unused `kindBytes()`

**File:** `db/dealFiles.js:286-302`, `lib/slideUpload.js:297-312`, `test/deal-files-slides.test.js:382-404`
**Issue:** `kindBytes` (minted names only) has no production caller; the quota paths call `slideUpload.libraryBytes`
(every non-dot, non-`.tmp` regular file, `statSync` so symlinks are followed). The two disagree for stray files, and the
lifecycle test proves "quota is back" with the function that does not enforce the quota (the adjacent
`fs.existsSync` / GET-404 assertions do protect the behaviour, so no test would pass wrongly).
**Fix:** delete `kindBytes` or make `checkUpload/checkMediaUpload` count through it (one definition), and point the
test at the enforced path.

### IN-02: Stale references to the removed `download-zip`

**File:** `server.js:1331`, `.gitignore:74`, `.claude/CLAUDE.md` ("zip utility required for admin `/api/admin/download-zip`")
**Issue:** comments and the project instructions still describe a route that is now a tombstone; the CLAUDE.md line is
also the only place still asserting `zip` is a runtime requirement (DEPLOYMENT.md now says it is not).
**Fix:** reword the comments; drop the CLAUDE.md bullet.

### IN-03: Publish path does not fsync the directory; crashed publishes leave unswept, un-quota'd temps

**File:** `db/dealFiles.js:166-189`
**Issue:** the header promises "temp -> fsync -> link"; the file is fsynced but its directory entry is not, so after a
power loss the SQLite record (WAL-fsynced) can survive while the link does not (dangling record, 404). Separately, a
crash between `openSync(temp,'wx')` and unlink leaves `.<name>.<hex>.tmp` (up to 10 MiB) that `kindBytes`/`libraryBytes`
ignore and nothing sweeps (the legacy slide dir has `sweepStaleTmp`; the deal store has none until deal delete).
**Fix:** `fsyncSync` an `openSync(dir, 'r')` descriptor after `linkSync` on POSIX; add a boot/upload-time sweep of
`.*.tmp` older than 1 h in the kind directory.

### IN-04: Unmapped body-parser errors still log a stack and answer 500

**File:** `server.js:388-409` (`bodyParserFailure`)
**Issue:** `request.aborted`, `request.size.invalid` and `stream.encoding.set` fall through to the generic handler
(`server.js:10182`): `Unhandled route error: BadRequestError: request aborted` + stack for every client that drops a
16 MiB upload mid-body. No data leak and DEPLOYMENT.md only promises no stack for the oversize case, but this is the
common real-world failure on large uploads and it trains operators to ignore that log line.
**Fix:** map `request.aborted` to a silent drop (`res.destroy()` if headers not sent) and `request.size.invalid` to 400.

### IN-05: Design notes worth a line in the Phase 20/18 hand-off

**File:** `server.js:2681-2687`, `server.js:9692-9760`, `test/static-guard.test.js:209-228`
**Issue:** (a) deal delete destroys `<id>.files/` before the registry row/DB: if `controlStore.deleteDeal` keeps
failing after the files are gone, the deal stays registered with dangling records (recoverable only by retry);
(b) communications have no per-deal quota or rate limit (body capped at 20,000 chars, staff roles only), so staff can
grow `comms/` without bound until Phase 20; (c) `static-guard.test.js` creates `public/__p14_alias -> sent_emails` in
the real tree and removes it in `finally`; a killed run leaves a servable alias of the tracked e-mail in the shipped
`public/`.
**Fix:** (a) accept and document, or invert to registry-first with a tombstone; (b) track in Phase 20; (c) create the
alias under a temp public root via `createStaticGuard({ publicDir })` as the unit tests already do, keep the HTTP row
behind an env opt-in.

## Test judgement (revert sensitivity)

Read: `static-guard`, `body-limits`, `deal-files-lifecycle`, `deal-files-slides`, `deal-files-route`,
`legacy-hazards` titles and the load-bearing rows. No test found that would still pass with its fix reverted. Rows with
explicit teeth/controls: static-guard "control: the alias is a working path without the guard" (dev serves it),
body-limits `spyOnLargeParser` count 0 + "answered after <= 64 KB", lifecycle "second OS process holds the write lock ->
file STILL there", "files but no partition and no recorded purge is only REFUSED". Weaker but acceptable:
`deal-file-read-audit` "clock seam ignored in real mode" is a structural grep, and the in-process "Windows-ish
spellings are 404" rows are double-gated (handler regex + `openDealFile` regex), so removing one gate alone is not
detected - defence in depth, not a gap.

---

_Reviewed: 2026-10-12_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
