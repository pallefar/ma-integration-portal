---
phase: 14-deal-files-limits-legacy-hazards
verified: 2026-10-12T13:15:00Z
status: human_needed
score: 12/12 must-haves verified
covered_files:
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-01-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-01-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-02-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-02-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-03-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-03-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-04-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-04-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-05-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-05-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-06-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-06-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-07-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-07-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-08-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-08-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-09-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-09-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-10-PLAN.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-10-SUMMARY.md"
  - ".planning/phases/14-deal-files-limits-legacy-hazards/14-QUICK-stale-runner-assertions-SUMMARY.md"
  - "db/auditLifecycle.js"
  - "db/dbFiles.js"
  - "db/dealFiles.js"
  - "db/resolver.js"
  - "lib/fileReadAudit.js"
  - "lib/readPolicy.js"
  - "lib/requestPath.js"
  - "lib/slideUpload.js"
  - "lib/staticGuard.js"
  - "public/admin.html"
  - "public/js/admin.js"
  - "public/js/transitions.js"
  - "scripts/audit-admin.js"
  - "server.js"
covered_digest: "v3:sha256:257dd28c2ec24e4baef0f8b51eaad30f411a6fdb554d45911806559f154eb060"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Portable IMO App Package card removal in the logged-in demo build (D-14-08 a)"
    expected: "The user explicitly accepts that the card (whose only action was the deleted whole-tree download-zip) is gone from the logged-in demo admin console too. Default in the PRD is PROCEED; it is reversible by restoring the markup removed in commit d74fc9b."
    why_human: "A product-visible change in a maintained demo deliverable; PRD marks it 'User confirmation needed'. Code shows the card and route are gone in every mode, so this is a decision, not a defect."
  - test: "Whole-run browser attestation of the Phase 10 runner and the Phase 13 runner (enforce and report-only) on the exact final tree d0a8718"
    expected: "Phase 13 runner 894+4 = all PASS in both CSP modes (G-3/G-4 assertions now fixed), Phase 10 runner all lanes PASS (G-5 fixed), violations=0, canaryHits=0, committed data/*.db hashes unchanged."
    why_human: "PENDING, not failed: the orchestrator's complete run on this tree is still executing. The last whole-run attestations (14-VALIDATION) were taken on 23288e0 and carried 4 + 2 stale-assertion failures that the follow-up quick tasks then closed with targeted proofs only (92/0, 138/0, 444/0, 230/0)."
  - test: "Re-run the Phase 14 runner (scripts/uat/phase14-files.js, all lanes) and the Phase 9 walks on d0a8718"
    expected: "213 PASS / 0 FAIL, Phase 9 walk 350/0 and --demo-open 18/0, as recorded on 23288e0."
    why_human: "Product delta since 23288e0 is two client files (public/js/admin.js loadEgressPanel gate, public/js/transitions.js __portalAuthEnabled flag) plus tests and runner scripts; low risk, and the unit suite on this tree is green, but the browser runs are not re-attested on exactly this tree."
  - test: "Evidence directory size (G-2): decide drop/down-scale 14-08/*.jpg or accept the cap as exceeded"
    expected: ".planning/phases/14-.../evidence/ is 3,668 KB (du -sk) against the plan's 2,500 KB cap."
    why_human: "Documentation-only housekeeping; no product effect. The measured LAYOUT lines live in evidence/14-08/p14-admin-console.log."
  - test: "Windows live smoke of the static guard, /api/files spellings, EBUSY/EPERM on a held handle, deal-delete order (14-CARRY-INS #1)"
    expected: "Spellings such as /sent_emails./x, ::$DATA, SENT_E~1 and backslash forms answer 404; <id>.files/ removal with a handle held open answers 503 then succeeds on retry."
    why_human: "Every Windows row is simulated (path.win32, patched fs.rmSync) on darwin; the win32-gated live rows were skipped (1 skip in static-guard.test.js, 1 in deal-files-route.test.js on this run)."
  - test: "Phase 13 open items W-2 (frame-ancestors 'self') and W-3 (logout marker key); load-sensitive perf margin"
    expected: "Owner decisions on the two Phase 13 items (not re-litigated by Phase 14); perf load-40 p99 was 96.2 ms against the 100 ms budget on a quiet host (88.6/87.7 on runs 2-3) and fails on a loaded host identically on the unmodified Phase 13 head; re-measure in the release gate."
    why_human: "Cross-phase / environmental; recorded as carry-ins, not Phase 14 defects."
