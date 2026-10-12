---
phase: 13
slug: content-safety
status: signed-off-with-open-items   # 2026-10-12: G-1, G-2, G-3 CLOSED after 13-14 (see "Gap closure"); G-4 (evidence size cap) and W-2 (frame-ancestors) remain for the user
nyquist_compliant: true
tree: "d25bcfc (v3.0.0-rc.1 + 1 docs commit) - the final Phase 13 tree"
host: "macOS arm64, 18 CPUs, Node v22.23.3, Playwright 1.63.0 + Chromium 1243, axe-core 4.13.0 (read-only installs of another project; a different machine from the earlier 13-12 / 13-13 logs)"
suite: { tests: 1728, pass: 1727, fail: 0, skipped: 1, runs: 21, note: "the one skip is the win32-only slide-upload-safety (k); Phase 12 final was 1,459 tests, so Phase 13 added 269" }
gate: { verdict: "GATE PASS runs=20 (second attempt; attempt 1 failed at run 6 on the load-sensitive soak-correlator 2-process smoke and is kept as gate-attempt1-fail.log)", runs: 20, per_run: "1,727 pass / 0 fail / 1 skipped, 31.4-34.0 s", isolation: "data/audit.db*, data/runtime.db*, data/demo.db*, data/control.db* byte-identical before/after", command: "node scripts/test-gate.js --runs 20 --no-soak (wrapped)" }
soak: { verdict: PASS, acknowledged: 10389, lost: 0, audit_rows: 10389, bounded_503: 0, committed_but_unaudited: 0, conflict_lane: "990 acknowledged / 2075 x 409 / 0 x 503", chain: "verifies, rows=11381", config: "npm run soak as committed: 3 processes / 120 s" }
perf: { verdict: "PERF PASS", write: "PASS raid 13.7 ms / task 5.2 ms median, 1.0 audit row per create, 0 per reorder (Phase 12: 13.4 / 5.0)", list_reads: "PASS p95 103.2 / 104.1 / 101.8 ms (Phase 12: 115.2 / 108.4 / 103.5)", load_40: "PASS p99 88.0 / 85.9 / 91.0 ms, fresh deal per run (Phase 12: 93.9 / 89.7 / 90.8; budget 100)", pack: "PASS worst p99 6.6 ms, second request 429 (Phase 12: 9.6)", migration_002: "21.0 ms on the perf volume deal, 75.7 ms with 200 dirty values" }
runner: { enforce: "877 PASS / 8 FAIL (EXIT=1)", report_only: "877 PASS / 8 FAIL (EXIT=1) - the same 8 checks", gaps: "G-1 (legacy-cleanup flag in localStorage after logout, 4 checks) and G-2 (demo-open violation-list read 403 under CR3-02, 4 scenarios)", violations_where_readable: 0, canary_hits: 0 }
phase9_walk: { normal: "350 PASS / 0 FAIL", demo_open: "18 PASS / 0 FAIL" }
phase10_walk: { result: "689 PASS / 6 FAIL (Phase 12 final: 695 / 0)", gap: "G-3: non-admin /admin.html raises GET /api/admin/egress 403 (authzRoleMatrix@real 5, demoShowcaseUnchanged@dev 1)" }
smoke: { visits: 12, with_errors: 0, axe_critical_plus_serious: 37, note: "informational (D-12-08)" }
needs_user_confirmation: ["D-13-03 frame-ancestors 'self' vs the PRD's literal 'none' (PD-8 / W-2)"]
gaps: ["G-1 localStorage keeps ma.legacyCleanup.v1 after logout (acceptance 5 / SAFE-07)", "G-2 demo-open lane cannot read the violation list under CR3-02 (acceptance 2 / 4 evidence)", "G-3 Phase 10 runner 6 FAIL: admin.js egress panel fetch 403 for non-admins (acceptance 6)", "G-4 evidence directory 1,668 KB du / 1,537 KiB apparent vs the 1,500 KB cap"]
signed: 2026-10-12
plan: 13-14
---

# Phase 13 - Validation (Content Safety)

