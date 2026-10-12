---
phase: 14
slug: deal-files-limits-legacy-hazards
status: SECURED
verdict: SECURED (threats_open 0; five new non-blocking concerns SC-14-01..05, highest LOW)
threats_total: 65
threats_closed: 65
threats_mitigated: 62
threats_accepted: 3
threats_open: 0
concerns_open_nonblocking: 5   # SC-14-01 (low), SC-14-02 (low), SC-14-03..05 (info) - new, not in threats_total
asvs_level: 1
block_on: high
audited: 2026-10-12
audited_head: d0a8718
diff_base: d25bcfc
auditor: gsd-security-auditor (opus, adaptive profile)
suite: "1885 tests / 1880 pass / 0 fail / 5 skipped (orchestrator-run on d0a8718); auditor ran 12 targeted test files, all green, in a scratch export of HEAD"
---

# Phase 14 - Deal Files, Limits & Legacy Hazards: Security Gate

**Verdict: SECURED.** All 65 distinct `T-14-nn` threats from the plan `<threat_model>` blocks were verified against the
tree at `d0a8718`: 62 `mitigate` dispositions are located in code (file:line below) and proven by a named test or a
reproduction; 3 `accept` dispositions have their rationale present and still valid. Nothing is open at or above the HIGH
gate.

**Method.** Code was read via `git diff d25bcfc..HEAD`, `grep` and full reads; summaries and validation files served only
as a map. HEAD was exported to a scratch directory outside the repo (temporary git index, `node_modules` symlinked) and
12 targeted test files were run one at a time: deal-files-route 14/0/1, static-guard 16/0/1, body-limits 14/0,
legacy-hazards 8/0, deal-files-lifecycle 10/0, deal-file-read-audit 14/0, media-upload-safety 27/0/1, deal-files-slides
12/0, deal-files-comms 11/0/1, legacy-hazards-client 17/0, csp-strict-gate 9/0, deployment-role-matrix 6/0 (skips are
the Windows-only live rows).

**Revert proofs (each fix removed alone, its test went red, file restored and compared byte-for-byte):**
static guard removed -> static-guard fails 6/17; default parser back to 50 MB / parse-before-auth -> body-limits fails 7/14;
`demoMode` refusal removed -> legacy-hazards deal-bound row fails; comm record check removed -> route test 10 fails;
deal-delete file removal removed -> lifecycle fails 2; purge file removal removed -> lifecycle fails 5; busy read-audit
swallowed -> read-audit row 12 fails; real-mode unmount rows removed -> legacy-hazards row 5 fails; media quota check
removed -> media fails 2.

## Threat verification