---

# Phase 14: Deal Files, Limits & Legacy Hazards - Verification Report

**Phase Goal:** Deal files stay inside the deal boundary and the demo-era footguns cannot fire in a real deal.
**Requirements:** SAFE-04, SAFE-05, SAFE-08
**Verified:** 2026-10-12
**Tree:** main @ d0a8718 (all ten plans + `14-QUICK-stale-runner-assertions` + `13-QUICK-egress-panel-demo-open`)
**Status:** human_needed
**Re-verification:** No - initial verification (no prior VERIFICATION.md existed)

Method: SUMMARY.md and 14-VALIDATION.md were treated as claims. Every truth below was checked against the code at d0a8718
(reading `server.js`, `db/dealFiles.js`, `db/dbFiles.js`, `db/auditLifecycle.js`, `lib/staticGuard.js`,
`lib/fileReadAudit.js`, `lib/readPolicy.js`, client files) and, where behaviour matters (ordering, refusal, audit-before-bytes),
by running the single named test files (single `node --test test/<file>` runs only; no suite, soak, perf or browser).

## Goal Achievement

### Observable Truths

| # | Truth (ROADMAP SC / PRD) | Status | Evidence |
|---|--------------------------|--------|----------|
| 1 | SC1: a deal file is unreachable without a session, and a member of deal A cannot fetch deal B's file | VERIFIED | `server.js:9580-9677` `serveDealFile`: three `GET /api/files/<kind>/:file` routes behind the consolidated `/api` gate (no public path); the deal id comes only from `req.dealContext` (session-bound, never from the URL); name must pass the case-sensitive per-kind regex before any fs call (`db/dealFiles.js:55-77`); record must exist in the bound deal's DB; `openDealFile` = lstat regular file + O_NOFOLLOW + fstat + dev/ino compare. Role rule = owner collection (`lib/readPolicy.js:69,101,109`, DEPLOYMENT.md rows 225/241/249). `test/deal-files-route.test.js` 14 pass / 1 win32 skip (employee 403, no cookie 401, IL bound to B 404, traversal/case/trailing-dot spellings 404). |
| 2 | SC1: legacy `/sent_emails/*` and `/uploads/*` are not mounted in real-deal mode (demo keeps them) | VERIFIED | `lib/staticGuard.js` judges spelling AND `realpathSync.native` identity, mounted once at `server.js:304-316` before parsers/slides mount/`.html` terminal/`express.static`; rules exist only for real mode (`rulesForMode`); `/uploads/slides` mount and legacy slide move are `if (!IS_REAL_MODE)` (`server.js:548,553`); demo override mounts `!IS_REAL_MODE` (`:636,:657`). Demo untouched: `public/sent_emails/comm_1783454326531.html` still the only tracked file; `git status` clean for `data/` and `public/`. `test/static-guard.test.js` 16 pass / 1 win32 skip (24 spellings x GET/HEAD, symlink alias, dev/demo byte-identical). |
| 3 | SC1: each read is audited, written before the first byte | VERIFIED | `serveDealFile` step (5) calls `fileReadAuditor.record` before headers/stream; a throwing write closes the fd and propagates to the central 503 (zero body bytes). `lib/fileReadAudit.js`: <= 1 immediate row per (actor, deal, kind, file) per 15 min, folded row on window expiry, capped map with `untracked` rows, no swallow. Demo store / unknown id write no row (`ctx.kind !== 'deal'` and 404 paths precede the audit). `test/deal-file-read-audit.test.js` 14/14 pass incl. busy-audit 503 with zero bytes. |
| 4 | SC1: the DATA-04 purge (and deal delete) removes a deal's files, event first | VERIFIED | `db/auditLifecycle.js:591-635` `purgePartition` calls `removeDealFiles` after the partition file is gone (route and `scripts/audit-admin.js` share it); rerun path `finished-removal`; `server.js:2665-2698` DELETE calls `removeDealFiles` BEFORE `controlStore.deleteDeal`; `removeDealFiles` records `deal-files-removed` {count,bytes,trigger} before `fs.rmSync`, EBUSY/EPERM -> `deal-files-remove-failed` + busy 503. `test/deal-files-lifecycle.test.js` 10/10 pass (order, EBUSY retry, route = CLI, idempotent rerun). |
| 5 | SC2: default body limit derived from the measured largest non-upload body with 4x headroom; `urlencoded` removed; oversize is a fixed 413 | VERIFIED | `server.js:363-442`: `express.json({limit:'2mb'})`, no `urlencoded` anywhere, `bodyParserFailure` -> 413 `{code:'body-too-large'}`, no stack log. Measured Save-all 310,234 B recomputed from a demo.db copy on every run; 4x = 1,240,936 <= 2,097,152; org import 500 rows measured 273,546 B (4x = 1.09 MB, still under). `test/body-limits.test.js` 14/14 pass (run here). |
| 6 | SC2: only media, slide upload and RAG upload accept large bodies, parsed after auth | VERIFIED | `LARGE_BODY_ROUTES = ['/api/media','/api/slides/upload','/api/rag/upload']` (frozen, pinned on `app`); default parser's `type` skips them; the 16 MiB parser is invoked only from the gate after session / must-change / bind / demo-only / role checks (`server.js:1288-1292,1367-1368`, open mode: before validation). Client callers confirmed: only `admin-cms.js:1204` (slides) and `admin.js:1353` (rag) read files as data URLs. Real mode: `/api/rag/upload` is a pre-gate 404 (`UNMOUNTED_API_ROUTES`). Test "refused callers ... large parser never runs" passes. |
| 7 | SC2: the demo and IL walks still pass | VERIFIED (re-attestation on d0a8718 pending, see human items) | `evidence/phase9-walk.log` 350/0, `phase9-walk-demo-open.log` 18/0, Phase 13 `ilWalk@real` 53 checkpoints 0 violations, `demoWalk@dev` failedSteps=0, on 23288e0. Product delta since then is two client files only; targeted post-fix runs: 444/0 (`gap-closure-egress-demo-open`), 230/0 authzRoleMatrix, 92/0 + 138/0 (`quick-stale-runner-assertions`) - logs read, each ends `EXIT=0`. |
| 8 | SC3: "Reset custom M&A" cannot touch a real deal's files | VERIFIED | Real mode: `/api/settings/new-ma` and `/api/admin/migrate-db` are pre-gate 404 (`server.js:1184-1185`); dev deal-bound: `DEMO_ONLY_PREFIXES` rows (`:1119-1121`) -> 403 demo-only; `settings {demoMode}` refused for non-demo via `denyAt` (`:3243`); demo-store reset narrowed to unreferenced, minted-name files inside the demo-lane dir, deleted after the record write (`:3408-3464`; showcase e-mail is in `communications`, never a candidate). `test/legacy-hazards.test.js` 8/8 pass. |
| 9 | SC3: the whole-tree download route is gone | VERIFIED | No handler, no `execSync`/`zip` in `server.js`; only the tombstone row (`:1186`, 404 for every caller before the gate) and comments. Card/link absent from `public/` (grep: zero hits in `public/`, `lib/`, `validators/`). `CONTROL_PLANE_PATHS` entry removed (`db/resolver.js:46-50`). |
| 10 | PRD D-14-04: media allowlist/size/quota in EVERY mode; real-mode non-deal file writes/deletes refused 409 `dealRequired`; slide quota per deal | VERIFIED | `server.js:4068-4131` (checker with lane `dir`, verdict before any fs call, deal-lane name server-minted, record carries no original name), `:3795-3852` (per-deal quota, `deal-file-created` event, unlink on failure, busy rethrown), `:9701-9702, 9801-9802` (comm send/delete 409 `DEAL_REQUIRED_BODY`, no `conflict` key). |
| 11 | PRD D-14-04 ordering invariants (file then record; failed record write unlinks file; delete = record then file) | VERIFIED (behavioural) | Code: `removeOnFailure` wraps `writeDb` (`server.js:9771-9775`), media catch unlinks (`:4116-4123`), delete handlers write record first (`:9816, :4144`). Exercised by passing tests: `deal-files-comms`, `media-upload-safety`, `deal-files-slides` suites (green in orchestrator's 1885-test run on this tree) and `deal-files-lifecycle` run here. |
| 12 | Demo showcase byte-for-byte unchanged; committed DBs untouched | VERIFIED | `git status --porcelain` shows only orchestrator-owned `.planning/STATE.md` / `state.json`; `data/demo.db`, `data/control.db`, `public/` unmodified after my test runs; runner guards in every log record unchanged sha256. |

**Score:** 12/12 truths verified (0 present-but-behavior-unverified). Status is `human_needed` solely because of the items in the
frontmatter, none of which is a failure.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `db/dealFiles.js` | store, lanes, regexes, write/open/unlink/remove, headers | VERIFIED | 454 lines, substantive, imported by `server.js` and `db/auditLifecycle.js` |
| `db/dbFiles.js` `dealFilesDir()` | single path builder, id regex, kind allowlist | VERIFIED | `:226-238`, throws, never sanitises |
| `lib/fileReadAudit.js` | windowed read auditor | VERIFIED | 213 lines, wired at `server.js:9565` |
| `lib/staticGuard.js` | identity-based legacy mount guard + Phase 15 seam (named, not built) | VERIFIED | 138 lines, mounted `server.js:316` |
| `lib/readPolicy.js` rows + DEPLOYMENT.md rows | READ policy mirrors owners | VERIFIED | three rows each, drift test present (`deal-files-route.test.js:484`) |
| `db/auditLifecycle.js` purge integration | `removeDealFiles` inside `purgePartition` | VERIFIED | `:604, :632` |
| `scripts/uat/phase14-scenarios/*.js` (4) | browser scenarios | VERIFIED | present (directory path in 14-10 frontmatter is the only `verify.artifacts` complaint; tooling artefact) |
| `.planning/.../14-VALIDATION.md`, `14-CARRY-INS.md`, `evidence/` | sign-off and proof | VERIFIED (size cap exceeded, G-2) | claims cross-checked against logs and code |

### Key Link Verification

`verify.key-links` could not evaluate the plans' `from:` fields (they hold descriptions, not relative file paths; tool
returned "Source file not found" for each) - a plan-frontmatter authoring defect, not a wiring defect. All links were
verified manually in code:

| From | To | Status | Details |
|------|----|--------|---------|
| `GET /api/files/*` | `openDealFile`, `fileReadAuditor.record` | WIRED | `server.js:9614, 9623` |
| `POST /api/communications/send` | `writeDealFile` / `removeOnFailure` | WIRED | `:9726, 9772` |
| `DELETE /api/communications/:id` | `unlinkDealFile` | WIRED | `:9825` |
| `POST /api/media`, `DELETE /api/media/:id` | `checkMediaUpload({dir})`, `writeDealFile`, `resolveMediaFile`, `unlinkDealFile` | WIRED | `:4090, 4101, 4158, 4156` |
| `POST /api/slides/upload`, `DELETE /api/slides/:id` | `writeDealFile`, `unlinkDealFile`, `deal-file-created` | WIRED | `:3820, 3775, 3824` |
| `staticGuard.middleware` after lockdown | before parsers/static | WIRED | `:316` < `:328` < `:405` |
| default parser `type` / gate | `isLargeBodyRoute`, `app.largeBodyParser` | WIRED | `:413, 1292, 1367` |
| pre-gate table / gate | `UNMOUNTED_API_ROUTES`, `DEMO_ONLY_PREFIXES` | WIRED | `:1188-1195, 1324` |
| `/api/auth/me` `customLane` | `admin.js`, `pmo.js` `maCanReady('customLane')` | WIRED | `server.js:1691`; `admin.js:138,1945,2051,2135,3033-3053`; `pmo.js:166,179` |
| `purgePartition`, `DELETE /api/admin/deals/:id` | `removeDealFiles` | WIRED | `auditLifecycle.js:632`; `server.js:2681` |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|----------|------|--------|-----------|--------|
| comm file URL in ledger | `htmlEmailPath` | minted name + `writeDealFile` bytes + `fileBytes/fileSha256` | yes | FLOWING |
| media record URL | `url` | `/api/files/media/<minted>` after verified write | yes | FLOWING |
| read audit rows | `deal-file-read` | `recordSecurityEvent` -> control-plane audit | yes | FLOWING |
| console custom-lane cards | `access.customLane` | server-computed from mode + binding + role | yes | FLOWING |