Signed against the written contract: `.planning/reviews/v3.0/PHASE-13-PRD.md` (acceptance 1-6, with the 2026-10-11
D-13-03 addendum), ROADMAP Phase 13 success criteria SC1-SC5, requirements SAFE-01 / SAFE-02 / SAFE-03 / SAFE-06 /
SAFE-07, the locked decisions D-13-01..07 and the planner decisions PD-1..PD-46 recorded in the plans (with the
plan-checker's W-1 / W-2 amendments). Every PASS names a test file (and test name) or an evidence file with the verdict
line to look for. Anything not proven is stated in "Gaps found by the final-tree runs" and "Open items" - **no budget, threshold, scenario, script, test or
product file was changed by this plan** (plan 13-14 is evidence + documentation only; threat T-13-132).

The evidence was **re-run on the final tree `d25bcfc`** (= v3.0.0-rc.1 + one docs commit) on a different host than the
earlier 13-12 / 13-13 / first 13-14 attempt. The older per-scenario logs (`tracer-*`, `ro-*`, `enf-*`) are retained as
history of the report-only rollout and the enforce flip (13-12 / 13-13, pre-merge trees); every verdict below that is
judged on the FINAL tree cites a log this plan produced: `perf.log`, `gate.log`, `soak.log`, `smoke.log`,
`p13-enforce.log`, `p13-report-only.log`, `phase9-walk*.log`, `phase10-walk.log`.

Evidence directory: `.planning/phases/13-content-safety/evidence/` (`README.md` maps every file to its acceptance item
and gives the regeneration commands).

## Evidence results on the final tree (this plan, 2026-10-12)

**Headline.** Everything deterministic and server-side, and every browser scenario that exercises a shipped control, is
green on the final tree: the 20x suite gate (1,727 / 1,727 per run, data files byte-identical), soak, smoke, perf (every
Phase 12 budget held, nothing tuned), both Phase 9 walks, and 877 browser checks in each CSP mode with zero violations,
zero canary hits and zero third-party requests in real mode. **Three browser-level gaps and one size gap were measured and
are recorded, not fixed** (plan threat T-13-132: scripts, thresholds and product files are frozen in this plan). They are
listed first because they decide whether acceptance 2, 5 and 6 can be signed without qualification; the verdict columns
below carry them.

| Evidence | Result | File (line) |
|----------|--------|-------------|
| Phase 12 budgets, `npm run perf -- --assert` | **PERF PASS**; write 13.7 / 5.2 ms, list-reads p95 103.2 / 104.1 / 101.8, load-40 p99 88.0 / 85.9 / 91.0, pack 6.6 ms + 429 | `perf.log` (99), `perf-summary.md` |
| migration deal/002 on the perf volume deal | 21.0 ms clean, 75.7 ms with 200 dirty values | `migration-002-timing.log` |
| Full suite 20x, no soak | **GATE PASS runs=20** (second attempt), 1,727 pass / 0 fail / 1 skipped per run, isolation PASS | `gate.log` (215, 213) |
| Gate attempt 1 | failed at run 6: `soak harness: a real 2-process smoke run passes every D-15 check (exit 0)` (a known load-sensitive test; 26 of 27 full-suite runs across both attempts and the final record were green); kept, not reused as proof | `gate-attempt1-fail.log` |
| One more full suite (Task 3 record) | 1,728 tests, 1,727 pass, 0 fail, 1 skipped, 39.7 s | `suite-final.log` (43) |
| `npm run soak` | **PASS**; 10,389 acknowledged, 0 missing, audit 1:1, 0 refused, chain verifies at 11,381 rows | `soak.log` (39) |
| `npm run smoke` | exit 0; 12 visits, 0 with errors, axe critical + serious 37 (informational) | `smoke.log` (61-63) |
| phase13-xss, CSP_MODE=enforce (default), all scenarios x all lanes | 877 PASS / **8 FAIL** | `p13-enforce.log` (921) |
| phase13-xss, `--csp-mode report-only` | 877 PASS / **8 FAIL** (the same 8) | `p13-report-only.log` (921) |
| Phase 9 walk | **350 PASS / 0 FAIL** | `phase9-walk.log` (353) |
| Phase 9 walk `--demo-open` | **18 PASS / 0 FAIL** | `phase9-walk-demo-open.log` (21) |
| Phase 10 runner, all six lanes | 689 PASS / **6 FAIL** (Phase 12 final 695 / 0) | `phase10-walk.log` (710) |
| committed `data/demo.db` / `data/control.db` | sha256 unchanged by every run (runner guards + gate snapshot); `git status --porcelain -- data` empty | `p13-enforce.log` (918-919), `phase10-walk.log` (707-708), `gate.log` (213) |

Per scenario (both CSP modes identical): storedXss x real / dev `violations=0 canaryHits=0` (323, 692); ilWalk x real
`violations=0 endpoint=0 inpage=0`, 51 checkpoints (67); demoWalk x dev `violations=0 endpoint=0 inpage=0`, 48 checkpoints
(417); egress x real `requests=278 thirdPartyAttempts=0 violations=0` (103), x dev `requests=289 thirdPartyAttempts=1`
(the showcase's one YouTube thumbnail, intercepted locally) (438); clientCorpus x dev `vectors=316 clean=316 canaryHits=0`
(357); slideSandbox x real / dev / dev-defaultdir 34 / 34 / 33 checks `failed=0` (241, 610, 917); caching x real / dev
`statuses=200,401,403,404,409 pageLoads=10 violations=0` (26, 347); urlFields x real / dev `violations=0` (141, 510).
Line numbers are those of `p13-enforce.log`; `p13-report-only.log` has the same layout.

### Gaps found by the final-tree runs (measured verbatim; nothing was edited to make them pass)

| # | What failed | Measured | Cause (read from the tree, not changed) | Effect on the contract | Fix lives in |
|---|-------------|----------|------------------------------------------|------------------------|--------------|
| G-1 | `caching` and `sessionEnd` x real, dev: "localStorage holds only the language key" (4 checks) | after logout / "End this session" the landing `/login.html` has `localStorage` = `["employeeLanguage","ma.legacyCleanup.v1"]` (`p13-enforce.log` 18, 151, 339, 520). The same scenarios PASS: `caches.keys()` empty, `sessionStorage` empty, language value kept, no service-worker registration, `Clear-Site-Data: "cache", "storage"`, session revoked | CR3-03 (`2977845`, merged in `4fa687e`) makes `login.html` load `/js/client-storage.js` (`change-password.html` already did since 13-04), whose load-time `runLegacyCleanupOnce()` re-writes its once-per-browser flag `ma.legacyCleanup.v1 = "1"` on the page logout lands on. Unit tests call `clearOnLogout()` and never load the login page, so `node --test` stays green. 13-13's `enf-caching.log` (43 PASS) predates CR3-03 | the literal wording of acceptance 5 / SAFE-07 / D-13-06(b) ("storage cleared except language keys") is not met by one constant, non-sensitive flag; no user data survives | client: skip the legacy clean-up on the credential pages, or the scenario / PRD wording allow-lists the flag |
| G-2 | `demoWalk`, `egress`, `transformersImport`, `storedXss` x demo-open: `scenario threw: csp-violations answered 403` (4 scenarios) | every in-page check of those scenarios PASSED before the throw (e.g. `egress@demo-open` showcase walk, `transformersImport@demo-open` import + `WebAssembly.compile` + 2 eval-class reports recorded, `storedXss@demo-open` stored payloads inert); only the final read of the server-side list failed (`p13-enforce.log` 745, 766, 776, 855) | the runner signs in as the published demo admin AND sends `X-Admin-Token`; CR3-02 (`2977845`, merged in `4fa687e`) makes a valid session win over the break-glass header, and in open mode that session has no `portalUser`, so the inline admin-only route answers 403 (13-12 finding 2 meeting CR3-02). A proof-tool incompatibility, not a product leak | the demo-open lane's endpoint-side zero-violation proof is missing on this tree; the in-page proof is complete and the dev lane (same pages, same data) reads the endpoint clean | runner: send the token without the session cookie in demo-open |
| G-3 | Phase 10 runner `authzRoleMatrix@real` (5) and `demoShowcaseUnchanged@dev` (1): "no 401/403 raised by the page load" | a non-admin (hrbp, employee, pmo; the demo `karen` account) opening `/admin.html` raises `GET /api/admin/egress 403` (`phase10-walk.log` 147, 153, 171, 192, 219, 519) | `public/js/admin.js` `loadEgressPanel()` (13-08) fetches the admin-only egress snapshot unconditionally on init; no Phase 10 runner result on a tree containing 13-08 is on record (13-12 / 13-13 ran the new Phase 13 runner only; the first 13-14 attempt never produced `phase10-walk.log`) | the Phase 11 contract "a page load raises no refused responses" is broken for non-admin visits to `/admin.html` (one refused request, no data returned, panel not built); acceptance 6 "Phase 9/10/11 contracts unchanged" is therefore PARTIAL in the browser (the node suites for those phases are green) | client: fetch only after `/api/auth/me` says admin |
| G-4 | evidence size cap | `du -sk` 1,668 KB, 1,573,612 B apparent (30 JPEG 993,902 B + logs and markdown 579,710 B) vs the 1,500 KB cap; 1,280 KB (du) was already there before this plan and nothing may be deleted | 13-12 / 13-13 history logs + this plan's two ~118 KB runner logs | none (documentation) | orchestrator may drop the `ro-*` / `enf-*` history at merge |

## Needs user confirmation

1. **`frame-ancestors 'self'` instead of the PRD's literal `'none'` (D-13-03, PD-8, plan-checker W-2).** The shipped and
   retained header value is `'self'`; `'none'` would break the portal's own same-origin framing of the overview deck,
   deck slides and the playbook PDF (acceptance 6). The 2026-10-11 PRD addendum already records it as the locked value,
   but because it differs from the literal locked text it stays on this list until the user closes the phase.
2. **How to dispose of gaps G-1 .. G-3** (see the table above): each is a small client / runner change owned outside this
   plan; the choice between "change the code" and "change the written wording / assertion" for G-1 is the user's.

## PRD acceptance

| # | Acceptance | Verdict | Proof |
|---|------------|---------|-------|
| 1 | The four R1-03 payloads and the >= 200-vector corpus come out inert, idempotent, legitimate content preserved byte-for-byte | PASS | `test/sanitize-html.test.js` ("sanitize-html unit: the four R1-03 payloads are inert and idempotent", "sanitize-html tracer: the four R1-03 payloads come back inert from the real POST/GET /api/pages route (body string, body language map, layout richtext)", "xss corpus: >= 200 vectors, ten categories with >= 15 each, the four R1-03 payloads verbatim", the ten "xss corpus [category]: every vector is inert after sanitizeHtml and sanitizeHtml is idempotent" rows, "cms golden: every htmlField value in the committed demo round-trips byte-identical"); `test/xss-sanitization.test.js` (a)-(e); `test/xss-chain.test.js` (b1)-(b3); client side `test/safe-html-policy.test.js` ("safe-html (parity): MASafeHtml.POLICY equals lib/htmlPolicy.js table for table"); real browser `evidence/p13-enforce.log` clientCorpus x dev (all 313 vectors + 3 fold-in shapes through `MASafeHtml`, 100 `[data-i18n-html]` values structurally equal) |
| 2 | Real browser: a payload stored by a low-privilege author does not execute in the admin session on any enumerated path; ZERO CSP violations across the demo walk and the IL walk, report-only then enforcing | **PASS in the real and dev lanes; GAP G-2 in demo-open** (in-page proof complete, the lane's final server-side list read answered 403) | `evidence/p13-enforce.log` and `evidence/p13-report-only.log`: storedXss x real / dev (`violations=0 canaryHits=0`, lines 323, 692; pmo `POST /api/pages` = 403 in the real lane, line 243), demoWalk x dev and ilWalk x real (`violations=0 endpoint=0 inpage=0`, lines 417, 67); demo-open: every in-page check PASS (lines 696-744 demoWalk, 746-765 egress, 767-775 transformersImport, 777-854 storedXss), then `scenario threw: csp-violations answered 403` (lines 745, 766, 776, 855); history `evidence/ro-stored-xss.log`, `ro-walk-*.log` (report-only rollout, 13-12) and `enf-stored-xss*.log`, `enf-walk-*.log` (enforce flip, 13-13); static gates `test/client-render-paths.test.js` (region scan + negative controls), `test/csp-strict-gate.test.js` (whole tree) |
| 3 | Uploaded HTML slide: `fetch('/api/auth/me')`, `document.cookie`, `parent.document`, outbound beacon all fail; `.svg` / `.exe` / over-quota refused with a fixed 4xx body, nothing written | PASS | `test/slide-upload-safety.test.js` ((a) exact sandbox CSP + nosniff, (e) every disallowed type 415 fixed body nothing written, (f) > 10 MB 413, (g) over-quota 413 directory unchanged, (h) PNG/JPEG/WebP/PDF stored byte-for-byte); `test/slide-sandbox-client.test.js` (a)-(g); `test/media-upload-safety.test.js` (the `POST /api/media` sibling, same allowlist); browser `evidence/p13-enforce.log` slideSandbox x real / dev / dev-defaultdir (framed AND top-level probes `blocked:*`, origin `"null"`, `slideSandbox default-dir PASS`) |
| 4 | Real-mode defaults: CSP lists no third-party origin; a full IL walk makes zero non-self requests; toggling an egress switch changes behaviour on the next request; demo unchanged; no CDN font reference | PASS | `test/egress-real-mode.test.js` ("real mode, nothing stored: the page CSP carries no https: origin at all; admin can opt a channel in", "real mode: POST /api/rag/upload is 404 for every caller ..."); `test/egress-settings.test.js` ("lib/csp: builder output per egress key; youtube is never in script-src; no font CDN", "dev: default CSP lists today's third-party origins; admin toggle changes the NEXT response; auth + validation", "dev: a toggle through process A is visible in process B's next response (PRAGMA data_version cache)", "fonts are vendored: no font-CDN reference under public/ ...", "dev, gemini off: insight / rag upload answer the 200 marker ... zero outbound Gemini calls"); `test/egress-client.test.js`; browser `evidence/p13-enforce.log` egress x real (all requests same-origin, `thirdPartyAttempts=0`, panel toggle -> next CSP, behaviour flips and back) and x dev (showcase unchanged: `requests=289 thirdPartyAttempts=1`, line 438); the demo-open lane's egress checks PASS in-page (lines 746-765) but the scenario then hits GAP G-2 |
| 5 | `/api/*` responses (401/403/404/409/500 incl.) `no-store`; after logout `caches.keys()` empty and storage cleared except language keys; AI model cache survives ten loads | **PARTIAL - GAP G-1**: `no-store`, `caches.keys()` empty, `sessionStorage` empty, language kept, model cache survives ten loads, `Clear-Site-Data` PASS; `localStorage` additionally holds `ma.legacyCleanup.v1` on the landing login page | `test/caching-safe07.test.js` ("SAFE-07 (a): every /api status — 200/400/401/403/404/409/413(500)/500/503 — carries Cache-Control: no-store", "SAFE-07 (b): POST /api/auth/logout answers Clear-Site-Data \"cache\", \"storage\" ...", "client-storage: clearOnLogout leaves only employeeLanguage, empties sessionStorage and Cache Storage, unregisters every worker", "static: transitions.js makes no Cache Storage delete/enumerate call and no per-load worker unregister", "static: public/sw.js is a self-unregistering stub ...", "static: public/manifest.json is gone ..."); browser `evidence/p13-enforce.log` caching x real / dev (no-store read from the browser's `Response` at 200/401/403/404/409, `transformers-cache` entry present after each of ten loads (line 14), UI logout -> `caches.keys()` `[]` (line 16), `sessionStorage` 0, language kept, `Clear-Site-Data: "cache", "storage"` (line 21); the failing check is `after logout: localStorage holds only the language key :: ["employeeLanguage","ma.legacyCleanup.v1"]` (lines 18, 151, 339, 520 = GAP G-1)) |
| 6 | Suite green and unchanged for Phase 9/10/11 contracts; `npm run soak` unchanged; demo showcase unchanged | **PARTIAL - GAP G-3**: node suites, gate x20, soak, Phase 9 walks, smoke and the demo showcase PASS; the Phase 10 browser runner records 6 FAIL (a non-admin `/admin.html` load raises `GET /api/admin/egress 403`) | `evidence/gate.log` (`GATE PASS runs=20`, line 215; no Phase 8-12 test file was edited by this plan), `evidence/soak.log` (39), `evidence/phase9-walk.log` (353), `evidence/phase9-walk-demo-open.log` (21), `evidence/phase10-walk.log` (689 PASS / 6 FAIL, line 710: the 6 are lines 147, 153, 171, 192, 219 `authzRoleMatrix@real` and 519 `demoShowcaseUnchanged@dev`; `cleanRoom404` 38/0, `denialAuditBounded` 16/0, `demoShowcaseUnchanged@demo-open` 59/0); the Phase 12 budgets: `evidence/perf.log` / `perf-summary.md` |

## ROADMAP success criteria

| SC | Verdict | Proof |
|----|---------|-------|
| SC1 sanitizer-bypass payloads and a fuzz corpus are inert on the enumerated render paths; a payload stored by `pmo` does not execute in an admin's real browser | PASS | acceptance 1 and 2 (note: Phase 11 made content authoring admin-only, so the real-lane author is a second admin and the `pmo` write is asserted 403 - PD-7) |
| SC2 `script-src 'self' 'wasm-unsafe-eval'` only, inline blocks externalised, report-only rollout then enforcing with zero violations on the demo and IL walks | PASS (demo walk x dev and IL walk x real: `violations=0 endpoint=0 inpage=0` in both modes; the demo-open lane's endpoint read is GAP G-2) | acceptance 2; `test/csp-policy.test.js` ("default mode (CSP_MODE unset): the strict policy is ENFORCED, no Report-Only header, no legacy token (D-13-03 final state)", "strict policy, directive by directive"); `test/csp-inline-free-pages.test.js`, `test/csp-inline-free-decks.test.js`, `test/csp-strict-gate.test.js`; report-only rollout `evidence/p13-report-only.log`, enforced `evidence/p13-enforce.log` |
| SC3 uploaded HTML slide runs sandboxed without portal-origin access; non-allowlisted types and over-quota uploads refused | PASS | acceptance 3 |
| SC4 real mode: no request leaves the host for Gemini, Hugging Face, YouTube or Google Fonts until an admin enables it; dead AI-training upload path gone outside demo | PASS | acceptance 4; `test/egress-real-mode.test.js` ("real mode: POST /api/rag/upload is 404 for every caller (unauthenticated, hrbp, admin), spelling variants included") |
| SC5 API responses `no-store`; logout clears client caches/storage; pages no longer wipe legitimate caches | **PARTIAL - GAP G-1** (`no-store`, Cache Storage, sessionStorage, no per-load wipe PASS; one non-sensitive localStorage flag is re-written on the login page) | acceptance 5 |

## Requirements

| ID | Verdict | Proof |
|----|---------|-------|
| SAFE-01 | PASS | `test/sanitize-html.test.js`; `test/xss-sanitization.test.js`; `test/xss-chain.test.js`; `test/resanitize-migration.test.js`; `test/safe-html-policy.test.js`; `test/client-render-paths.test.js`; `test/url-field-safety.test.js` (review fix CR-B01); browser `evidence/p13-enforce.log` storedXss + clientCorpus |
| SAFE-02 | PASS (policy enforced by default; `CSP_MODE=report-only` is the documented one-variable rollback; endpoint-side proof of the demo-open lane is GAP G-2) | `test/csp-policy.test.js`; `test/csp-report.test.js`; `test/csp-inline-free-pages.test.js`; `test/csp-inline-free-decks.test.js`; `test/csp-strict-gate.test.js`; `evidence/p13-report-only.log` then `evidence/p13-enforce.log`; Open items 6, 7 and 8 |
| SAFE-03 | PASS | `test/slide-upload-safety.test.js`; `test/slide-sandbox-client.test.js`; `test/media-upload-safety.test.js`; `evidence/p13-enforce.log` slideSandbox |
| SAFE-06 | PASS | `test/egress-settings.test.js`; `test/egress-real-mode.test.js`; `test/egress-client.test.js`; `test/rag-upload.test.js` (unedited); `evidence/p13-enforce.log` egress |
| SAFE-07 | **PARTIAL - GAP G-1** (all behaviours PASS except that `localStorage` keeps `ma.legacyCleanup.v1` after logout) | `test/caching-safe07.test.js`; `test/admin-token-bridge.test.js` (CR3-03 new-session clearing); `evidence/p13-enforce.log` caching |

## Locked decisions

| Decision | Verdict | Proof |
|----------|---------|-------|
| D-13-01 vendored `sanitize-html` behind the unchanged `sanitizeHtml` export, idempotent, legacy content re-sanitized once by an ordered migration, unchanged values not rewritten | PASS | `test/sanitize-html.test.js` (supply chain x2, "source: lib/sanitizeHtml.js carries no regex sanitizer body and loads the parser exactly once", "policy: the table never allows the PRD never-list"); `test/resanitize-migration.test.js` ("a v1 file: malicious page bodies are cleaned and benign rows are byte-identical; second open writes nothing", "a fresh file is stamped 2 and up() never runs", "the committed data/demo.db is regenerated: version 2 ..."); `evidence/migration-002-timing.log` |
| D-13-02 `MASafeHtml` builds the output with `createElement` (never serialise-then-`innerHTML`) on every enumerated render path, with a static-scan gate | PASS | `test/safe-html-policy.test.js` ("(no-sink): source has no inner/outer HTML assignment, adjacent-HTML insert or document write", "(page-layout): CMS HTML renders through MASafeHtml ..."); `test/client-render-paths.test.js` (one "render path: <file> <anchor> has no HTML-string sink" row per ENUMERATED_PATHS entry, "scanner negative control ..." x3); `test/xss-chain.test.js` (b4); the ~241 sinks that are not enumerated are inventoried below |
| D-13-03 `script-src 'self' 'wasm-unsafe-eval'` only, inline code externalised, report-only rollout, `/api/csp-report` + admin violation list, `CSP_MODE=report-only` rollback | PASS, with ONE deliberate deviation recorded in the next row | `test/csp-policy.test.js`; `test/csp-report.test.js` ("tracer: a Chromium-shaped report is accepted anonymously and shows up, query-stripped, in the admin list", "the list is admin-only: 401 anonymous, 403 for hrbp / pmo / employee", "a body over 4 KB is 413 ...", "the 61st report within a minute from one IP is 429 ...", "101 distinct tuples keep the last 100 ..."); `test/csp-inline-free-pages.test.js`; `test/csp-inline-free-decks.test.js`; `test/csp-strict-gate.test.js` ("the shipped tree: every public/**/*.html|svg ... and every client script is inline-free"); `evidence/p13-report-only.log` -> `evidence/p13-enforce.log` (endpoint-side read of the demo-open lane: G-2) |
| **D-13-03 frame-ancestors (W-2 / PD-8) - DEVIATION FROM THE LITERAL TEXT, NEEDS USER CONFIRMATION AT PHASE CLOSE** | **Shipped and retained value is `frame-ancestors 'self'`, not the PRD text's `'none'`** | The PRD says "Keep ... `frame-ancestors 'none'`"; the header that was shipping before Phase 13 was already `'self'` (PD-8: the PRD misquotes it). `'none'` would break same-origin framing of the portal's OWN pages - `overview.html` frames `/overview-deck/deck.html`, `transitions.js` frames deck slides and the playbook PDF - i.e. PRD acceptance 6 (demo unchanged). `'self'` still refuses every foreign framer (clickjacking from another origin stays impossible) and matches `X-Frame-Options: SAMEORIGIN`. Asserted by `test/csp-policy.test.js` "strict policy, directive by directive (dev egress defaults)" (`assert.deepStrictEqual(strict['frame-ancestors'], ["'self'"])`) and `test/egress-settings.test.js` "lib/csp: builder output per egress key ..." (`all['frame-ancestors']`). The orchestrator recorded an addendum under D-13-03 in the PRD on 2026-10-11 (review IN-A04); because the literal locked text differs, this row stays on the "needs user confirmation" list until the user closes the phase |
| D-13-04 slide allowlist + 10 MB / 100 MB quota, sandbox CSP + `sandbox="allow-scripts"` framing | PASS | `test/slide-upload-safety.test.js` (a)-(h), (n)-(p); `test/slide-sandbox-client.test.js` (a)-(c); `evidence/p13-enforce.log` slideSandbox |
| D-13-05 admin-only `egress` setting, vendored fonts, dead RAG upload unmounted outside demo, effective on the next request | PASS | `test/egress-settings.test.js`; `test/egress-real-mode.test.js`; `test/egress-client.test.js`; `evidence/p13-enforce.log` egress |
| D-13-06 `no-store` on `/api`, `Clear-Site-Data` + storage clearing on logout, unconditional cache wipe deleted, guarded legacy clean-up, `sw.js` stub, `manifest.json` removed | **PASS except clause (b)'s "preserving only the language preference keys" in the browser - GAP G-1** | `test/caching-safe07.test.js`; `evidence/p13-enforce.log` caching |
| D-13-07 proof tooling: Playwright XSS + egress scripts and a >= 200-vector corpus in `node --test` | PASS (tooling exists and ran; its result carries G-1 and G-2) | `scripts/uat/phase13-xss.js` + `scripts/uat/phase13-scenarios/*.js` run as `evidence/p13-enforce.log` / `p13-report-only.log`; `test/fixtures/xss-corpus.json` (313 vectors) via `test/sanitize-html.test.js` |

## Planner decisions PD-1..PD-46

PD-27 is unassigned: the transformers-eval question that was reserved under that number was folded into PD-44.

| PD | Decision (short) | Verdict | Proof |
|----|------------------|---------|-------|
| PD-1 | pin `sanitize-html@2.17.5`, transitives < 14 days old pinned through `overrides` (launder, postcss, + nanoid, source-map-js) | PASS | `test/sanitize-html.test.js` "supply chain: exact pin + overrides, no install script on any added package, no native file", "the whole resolved tree loads without require(esm)"; supply-chain table below |
| PD-1a | vendoring from a scratch prefix with `--ignore-scripts`, never `npm install` in the repo | PASS (procedure; outcome tested) | `13-01-SUMMARY.md` "Package legitimacy audit" (15 new package dirs, no pre-existing file modified); the supply-chain test above; lockfile re-read on this tree matches the table below |
| PD-2 | one allowlist table `lib/htmlPolicy.js`, client parity-tested | PASS | `test/safe-html-policy.test.js` "(parity): MASafeHtml.POLICY equals lib/htmlPolicy.js table for table", "(parity): POLICY is deep-frozen plain data" |
| PD-3 | idempotency by fixed point, non-convergence fails closed to escaped text | PASS | `test/sanitize-html.test.js` "xss corpus: a non-converging parser result fails closed to inert, idempotent escaped text (PD-3)", "xss corpus: PD-3 escaped-text fallbacks stay <= 5% of the corpus (count printed)" |
| PD-4 | `DROP_WITH_CONTENT_TAGS` list; other non-allowlisted tags unwrapped | PASS | `test/sanitize-html.test.js` "policy: the table never allows the PRD never-list"; the ten corpus-category rows |
| PD-5 | i18n dictionary NOT server-tagged; `[data-i18n-html]` sanitised at render | PASS | `test/xss-chain.test.js` (b3) (documented 24-string checkbox exception pinned); `test/client-render-paths.test.js` (the `applyPortalI18n` / `[data-i18n-html]` entries); `evidence/p13-enforce.log` clientCorpus "100 i18n-html values" |
| PD-6 | migration scope = the three htmlField paths; banners / slides excluded with reason; demo.db regenerated | PASS | `test/resanitize-migration.test.js` "field map equals the htmlField() inventory in validators/ (negative control ...)", "banners and slides are out of scope ...", "the committed data/demo.db is regenerated ..." |
| PD-7 | authors: real lane a second admin (pmo write asserted 403), demo-open the anonymous visitor | PASS | `evidence/p13-enforce.log` storedXss x real ("pmo POST /api/pages" 403 check) and x demo-open |
| PD-8 | `frame-ancestors` stays `'self'` (deviation from D-13-03 literal text) | **PASS as built; DEVIATION - needs user confirmation** | the W-2 row under D-13-03 |
| PD-9 | YouTube never in `script-src`; per-channel origin lists | PASS | `test/egress-settings.test.js` "lib/csp: builder output per egress key; youtube is never in script-src; no font CDN" |
| PD-10 | report-only = legacy enforcing policy + strict Report-Only; unknown `CSP_MODE` fails closed to enforce | PASS | `test/csp-policy.test.js` "CSP_MODE=report-only (the documented rollback): legacy policy enforced, strict policy Report-Only", "CSP_MODE=report-only (explicit, any case, trimmed) selects the rollback pair; an unknown value fails closed to enforce with ONE warning" |
| PD-11 | only `report-uri` emitted (no `report-to`) | PASS | `test/csp-policy.test.js` (`!/report-to\|Reporting-Endpoints/i` asserts in the default and rollback cases) |
| PD-12 | egress stored in the runtime.db singleton, `PRAGMA data_version` cache, no restart | PASS | `test/egress-settings.test.js` "lib/egress: mode defaults overlaid with stored booleans; set() is visible immediately", "dev: a toggle through process A is visible in process B's next response (PRAGMA data_version cache)" |
| PD-13 | `POST/GET /api/admin/egress`, strict schema, audited, `egress` booleans in `GET /api/settings` | PASS | `test/egress-settings.test.js` "dev: default CSP lists today's third-party origins; admin toggle ... auth + validation", "dev: GET /api/settings exposes the effective egress booleans to a non-admin and never the key", "demo-open + X-Admin-Token (T-13-13): ... exactly one egress-settings-changed row" |
| PD-14 | Gemini off -> HTTP 200 `{ egressDisabled: 'gemini' }`, `aiService` backstop | PASS | `test/egress-settings.test.js` "aiService backstop: with the egress check false each Gemini function takes its local fallback and never calls fetch", "dev, gemini off: insight / rag upload answer the 200 marker, assessment uses the local plan - zero outbound Gemini calls" |
| PD-15 | real-mode RAG upload 404 is a middleware before the `/api` gate | PASS | `test/egress-real-mode.test.js` "real mode: POST /api/rag/upload is 404 for every caller (unauthenticated, hrbp, admin), spelling variants included" |
| PD-16 | slide upload encoding, type/size table, magic bytes, quota | PASS | `test/slide-upload-safety.test.js` (e), (f), (g), (h) |
| PD-17 | PDFs framed without sandbox, keep app CSP + nosniff | PASS (accepted residual, Open items 3) | `test/slide-upload-safety.test.js` (h) "... images get the sandbox CSP, the PDF keeps the app CSP; all nosniff"; `test/slide-sandbox-client.test.js` (b) |
| PD-18 | dedicated `/uploads/slides` mount before the terminal `.html` middleware (B-1) | PASS | `test/slide-upload-safety.test.js` (b), (c) "structural — the /uploads/slides mount precedes the terminal `.html` middleware", (d) default directory; `evidence/p13-enforce.log` slideSandbox x dev-defaultdir `slideSandbox default-dir PASS` |
| PD-19 | `Clear-Site-Data` honoured only in secure contexts; client clearing is the cross-context guarantee; `LANGUAGE_KEYS` | **PARTIAL - GAP G-1** (limitation also recorded, Open items 4) | `test/caching-safe07.test.js` "SAFE-07 (b) ...", "client-storage: clearOnLogout ...", "client-storage: a failed logout request still clears the browser and restores the language key" |
| PD-20 | guarded one-shot legacy clean-up; model cache never deleted by it | PASS (the flag it stores is what G-1 observes after logout) | `test/caching-safe07.test.js` "legacy clean-up: deletes only legacy cache names and /sw.js registrations, never the model cache, and only once (flag)", "static: sw.js and client-storage.js carry the same LEGACY_CACHE_NAMES" |
| PD-21 | one external file per inline block at the block's position; handlers -> `data-action` delegates | PASS | `test/csp-inline-free-pages.test.js` (per page: "no inline <script>, no on*= handler, no javascript: URL, no srcdoc", "the former inline code is external under /js/pages/ with a ?v= stamp, in order"); `test/csp-inline-free-decks.test.js` (per deck) |
| PD-22 | `page-layout` chrome is createElement/textContent; only CMS HTML strings go through `MASafeHtml` | PASS | `test/safe-html-policy.test.js` "(page-layout): CMS HTML renders through MASafeHtml; the regex sanitize() and every HTML-string sink are gone" |
| PD-23 | separate Phase 13 runner (Phase 10 runner never edited) | PASS | `scripts/uat/phase13-xss.js` (new); `scripts/uat/phase10-walk.js` last changed in `f378577` (10-06), i.e. untouched by Phase 13; `evidence/phase10-walk.log` |
| PD-24 | a failed check in the walks is recorded, never fixed in the proof plan | PASS (process; held by 13-12 and by this plan) | `13-12-SUMMARY.md` "PD-24 held: no product file was edited"; this plan hit failed checks (G-1, G-2, G-3) and recorded them verbatim instead of editing a runner, scenario or product file |
| PD-25 | violation store: per process, 100 distinct tuples, URLs reduced to origin + path, per-IP bucket, 4 KB, 204 | PASS (per-process limitation, Open items 5) | `test/csp-report.test.js` "101 distinct tuples keep the last 100 (least recently seen evicted); a repeat increments count", "URL fields are reduced to origin + path; strings are truncated to 200; non-http URIs keep only their scheme", "a body over 4 KB is 413 ...", "the 61st report within a minute from one IP is 429; another IP is still accepted" |
| PD-26 | `no-store` middleware before the body parsers, canonical `/api` prefix | PASS | `test/caching-safe07.test.js` "static: the no-store middleware sits before the body parsers in server.js", "SAFE-07 (a): every /api status ...", "SAFE-07 (a) / SC-04: the non-canonical /API/... 404 guard ... also carries Cache-Control: no-store" |
| PD-27 | (unassigned - folded into PD-44) | n/a | - |
| PD-28 | `safe-html.js` loaded first on the 18 pages by one parser-blocking tag | PASS | `test/safe-html-policy.test.js` "(order): every page that loads transitions.js loads /js/safe-html.js?v= exactly once, before every other /js/ script"; `test/csp-inline-free-pages.test.js` "signage.html: /js/safe-html.js?v= is the FIRST /js/ script, exactly once ..." |
| PD-29 | RAG upload UI hidden unless mode is dev/demo | PASS | `test/egress-client.test.js` "RAG upload card starts hidden and is revealed only for dev|demo" |
| PD-30 | External services panel built by `admin.js`, real checkboxes, warning always visible | PASS functionally; **GAP G-3**: the panel's snapshot fetch is made for every visitor, so a non-admin `/admin.html` load raises one `403` | `test/egress-client.test.js` "External services panel: createElement/textContent only, posts to /api/admin/egress, listed i18n keys", "panel renders effective state from a snapshot and posts only changed keys, then re-renders from the response"; `evidence/p13-enforce.log` egress x real (panel driven through the real admin UI) |
| PD-31 | demo walk = every `public/*.html` + chatbot, easter egg, deck slide, survey modal, lesson modal; IL walk over the smoke pages; non-blank sandboxed deck slide asserted | PASS in dev and real (demo-open: in-page PASS, endpoint read GAP G-2) | `evidence/p13-enforce.log` demoWalk x dev / demo-open, ilWalk x real; `evidence/p13-walk-dev-deck-slide-1440.jpg` |
| PD-32 | fonts vendored (latin + latin-ext, OFL texts committed) | PASS | `test/egress-settings.test.js` "fonts are vendored: no font-CDN reference under public/ (outside vendor/ + uploads/), no CSP lists one, woff2 + OFL texts present" |
| PD-33 | client shows the fixed refusal text via `textContent`, never the server body as HTML | PASS | `test/slide-sandbox-client.test.js` (f), (g) |
| PD-34 | `client-storage.js` loaded by the existing id-guarded loader; degraded path still logs out | PASS | `test/caching-safe07.test.js` "static: the logout link uses href=\"#\" + preventDefault and calls MAClientStorage.clearOnLogout ...", "account-menu (WR-B01): without MAClientStorage it still leaves for /login.html; ending another device clears nothing" |
| PD-35 | a released migration is never edited | PASS (process; frozen in this tree) | `test/resanitize-migration.test.js` "002 is registered as the deal family latest (id 2, slug resanitize-html)"; header of `db/migrations/deal/002-resanitize-html.js` |
| PD-36 | `MASafeHtml` semantics mirror the server (drop-with-content, unwrap, foreign namespaces dropped, URL/style rules) | PASS | `test/safe-html-policy.test.js` (parity, "(safeHref): allowlisted schemes and relative URLs pass; script-bearing / protocol-relative / data are refused"); `evidence/p13-enforce.log` clientCorpus (0 violations over 316 vectors) |
| PD-37 | slide responses carry only their sandbox CSP (no Report-Only) | PASS | `test/csp-policy.test.js` "PD-37: a served slide carries no Content-Security-Policy-Report-Only header"; `test/slide-upload-safety.test.js` (a) |
| PD-38 | missing `egress` in a settings answer fails closed on the gated client paths | PASS | `test/egress-client.test.js` "egress absent from the settings answer fails closed (PD-38): placeholder, no thumbnail" |
| PD-39 | region scan over a lexed copy of the source; not-enumerated inventory printed | PASS | `test/client-render-paths.test.js` (render-path rows, "scanner negative control: reports real sinks, ignores strings/comments/regex/reads/empty clears", "not-enumerated sink inventory ..."); inventory table below |
| PD-40 | chatbot markdown: escaped then transformed exactly as before, then `MASafeHtml` | PASS | `test/client-render-paths.test.js` render-path row `transitions.js function addMessageBubble(`; `evidence/p13-enforce.log` storedXss (chat message with a `javascript:` link loses its href; https link keeps `rel="noopener noreferrer"`) |
| PD-41 | raw user text interpolated while moving inline code is escaped, each fix recorded | PASS (none found) | `13-10-SUMMARY.md` "PD-41 sink fixes: none found"; `test/client-xss-sinks.test.js` (a)-(g) |
| PD-42 | quick-nav / notification hover becomes a CSS rule | PASS | `test/csp-inline-free-decks.test.js` "transitions.js quick-nav/notification hover is a CSS rule, not generated onmouseover/onmouseout" |
| PD-43 | canary origin on another loopback port; "no request" = hit log empty AND absent from the request log | PASS | `evidence/p13-enforce.log` / `p13-report-only.log`: `canaryHits=0` in storedXss (323, 692) and clientCorpus (357), `the canary origin received no request` in urlFields (141, 510) and `no browser request to the canary origin` in transformersImport |
| PD-44 | vendored Transformers bundle import + `WebAssembly.compile` under the active policy; eval-class reports recorded; threaded path unverified | PASS for the single-thread runtime (in-page; the scenario's closing endpoint read is GAP G-2); **threaded path UNVERIFIED (Open items 6, 7)** | `evidence/p13-enforce.log` lines 767-775 transformersImport x demo-open (import resolves with 501 exports, `WebAssembly.compile` of `ort-wasm-simd.wasm` resolves, no violation from the compile, 2 eval-class reports from `transformers.min.js` RECORDED, no other violation, no non-same-origin request); the `transformersImport wasm-compile PASS` summary line is printed by the scenario's tail and is absent in this run only because of G-2 (present in the history `evidence/enf-transformers-import.log`); history `evidence/enf-transformers-import.log`, `ro-transformers-import.log` |
| PD-45 | the flip is a default change only; rollback = `CSP_MODE=report-only` + restart; boot logs the mode | PASS | `test/csp-policy.test.js` "default mode (CSP_MODE unset) ...", "child server, dev + CSP_MODE=report-only (the rollback): legacy enforced + strict Report-Only on a page"; `evidence/perf.log` and the runner logs show the boot line `[security] CSP_MODE=enforce (strict script-src ENFORCED)` |
| PD-46 | `sent_emails/*.html` previews are scanned by the whole-tree gate | PASS | `test/csp-strict-gate.test.js` "the shipped tree: every public/**/*.html|svg (vendor/ and uploads/ excluded, sent_emails/ included) ...", "walker control: a synthetic public tree is scanned as specified (... sent_emails/ + nested pages + js/ + sw.js included)" |

## 13-09 "not enumerated" client sinks (bounded by the strict CSP, D-13-03; threat T-13-84 accepted)

The enumerated render paths (15 `ENUMERATED_PATHS` entries in `test/client-render-paths.test.js`: `page-layout.js`,
`page-cms.js`, `banners.js`, `inline-edit.js` whole files; `transitions.js` `openHtmlSlide`, `addMessageBubble`,
`applyPortalI18n`, the `[data-i18n-html]` apply block, `fetchSmolInsight`, `setSmolInsightError`; `admin-cms.js`
`renderSlides` / `loadSlides`; `employee.js` `openLessonModal`; `dashboard.js` `renderActionModules` (CR-B01) and
`renderMarkdownPlan` (CR3-04)) are scan-gated with negative controls. Everything else is inventoried, not audited. The
table is the output of `node --test test/client-render-paths.test.js` ("not-enumerated sink inventory") on the final tree
(`d25bcfc`, run 2026-10-12): **244 sinks in 18 files** (13-09 recorded 241 in 13 files; the differences are +10 in the
five externalised files under `public/js/pages/` and `public/js/overview-deck/` that 13-10 / 13-11 moved verbatim,
`dashboard.js` 34 -> 27 (the CR-B01 / CR3-04 DOM conversions), `employee.js` 33 -> 34 and `transitions.js` 29 -> 28).

| File | Sinks | File | Sinks |
|------|------:|------|------:|
| `admin-cms.js` | 52 | `app.js` | 5 |
| `admin.js` | 34 | `leaders.js` | 5 |
| `employee.js` | 34 (33 assignments + 1 `insertAdjacentElement`) | `supporting.js` | 4 |
| `transitions.js` | 28 (27 assignments + 1 `insertAdjacentHTML`, the survey-scores modal) | `ted-launcher.js` | 4 |
| `dashboard.js` | 27 | `pages/dashboard-1.js` | 3 |
| `pmo.js` | 16 | `pages/insights-1.js` | 3 |
| `execution.js` | 10 | `overview-deck/working-in-a-matrix.js` | 2 |
| `assessments.js` | 8 | `overview-deck/easter-egg.js` | 1 |
| `signage.js` | 7 | `pages/index-1.js` | 1 |
| | | **Total** | **244** |

Each remaining sink is a template-literal or concatenation build of app-sourced data; none sits on a stored-markup path
that D-13-02 enumerates, and `public/js/pages/dashboard-1.js` already wraps its user-authored pulse text in the page's
escape helper (PD-41, "none found" to fix). The strict policy (`script-src 'self'`, no inline handlers) is the second
layer: an injected `<img onerror>` or `<script>` has nothing to execute through.

## 13-01 supply-chain table (`sanitize-html` and its resolved tree)

Age gate >= 14 days on the execution date (2026-10-11); every package pure JS, no `*.node` / `binding.gyp`, no
`preinstall` / `install` / `postinstall` script, installed with `--ignore-scripts` into a scratch prefix and copied
in (PD-1a). The versions below were re-read from `package-lock.json` on this tree and match; the dates are the
registry publish dates recorded by the 13-01 executor (`npm view`). `package.json` `overrides`:
`launder 1.7.1`, `postcss 8.5.28`, `nanoid 3.3.19`, `source-map-js 1.2.1`. Tests: `test/sanitize-html.test.js`
"sanitize-html supply chain: exact pin + overrides, no install script on any added package, no native file".

| Package | Version | Published | Age on 2026-10-11 (d) | Note |
|---------|---------|-----------|----------------------:|------|
| sanitize-html | 2.17.5 | 2026-06-10 | 122 | exact pin; no advisory forced 2.17.6+ |
| htmlparser2 | 10.1.0 | 2026-01-21 | 262 | dual CJS/ESM, loads without `require(esm)` |
| domhandler | 5.0.3 | 2022-04-30 | 1624 | |
| domutils | 3.2.2 | 2025-01-06 | 642 | |
| dom-serializer | 2.0.0 | 2022-04-09 | 1645 | |
| domelementtype | 2.3.0 | 2022-04-07 | 1647 | |
| entities (top) | 7.0.1 | 2026-01-21 | 262 | |
| entities (nested under dom-serializer) | 4.5.0 | 2023-04-13 | 1276 | |
| deepmerge | 4.3.1 | 2023-03-16 | 1304 | |
| escape-string-regexp | 4.0.0 | 2020-04-23 | 2361 | |
| is-plain-object | 5.1.0 | 2026-08-21 | 50 | |
| parse-srcset | 1.0.2 | 2016-12-10 | 3591 | |
| launder | 1.7.1 (override) | 2026-05-13 | 150 | 1.7.2 was < 14 d |
| dayjs | 1.11.23 | 2026-08-17 | 54 | |
| postcss | 8.5.28 (override) | 2026-09-03 | 37 | 8.5.29 was < 14 d |
| picocolors | 1.1.1 | 2024-10-16 | 724 | |
| nanoid | 3.3.19 (override) | 2026-09-10 | 30 | 3.3.20 was 5 d old - override added by 13-01 (Rule 3) |
| source-map-js | 1.2.1 (override) | 2024-09-08 | 762 | 1.2.2 was 10 d old - override added by 13-01 (Rule 3) |

The vendored fonts (13-02) are a one-time developer download, not a runtime dependency: Inter and Outfit variable woff2
(latin + latin-ext) with their OFL texts under `public/vendor/fonts/`, sha256 recorded in `13-02-SUMMARY.md`.

## Review and audit remediation (what changed after the 13-01..13-13 build, all on this tree)

All findings are fixed or explicitly accepted; the fix commits are on the tree that was measured. This section is a map -
the detail lives in the named reports.

| Source | Findings | Outcome | Regression tests |
|--------|----------|---------|------------------|
| `13-REVIEW.md` part A (server / data / supply chain), fixed by `13-REVIEW-FIX-S.md` | CR-A01 HIGH (slide mount bypass by Windows path spellings; default slide dir moved out of `public/`), WR-A01 (5 MB body to `/api/csp-report` reached the 50 MB parsers), WR-A02 (failed slide write left a fragment), WR-A03 (slide delete did not free file/quota), WR-A04 (sessionless logout POST sent `Clear-Site-Data`), WR-A05, WR-A06 (sanitizer worst-case nesting 50 s -> < 100 ms), WR-A07 (foreign-origin report eviction), IN-A01..04 | 10 fixed, WR-A07 residual accepted + hardening fixed, IN-A04 docs only (PRD addendum) | `slide-upload-safety` (c) (d) (i)-(p); `csp-report` WR-A01 x3, WR-A07 x3; `caching-safe07` WR-A04; `sanitize-html` WR-A06 x4; `resanitize-migration` |
| `13-REVIEW-CLIENT.md` part B (client), fixed by `13-REVIEW-FIX-C.md` | CR-B01 HIGH (pmo-writable `modules.playbookLink` raw in an `href`), WR-B01 (`End this session` did not clear storage), WR-B02, WR-B03, WR-B04 (URL attribute writes), WR-B05 (accepted, layout change), WR-B06 (gate shapes), IN-B01..05 | 9 fixed, WR-B05 accepted, IN-B03 no action, IN-B05 docs only | `url-field-safety`; `client-render-paths` (URL attribute gate, negative controls); `egress-client` WR-B04; `caching-safe07` WR-B01 / IN-B02; `csp-inline-free-*` WR-B06 negative controls; `csp-strict-gate` |
| `13-SECURITY.md` (Fable security gate, 70 threats) | T-13-13 MEDIUM (egress change under `DEMO_OPEN` + break-glass token persisted with a 500 and no audit row), SC-01..SC-09 | T-13-13, SC-04, SC-05 closed by `13-QUICK-egress` (`5a329aa`); SC-01 closed (DEPLOYMENT.md "Client-side notes" is filled); SC-02 (media library has no quota), SC-03, SC-06, SC-07, SC-08, SC-09 remain recorded there as LOW / INFO | `egress-settings` ("demo-open + X-Admin-Token (T-13-13): ... exactly one egress-settings-changed row", "... a failed audit write leaves the setting UNCHANGED ..."); `caching-safe07` "SAFE-07 (a) / SC-04 ..."; `media-upload-safety` "(h) / SC-05 ..." |
| Milestone review F-1 (HIGH, release blocker), `13-QUICK-deal-membership` | `/api/deals/:id*` proved the role but not WHICH deal | one mount-level membership rule, byte-identical 404 | `deal-membership-control-plane` F-1 (a)-(f) + inventory |
| `13-QUICK-media` | `POST /api/media` wrote any extension into the public static root | png / jpg / jpeg / webp / pdf only, judged on final extension + declared type + magic bytes + 10 MiB, contained delete | `media-upload-safety` (unit a-e, a-h) |
| `13-QUICK-client-bridge` (CR3-02 / CR3-03 / CR3-04) | persisted break-glass token bridge in the browser, stale state across sign-ins, AI plan innerHTML | bridge removed, session wins over `X-Admin-Token`, state cleared at sign-in, plan rendered through `MASafeHtml` | `admin-token-bridge` (CR3-02 / CR3-03 / CR3-04 rows) |
| `13-QUICK-demo-links` (N-03), `13-QUICK-datefix`, `13-QUICK-release`, `13-QUICK-smoke-workflow` | developer path in the committed demo DB; clock-dependent export test; release build + CI release smoke | done, see each summary | `no-developer-paths`; `read-sets-org-reports`; `ci-workflow` |

## Deviations & discretion calls (plan 13-14)

1. **No budget, threshold, scenario, script, test or product file was edited.** Where a check failed on the final tree
   (G-1, G-2, G-3) the measured result is recorded verbatim in the evidence and above (plan threat T-13-132, the
   12-14 "never edit a budget" rule). The one environmental failure of this plan (gate attempt 1, run 6) was a
   load-sensitive test; it is kept, and the gate was re-run from run 1 (see 3).
2. **Resumed plan, different host.** The plan was started on another machine (merge `1c4e17d`); its logs predated five
   later merges, so every evidence command was re-run from scratch on `d25bcfc`. Tool paths, Node, CPU count and the
   Playwright / axe-core / Chromium versions differ (see the header and `evidence/README.md`). Host tool paths that
   a tool printed (`smoke.log`) and repo / scratch paths in stack traces (`p13-*.log`, `phase10-walk.log`) were
   replaced by placeholders before commit - text substitution only. The plan declares no deletions, so the 13-12 /
   13-13 history logs and the previous `README.md` / `perf-summary.md` were overwritten or left, never removed.
3. **Gate wrapper and two attempts.** `scripts/test-gate.js` prints the full TAP stream of every run; a throw-away wrapper
   (kept outside the repo; `scripts/` is frozen) keeps the summary lines, any `not ok` with its diagnostic block, and
   brackets the runs with a sha256 + size snapshot of `data/audit.db*`, `data/runtime.db*`, `data/demo.db*`,
   `data/control.db*` with schema-only sentinel files at the audit / runtime paths (12-14 deviation 3). Attempt 1 failed
   at run 6 on `soak harness: a real 2-process smoke run passes every D-15 check (exit 0)`; its wrapper also flagged the
   empty `-wal` / `-shm` sidecars that a clean open of the committed DBs leaves, which the runners' own rules treat as
   unchanged (`-wal` absent == empty, `-shm` ignored). The wrapper was corrected to those rules (and to keep failure
   diagnostics) and attempt 2 ran all 20 runs green. Attempt 1's log is kept as `gate-attempt1-fail.log`.
4. **Phase 10 runner screenshots went to a scratch directory.** The runner writes about 1.1 MB of screenshots into
   `--out`; with the evidence directory already above the cap before this plan's runs, only the log was kept (Phase 12
   deviation 2). The Phase 13 runner wrote its JPEGs into `evidence/` as the plan says (same names, overwritten).
5. **Sidecar clean-up.** The suite and the Phase 10 `*-committed` lanes open the committed `data/control.db` /
   `data/demo.db` under the 12-01 opt-in; a clean open leaves an empty `-wal`, a volatile `-shm` and mode 0600. After each
   run the sidecars this plan created were removed and the original mode 0644 restored (git does not track either);
   the main files' sha256 never changed.
6. **Waiting.** Each evidence command ran in the background into an `EXIT=`-terminated log, one at a time; completion was
   awaited with a single event-driven file watcher (no sleep, no poll loop) and the harness's completion notification.
7. **Suite count.** Phase 12 final: 1,459 tests. Phase 13 final: **1,728 tests (1,727 pass, 0 fail, 1 skipped), 39.7 s**
   in the Task 3 record run (31.4 - 34.0 s in the 20 gate runs). The orchestrator's baseline on this host was the same
   1,728 / 1,727 / 1 skipped / ~34 s; nothing differs.

## Open items (honest list - nothing here is hidden behind a PASS)

Gaps G-1 .. G-4 above are open items as well; the list below is what remains besides them.

1. **Client sinks are bounded by the CSP, not audited (PRD out of scope, accepted AR/T-13-84).** The exhaustive audit of
   the ~300 `innerHTML` sites was deferred by the PRD; the enumerated paths are scan-gated and the strict policy blocks
   execution if another sink is missed. The per-file count is in the "not enumerated" table above.
2. **`style-src` keeps `'unsafe-inline'` (PRD out of scope).** Inline `style=` is still permitted; `MASafeHtml` writes
   styles through the CSSOM so a later `style-src-attr` tightening stays satisfiable.
3. **PDF slides are framed unsandboxed (PD-17, accepted).** Chromium refuses to render a PDF in a sandboxed frame; a PDF
   keeps nosniff, the app CSP and magic-byte verification and cannot run script in the portal origin.
4. **`Clear-Site-Data` needs a secure context (PD-19).** Over plain `http://` on a LAN host the header is ignored; the
   client-side clearing (`MAClientStorage.clearOnLogout`) is the cross-context guarantee. Run behind TLS (DEPLOYMENT.md).
5. **The CSP violation list is per process (PD-25).** A multi-process deployment lists per process; documented in
   DEPLOYMENT.md. Under `DEMO_OPEN=1` the admin-only inline routes (`/api/admin/egress` POST, `/api/admin/csp-violations`)
   answer 403 to a signed-in admin because open mode skips the session gate - they are reachable with `X-Admin-Token`
   only (13-12 finding 2); the showcase defaults are all-on so nothing functional is lost.
6. **Vendored Transformers.js bundle eval report (PD-44).** Under enforce the bundle's guarded
   `new Function("return this")` probe is blocked once and listed as 2 `eval`-class `script-src` tuples
   (`transformers.min.js:34`); the import still resolves and `WebAssembly.compile` of the 10 MB wasm is clean. Expected and
   harmless, documented in DEPLOYMENT.md; it is the one documented exception to the "zero violations" oracle (SC-09).
7. **W-1: multi-thread Transformers.js inference is UNVERIFIED under the strict policy.** The single-thread wasm compile
   is proven in-page by `evidence/p13-enforce.log` lines 771-774 (`WebAssembly.compile` of `ort-wasm-simd.wasm` resolves, no violation; the `transformersImport wasm-compile PASS` summary line is in the history `enf-transformers-import.log`),
   and no first-party caller sets `numThreads`. The threaded path (`importScripts(blob:)` from a blob worker, which
   inherits `script-src 'self'`) was not exercised by design; if it is ever enabled and breaks, the rollback is
   `CSP_MODE=report-only` plus a restart.
8. **W-2: `frame-ancestors 'self'` vs the PRD's literal `'none'` (PD-8) awaits user confirmation** - see the row under
   D-13-03. It is a deliberate deviation, not a gap in the proof; the user must confirm at phase close.
9. **Real-deal translations of the External services panel (Phase 19).** The panel and the "switched off" states ship
   with English fallback text and new i18n keys only (`admin.egress.*`, `egress.switchedOff`).
10. **Deal-file store and legacy static mounts (Phase 14, SAFE-04 / SAFE-05).** Slides and media still live under the
    existing mounts (slides now outside `public/` by default; media allowlisted by the quick task); the authenticated
    per-deal store, per-route body limits and a media-library quota (SC-02) are Phase 14.
11. **Windows live row is skipped on this host.** `slide-upload-safety (k)` (Win32 path spellings, win32-only) is the one
    skip in the suite; the spellings are covered by the simulated rows (i), (j).
12. **Host differences.** The evidence of this plan was produced on a different Mac than the earlier 13-12 / 13-13 logs
    (18 CPUs vs 11, Playwright 1.63.0 / axe-core 4.13.0 from another project's install, Chromium revision 1243). The
    load-40 budget (85.9 - 91.0 ms against 100 ms) is met only on a quiet host, as in Phase 12.
13. **Smaller recorded observations, none a safety gap:** pasting a `<base href>` into an i18n dictionary value makes the
    DOMParser emit one `base-uri` report per policy although the element is dropped (13-12 finding 3);
    `cards.items` given as an i18n object renders `[object Object]` (editor always sends a string, 13-12 finding 4);
    oversized request bodies answer 500 rather than 413 (13-04 observation - Phase 14 body limits).

## Gap closure (2026-10-12, after plan 13-14)

Plan 13-14 was evidence-only and frozen, so it recorded G-1..G-3 as measured gaps. They were closed afterwards by three
gap-closure quick tasks, each with its own SUMMARY and evidence. No budget or threshold was changed.

| Gap | Root cause | Closed by | Evidence |
|-----|-----------|-----------|----------|
| **G-1** logout leaves `ma.legacyCleanup.v1` in localStorage (acceptance 5 / SAFE-07, 4 checks) | CR3-03 loads `client-storage.js` on the login page; the PRD-sanctioned once-per-browser legacy-cleanup marker is written on the page logout lands on. Harness asserted language-key-only. | `13-QUICK-runner-drift` (`9bd13f5`): scenarios allow exactly that key with value `'1'`; any other key or value still fails (negative control run). **Needs user confirmation (W-3)**: PRD ~line 78 sanctions the flag, ~line 106 says "language keys". | `evidence/gap-closure-cr3-drift/`; full re-run `evidence/rerun-after-drift-fix/p13-enforce.log` **890 PASS / 0 FAIL** |
| **G-2** demo-open lane 403 on `/api/admin/csp-violations` (4 scenarios) | Runner sent admin cookie AND `X-Admin-Token`; CR3-02 correctly makes the session win. Harness depended on the closed behaviour. | `13-QUICK-runner-drift` (`fb9ec7a`): token without cookie in demo-open (as the runner header already documented). | same as G-1; report-only `p13-report-only.log` **890 / 0** (overlapped later merges, see README there) |
| **G-3** non-admin `/admin.html` raises `GET /api/admin/egress 403` (acceptance 6; Phase 10 runner 6 FAIL) | **Product defect** (13-08): `loadEgressPanel()` fetched unconditionally. | `13-QUICK-egress-panel-403` (RED `e8e47f6`, GREEN `0d40675`): request only for a verified admin via the single `maAccessReady` handshake; no second `/api/auth/me`. | `evidence/gap-closure-g3-egress-panel/`: `authzRoleMatrix@real` 230/0, `demoShowcaseUnchanged@dev` 135/0, `egress@real` 40/0 |
| **G-4** evidence directory 1,668 KB vs the plan's 1,500 KB cap | Pre-existing 1,280 KB plus this plan's logs; the plan forbids deleting. | **OPEN** — not product-affecting. Needs a user decision (raise the cap or compress/prune old per-scenario JPEGs). | `du -sk` |

**Not re-run as a single full pass:** the Phase 10 runner was re-proven for the two failing scenarios only (above), not as
a complete 689-check run on the final tree. The 13-14 `phase10-walk.log` (689 PASS / 6 FAIL) is unchanged history.

**Still needs the user:** (1) W-2 / PD-8 `frame-ancestors 'self'` vs the PRD's literal `'none'`; (2) W-3 marker-key reading
above; (3) G-4 size cap; (4) SC-10 in 13-SECURITY.md (v2.1.0 is still the public "Latest" and contains F-1/CR3-02).