| Threat ID | Category | Sev | Disp. | Status | Evidence |
|---|---|---|---|---|---|
| T-14-01 | Info disclosure: cross-deal read | high | mitigate | CLOSED | Deal comes only from the session (`db/resolver.js:103-118`, non-member/archived 403); `server.js:9592` refuses unbound sessions; comm+media need their record in the bound deal (`:9601-9611`); file opened only in that deal's dir (`dealFiles.js:203-231`). Route test "IL2 bound to B ... 404" (209); revert of the record check fails row 430. |
| T-14-02 | Tampering: traversal / encodings / Windows spellings | high | mitigate | CLOSED | Strict per-kind name regex before any fs call (`dealFiles.js:51-77`, `server.js:9588`); dirname match + lstat regular file + `O_NOFOLLOW` + fstat inode/device (`dealFiles.js:207-224`); paths built only by `dbFiles.js:226`. Route tests 386, 451, 502 (path.win32 matrix). Windows live row skipped on darwin. |
| T-14-03 | EoP: stored HTML runs with viewer's session | high | mitigate | CLOSED | Per-type sandbox CSP replaces the app CSP (`COMM_RESPONSE_CSP` `dealFiles.js:413`, slide sandbox `:431-437`); nosniff + CORP same-origin, Report-Only removed (`server.js:9636-9649`). Route test 334; browser overlay evidence. |
| T-14-04 | Repudiation: read without audit row | high | mitigate | CLOSED | `fileReadAuditor.record` before any header or byte (`server.js:9621-9633`); failed audit rethrown + descriptor closed; auditor never swallows (`fileReadAudit.js:122-181`). Read-audit test 306; revert fails it. |
| T-14-05 | DoS: re-fetch floods audit.db | med | mitigate | CLOSED | 15-minute fold per (actor, deal, kind, file); key map capped, overflow written as `untracked` (`fileReadAudit.js:45,133-172`). |
| T-14-06, T-14-33, T-14-94 | Info disclosure: original names in URLs/headers/logs/events | med | mitigate | CLOSED | Server-minted names (`server.js:3815,4092`); deal media records carry no filename (`:4097`); Content-Disposition uses minted name (`:9643`); removal events carry counts only (`dealFiles.js:354,359`). |
| T-14-07 | Info disclosure: browser/proxy caching | med | mitigate | CLOSED | `no-store`; streamed from the descriptor (no send/sendFile -> no ETag/Last-Modified/Range) (`server.js:9640,9654-9668`). Route tests 160, 461. |
| T-14-08, T-14-24, T-14-100 | Tampering: tests/runners writing committed data/public | high | mitigate | CLOSED | `assertTestIsolation` before every store write (`dealFiles.js:156`, `dbFiles.js:410-447`); runner hashes committed DBs + public tree + `git status` (`scripts/uat/phase14-files.js:134-173`). |
| T-14-09 | EoP: file readable by a role its owner collection refuses | med | mitigate | CLOSED | Three read-policy rows beside their owners (`readPolicy.js:69,101,109`), matching DEPLOYMENT.md; drift test (route 484) + deployment-role-matrix pass. |
| T-14-10, T-14-22, T-14-34 | Info disclosure: real mode writing deal files under public/ | high | mitigate | CLOSED | `fileLane` refuses the demo lane in real mode (`dealFiles.js:104-111`); `demoLaneDir` throws in real mode (`:385-388`); comm/media/slide writes return 409 `dealRequired` before any write (`server.js:9701,9801,4075,4136,3801`). |
| T-14-11, T-14-21, T-14-35 | DoS: partial write / orphan after failed record write | low | mitigate | CLOSED | temp -> fsync -> no-overwrite link with dot-prefixed temp names (`dealFiles.js:163-189`); `removeOnFailure` (`server.js:9772`); media unlink in catch (`:4119`). |
| T-14-20, T-14-32, T-14-46 | Tampering: delete steered by stored path | high/high/med | mitigate | CLOSED | Stored path reduced to a name passing `isFileName`, resolved inside the lane only (`server.js:9818-9840`, `:4148-4159`, `:3770-3778`); `MEDIA_STORED_NAME_RE` refuses trailing dots and device names (`slideUpload.js:508`). Windows live rows skipped. |
| T-14-23, T-14-45 | Spoofing: URL tokens if cookies dropped | high | mitigate | CLOSED | No query/capability token anywhere in the diff; session cookie SameSite=Strict (`server.js:1490`); browser stop-gate evidence shows the cookie on the `_blank` navigation and overlay iframe. |
| T-14-25, T-14-101 | Info disclosure: secrets/MNPI in committed evidence | med | mitigate | CLOSED | Grep of `evidence/` for host paths, cookie values, passwords, bootstrap values found nothing. |
| T-14-26, T-14-104 | Supply chain: Playwright/axe-core | low | accept | CLOSED (accepted) | Not in package.json; `/scripts/uat` export-ignored; host-local read-only installs. |
| T-14-30 | Tampering: SVG/HTML/polyglot media | high | mitigate | CLOSED | Same allowlist checker (extension, declared type, magic bytes) in every lane (`server.js:4081-4084`); sandbox CSP on served images (`dealFiles.js:436`). |
| T-14-31 (+SC-02) | DoS: media disk exhaustion | med | mitigate | CLOSED | `MA_MEDIA_QUOTA_MB` per lane incl. DEMO_OPEN demo lane (`slideUpload.js:420-432`, `server.js:4081-4083`). Revert fails media quota test. |
| T-14-40 | EoP: deal slide script with viewer's session | high | mitigate | CLOSED | `SLIDE_SANDBOX_CSP` on the route + sandboxed iframe; `evidence/14-04/p13-slide-sandbox-real.log` and `p14-all.log` overlay rows. |
| T-14-41, T-14-42, T-14-44 | Slide store isolation / per-deal quota / freeing quota | high/med/low | mitigate | CLOSED | Deal lane writes only `<id>.files/slides` with a per-deal quota (`server.js:3809-3818`); last record delete unlinks (`:3770-3778`). |
| T-14-43 | Repudiation: deal file without audit row | med | mitigate | CLOSED | `deal-file-created` after publish; unlink + rethrow on failure (`server.js:3824-3842`). |
| T-14-50..53 | Legacy trees reachable in real mode (spelling / identity bypass) | high | mitigate | CLOSED | One guard (`server.js:316`) before parsers/routes/static; spelling, Windows ambiguity and realpath identity (`staticGuard.js:89-125`, `requestPath.js:128-146`). Tests 183, 209, 250, 279/291 (U+017F fold), 392, 413; revert fails 6. |
| T-14-54 | Real mode reading/moving `public/uploads/slides` | med | mitigate | CLOSED | No legacy slide move, no mount in real mode (`server.js:548,553-588`). |
| T-14-55 | DoS: per-request realpath cost | low | accept | CLOSED (accepted) | Real mode, non-/api GET/HEAD only; zero fs calls in dev/demo (`staticGuard.js:114`). Profile: 1.0 ms of 30,766 ms. |
| T-14-60, T-14-62 | DoS/tampering: large body before auth; spelling variants | high/med | mitigate | CLOSED | 2 MiB default, `/api` only, skips the three upload routes (`server.js:405-414`); 16 MiB parser only inside the gate after session/bind/role (`:1367-1369`); one predicate for every canonical spelling (`:382-386`). Revert fails body-limits 7/14. |
| T-14-61 | DoS: log flood from oversize 500s | med | mitigate | CLOSED | Fixed 413 `body-too-large`, nothing logged (`server.js:388-442`). |
| T-14-63 | Spoofing: cross-site form posts | low | mitigate | CLOSED | `express.urlencoded` removed. |
| T-14-64 | DoS: 2 MiB default breaking a save | med | mitigate | CLOSED | Save-all recomputed from demo.db: 310,234 B (>= 4x headroom); org import covered. |
| T-14-70, T-14-71 | Whole-tree zip | high | mitigate | CLOSED | Handler deleted; pre-gate 404 tombstone in every mode (`server.js:1186-1197`); removed from control-plane paths (`resolver.js:49`); card removed. |
| T-14-72, T-14-75 | Reset/migrate in real mode | high/med | mitigate | CLOSED | `realOnly` rows 404 before the gate (`server.js:1184-1185`); demo-only inside a deal (`:1119-1120`). |
| T-14-73 | Custom-lane switches altering a real deal | high | mitigate | CLOSED | Demo-only rows; `demoMode` refused before any read (`server.js:3243-3245`); deal DB + `-wal` byte-identical after refusal. Revert fails it. |
| T-14-74 | Reset deleting files it did not create | med | mitigate | CLOSED | Only minted, unreferenced names from the pre-reset records, after `writeDb`, with dir/regular-file checks (`server.js:3410-3474`). |
| T-14-76, T-14-102 | Repudiation: tests/budgets weakened | med/high | mitigate | CLOSED | Amendment register in 14-VALIDATION; `no-get-mutates` made stricter; `clearance-write-paths` adds proof and keeps every assertion. |
| T-14-80..83 | Client controls: hidden markup, guarded handlers, server-computed capability, no inline code | med/low | mitigate | CLOSED | `customLane` computed server-side (`server.js:1691`); markup ships `display:none`; handler guards `admin.js:1945,2051,2135`, `pmo.js:179`; no markup sinks added. |
| T-14-90, T-14-92 | Files left after delete/purge; route vs CLI | high/med | mitigate | CLOSED | Deal delete before `deleteDeal` (`server.js:2681-2690`); purge inside `purgePartition`, the one function route and CLI share (`auditLifecycle.js:632`). Both reverts fail. |
| T-14-91 | Repudiation: files removed without a record | med | mitigate | CLOSED | `deal-files-removed` recorded before the first unlink; recorder failure leaves files in place (`dealFiles.js:354`). Partial: see SC-14-02. |
| T-14-93, T-14-95 | Windows locks; orphans after failed post-purge removal | med/low | mitigate | CLOSED | EBUSY/EPERM -> `deal-files-remove-failed` + busy 503 (`dealFiles.js:358-364`); distinct `finished-removal` rerun (`auditLifecycle.js:601-608`). EBUSY simulated, not live. |
| T-14-103 | Smoke entry leaving admin bound to a deal | low | mitigate | CLOSED | `scripts/smoke/pages.js:240-243` restores `{dealId:null}` in a finally. |
| T-14-105 | Other phases' evidence rewritten | low | mitigate | CLOSED | `git log d25bcfc..HEAD -- .planning/phases/09* 10*` empty. |