### Behavioral Spot-Checks (single named files, run on d0a8718)

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| body limits / Save-all 4x / three large routes | `node --test test/body-limits.test.js` | 14 pass / 0 fail | PASS |
| read audit window, busy 503 zero bytes | `node --test test/deal-file-read-audit.test.js` | 14 / 0 | PASS |
| gated route, headers, 404 matrix, drift | `node --test test/deal-files-route.test.js` | 14 pass, 1 skip (win32) / 0 | PASS |
| purge / delete lifecycle, EBUSY, route = CLI | `node --test test/deal-files-lifecycle.test.js` | 10 / 0 | PASS |
| static guard spellings + identity | `node --test test/static-guard.test.js` | 16 pass, 1 skip (win32) / 0 | PASS |
| legacy hazards server side | `node --test test/legacy-hazards.test.js` | 8 / 0 | PASS |
| legacy hazards client | `node --test test/legacy-hazards-client.test.js` | 17 / 0 | PASS |
| G-4 demo-open egress panel fix | `node --test test/egress-client.test.js` | 25 / 0 | PASS |
| authz-hiding incl. `customLane` pin | `node --test test/client-authz-hiding.test.js` | 65 / 0 | PASS |

Orchestrator-reported full unit suite on this tree: 1885 tests / 1880 pass / 0 fail / 5 skipped (not re-run here by instruction).

### Probe Execution

Step 7c: SKIPPED - the phase declares no `scripts/*/tests/probe-*.sh` probes; its proof tooling is the Playwright scenario
runner, which was excluded from this verification by the host constraint.

### Requirements Coverage

| Requirement | Source Plans | Description | Status | Evidence |
|-------------|--------------|-------------|--------|----------|
| SAFE-04 | 14-01, 14-02, 14-03, 14-04, 14-05, 14-09, 14-10 | per-deal files outside the static tree, served only via authenticated, membership-checked, audited route; legacy mounts absent in real mode; removed by DATA-04 purge | SATISFIED | Truths 1-4, 10, 11 |
| SAFE-05 | 14-06, 14-10 | per-route limits from measured largest non-upload body with 4x headroom; allowlist exactly media / slide upload / RAG upload | SATISFIED | Truths 5, 6 |
| SAFE-08 | 14-07, 14-08, 14-10 | reset cannot touch real deals' files; download-zip removed | SATISFIED | Truths 8, 9 |

All three requirement IDs appear in plan frontmatter and in REQUIREMENTS.md; no orphaned requirement maps to Phase 14.
Bookkeeping note: REQUIREMENTS.md still shows SAFE-04/05/08 as `[ ]` / "Pending" and ROADMAP lists Phase 14 as `[ ]` with
"Plans: TBD" - to be updated by the orchestrator when the phase is closed; not a code gap.