## Phase 13 follow-ups carried into Phase 14

| Item | Status |
|---|---|
| SC-02 media library quota | **CLOSED** (T-14-31); anonymous DEMO_OPEN writer remains but is bounded by `MA_MEDIA_QUOTA_MB` (default 100 MB) |
| AR-13-11 legacy active content under `public/uploads` | **CLOSED for real mode; still ACCEPTED for dev/demo** (demo holds no MNPI); operator audit text now in DEPLOYMENT.md:1018-1025 |
| D-13-04(c) unauthenticated slide reads | **CLOSED for real deals** (session, membership, read rule, audit, no-store, CORP); demo-lane mount stays anonymous by design |
| SC-08 `frame-ancestors` on the slide sandbox CSP | **Open as written (info)**, compensated by global `X-Frame-Options: SAMEORIGIN` -> SC-14-03 |

## New findings (not in the register; non-blocking)

| ID | Sev | Finding | Recommendation |
|----|-----|---------|----------------|
| **SC-14-01** | low (medium if any real deal ran on rc.1) | **Files stored at the legacy locations by an earlier real-mode build are never migrated or removed.** Before Phase 14 a deal-bound comm send wrote into `public/sent_emails` and media into `public/uploads` (code at `d25bcfc`); Phase 13 real-mode slides went to `<MA_DATA_DIR>/slides`. Phase 14 stops serving them, but `removeDealFiles` deletes only `<id>.files/` (`dealFiles.js:345-368`) and deal-lane delete only unlinks `/api/files/...` URLs (`server.js:9816-9826`). A DATA-04 purge or deal delete therefore leaves those MNPI files on disk. DEPLOYMENT.md:1025 tells operators to clean `public/uploads` only. | Real-host upgrade note covering `public/sent_emails` (keep the tracked showcase email) and the real-mode slide dir, or a one-time migration into `<id>.files/`. |
| SC-14-02 | low | A non-busy removal error leaves a "removed" row with no failure row: `deal-files-removed` is recorded before `rmSync` (`dealFiles.js:354`) but `deal-files-remove-failed` only for EBUSY/EPERM (`:358-365`); EACCES/EIO/ENOTEMPTY propagate as 500 while the trail says removed. A retry or purge rerun finishes the job. | Record `deal-files-remove-failed {trigger, code}` for every error code. |
| SC-14-03 | info | `SLIDE_SANDBOX_CSP` and `COMM_RESPONSE_CSP` have no `frame-ancestors`; framing is blocked only by the global `X-Frame-Options: SAMEORIGIN` (`server.js:235`) plus the SameSite=Strict cookie. No test pins XFO on `/api/files/*`. | Add `frame-ancestors 'self'` to both and an XFO/CSP assertion. |
| SC-14-04 | info | Under `DEMO_OPEN=1` the three upload routes are parsed at 16 MiB for anonymous callers before validation (`server.js:1292-1293`); showcase lane only, tighter than the old 50 MB, disk bounded by quotas. | State "DEMO_OPEN is laptop-only" in DEPLOYMENT. |
| SC-14-05 | info | Deal slide files are served without a record check: a slide uploaded but never attached to a record stays readable by every member of that deal and counts against quota until the deal is deleted. Never crosses a deal boundary; guessing is impractical (ms timestamp + 32 random bits). | Phase 17/20: sweep unreferenced slide files or require a record before reading. |

## What this audit could not verify
- Windows behaviour: every Windows spelling and EBUSY/EPERM row is simulated (`path.win32`, patched `rmSync`); the four Windows-only live rows are skipped on darwin (carry-in #1, owner phase 21/23).
- No browser was run by the auditor; browser claims rest on the committed logs (`p14-all.log` 213 PASS, `14-04/p13-slide-sandbox-real.log`, `14-02/p14-comm-link.log`).
- Full suite, soak and perf were not run by the auditor; those figures come from 14-VALIDATION.

**threats_open: 0**