### Gap-closure follow-ups (post 14-VALIDATION)

| Gap | Claim | Verified |
|-----|-------|----------|
| G-3 stale `/uploads` URL-shape assertions | amended `review-remediation.js` real lane | Diff present (`git diff 04287084..HEAD`: 36 lines), log `p13-targeted-real-dev.log` 92 PASS / 0 FAIL, EXIT=0; non-real branches unchanged |
| G-4 `demoWalk@demo-open` egress panel (real regression from 13's G-3 fix) | fixed in product | `admin.js:3179` `authOff \|\| isAdmin`, `transitions.js:1383-1385` flag set only from a boolean; `egress-client.test.js` 25/0; log 444 PASS / 0 FAIL, EXIT=0; non-admin still sends no request |
| G-5 `customLane` in Phase 10 predicate | amended `authz-phase11.js` | Named constant + separate boolean pin; log 138 PASS / 0 FAIL, EXIT=0; strictness kept (negative controls log EXIT=0) |
| G-2 evidence 3,668 KB vs 2,500 KB | open, non-product | Confirmed by `du -sk`; listed as human item |

### Locked decisions D-14-01..08

All eight honoured in the tree (store layout/lane-by-resolved-store; one gated handler with exact headers, no Range/ETag/sendFile;
resolver-bound lookup + mirrored READ rows + windowed pre-byte audit; media per kind in every mode + per-deal slide quota;
`removeDealFiles` in `purgePartition` and before `deleteDeal`; single identity guard with the Phase 15 seam only named;
2 MiB default / three 16 MiB post-auth routes / no urlencoded / fixed 413; download-zip + card deleted, real unmount,
custom-lane switches demo-only, narrowed reset, client controls gated by `customLane`). No deviation found.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| (product code added since ef1c2b7) | - | TBD / FIXME / XXX / TODO / HACK / PLACEHOLDER | none | zero added markers |
| `server.js`, `test/csp-report.test.js` | CSP-report block comments | stale "app-wide 50 MB parsers" prose | Info | wording only (14-CARRY-INS #13); real limit is 2 MiB / 16 MiB |
| `.claude/CLAUDE.md` | - | stale "zip utility required for download-zip", "PDF limited to 50mb" | Info | managed document, owner user (14-CARRY-INS #12) |

No stub, empty-handler or hollow-prop patterns found in the new modules.

### Human Verification Required

See the `human_verification` frontmatter list (six items): (1) Portable-card removal acceptance, (2) pending whole-run Phase 10 + 13
attestation on d0a8718, (3) Phase 14 runner / Phase 9 walks re-attestation on d0a8718, (4) evidence-size cap decision (G-2),
(5) Windows live smoke, (6) Phase 13 W-2 / W-3 and perf-margin re-measure. None is a Phase 14 product defect; items 2-3 are
expected to resolve automatically when the orchestrator's in-flight runs finish.

### Gaps Summary

No gaps. Every ROADMAP success criterion and every PRD acceptance behaviour resolves to VERIFIED against the code at d0a8718,
with ordering/refusal invariants exercised by passing named tests. The phase is held at `human_needed` only for decisions and
attestations that cannot be completed statically: the user-visible Portable-card removal, the whole-run browser attestation that
is still executing, an evidence-size housekeeping call, and Windows live-host confirmation. Coincidental-reliance advisory: none
recorded (the accepted per-process fold-count loss on SIGTERM is a declared, owned carry-in to Phase 20, not an incidental
dependency).

---

_Verified: 2026-10-12_
_Verifier: Claude (gsd-verifier)_
