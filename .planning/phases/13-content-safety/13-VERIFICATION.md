---
phase: 13-content-safety
verified: 2026-10-12T08:00:00Z
status: human_needed
score: 5/6 must-haves verified
covered_files:
  - .planning/phases/13-content-safety/13-01-PLAN.md
  - .planning/phases/13-content-safety/13-01-SUMMARY.md
  - .planning/phases/13-content-safety/13-02-PLAN.md
  - .planning/phases/13-content-safety/13-02-SUMMARY.md
  - .planning/phases/13-content-safety/13-03-PLAN.md
  - .planning/phases/13-content-safety/13-03-SUMMARY.md
  - .planning/phases/13-content-safety/13-04-PLAN.md
  - .planning/phases/13-content-safety/13-04-SUMMARY.md
  - .planning/phases/13-content-safety/13-05-PLAN.md
  - .planning/phases/13-content-safety/13-05-SUMMARY.md
  - .planning/phases/13-content-safety/13-06-PLAN.md
  - .planning/phases/13-content-safety/13-06-SUMMARY.md
  - .planning/phases/13-content-safety/13-07-PLAN.md
  - .planning/phases/13-content-safety/13-07-SUMMARY.md
  - .planning/phases/13-content-safety/13-08-PLAN.md
  - .planning/phases/13-content-safety/13-08-SUMMARY.md
  - .planning/phases/13-content-safety/13-09-PLAN.md
  - .planning/phases/13-content-safety/13-09-SUMMARY.md
  - .planning/phases/13-content-safety/13-10-PLAN.md
  - .planning/phases/13-content-safety/13-10-SUMMARY.md
  - .planning/phases/13-content-safety/13-11-PLAN.md
  - .planning/phases/13-content-safety/13-11-SUMMARY.md
  - .planning/phases/13-content-safety/13-12-PLAN.md
  - .planning/phases/13-content-safety/13-12-SUMMARY.md
  - .planning/phases/13-content-safety/13-13-PLAN.md
  - .planning/phases/13-content-safety/13-13-SUMMARY.md
  - .planning/phases/13-content-safety/13-14-PLAN.md
  - .planning/phases/13-content-safety/13-14-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-client-bridge-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-datefix-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-deal-membership-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-demo-links-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-egress-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-egress-panel-403-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-media-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-release-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-runner-drift-SUMMARY.md
  - .planning/phases/13-content-safety/13-QUICK-smoke-workflow-SUMMARY.md
  - db/dealFiles.js
  - db/migrations/deal/002-resanitize-html.js
  - lib/csp.js
  - lib/cspReports.js
  - lib/egress.js
  - lib/htmlPolicy.js
  - lib/sanitizeHtml.js
  - lib/slideUpload.js
  - public/js/admin.js
  - public/js/client-storage.js
  - public/js/safe-html.js
  - public/js/transitions.js
  - public/sw.js
  - server.js
covered_digest: "v3:sha256:cbfec33a0482d05cfc2d803ad1654fb1a8d562814601ceb7497567b381859bd3"
behavior_unverified: 0
overrides_applied: 0
tree: "main @ 69d4c02 (clean working tree except .planning/STATE.md); Phase 13 source as assessed at d25bcfc + 13-QUICK-runner-drift + 13-QUICK-egress-panel-403 + Phase 14 merges 14-01..14-08"
phase14_regressions_found: 0
human_verification:
  - test: "Confirm `frame-ancestors 'self'` (shipped) instead of the PRD's literal `'none'` (W-2 / PD-8 / IN-A04)"
    expected: "User accepts 'self' as the locked value, or orders a change. The PRD addendum of 2026-10-11 already records 'self', but it was written by the orchestrator that wrote the original lock, not by the user."
    why_human: "It is a deliberate deviation from locked D-13-03 wording. Code evidence shows 'none' would break the first-party overview deck iframe (public/overview.html:63) and the deck/PDF viewer (public/js/transitions.js:1215); 'self' still refuses every foreign framer and matches X-Frame-Options: SAMEORIGIN (server.js:235). A security-posture literal can only be accepted by the user."
  - test: "Decide whether the once-per-browser legacy-clean-up marker `ma.legacyCleanup.v1 = '1'` may remain in localStorage after logout (W-3 / old G-1)"
    expected: "Either (a) accept: D-13-06(c) sanctions a localStorage flag and PRD acceptance 5 'storage cleared except language keys' is read as 'no user data survives'; or (b) change the client so the credential pages skip the legacy clean-up / remove the flag at logout."
    why_human: "Two sentences of the same PRD conflict (line ~78 sanctions the flag, line ~106 says language keys only). The code is data-free and narrowly allow-listed in the harness (scripts/uat/phase13-scenarios/caching.js:22-27, any other key or value still fails), but which reading governs is a requirements call."
  - test: "Evidence-directory size cap (G-4)"
    expected: "User raises the 1,500 KB cap or prunes the ro-*/enf-* history JPEGs. Measured now: `du -sk` = 2,300 KB (was 1,668 KB at 13-14; +632 KB from the three gap-closure evidence sets)."
    why_human: "Non-product. The plan's own automated verify clause `du -sk <evidence> <= 1500` (13-14-PLAN.md:112) fails on this tree. Only the owner can approve pruning or a new cap."
  - test: "SC-10: v2.1.0 is still the public GitHub 'Latest' release and still contains F-1 (deal-membership hole) and CR3-02 (persisted break-glass token bridge)"
    expected: "User decides: publish an advisory / patched stable release, and whether `.planning/` belongs in the public repo."
    why_human: "Release-process and repository-publicity decision (13-SECURITY.md SC-10, 13-REVIEW-DISPOSITION IN-04). Not Phase 13 code; the fixes are in the tree."
  - test: "Full browser runs on the post-Phase-14 tree: `node scripts/uat/phase10-walk.js` (all lanes) and `node scripts/uat/phase13-xss.js` (enforce, default)"
    expected: "Phase 10 runner 695-class PASS / 0 FAIL (the 13-14 full run was 689 PASS / 6 FAIL; only `authzRoleMatrix@real` 230/0 and `demoShowcaseUnchanged@dev` 135/0 were re-proven after the G-3 fix); Phase 13 runner 890 PASS / 0 FAIL on the merged tree (the enforce 890/0 run is on 8bcaf49 = d25bcfc + drift fix + 14-01; the report-only 890/0 run overlapped Phase 14 merges)."
    why_human: "The orchestrator forbade running browsers/suite here (machine load). Static checks and ten targeted node test files on HEAD are green, but PRD acceptance 6 'Phase 9/10/11 contracts unchanged' has no single-tree browser attestation. Phase 14 plan 14-10 appears to schedule a Phase 10 run; it has no SUMMARY yet."
  - test: "(Low, documented residual) Multi-thread Transformers.js inference under the strict policy, and the 2 eval-class `script-src` reports from the vendored bundle"
    expected: "With huggingface egress on, load the AI model flow once in Chromium with numThreads > 1 and confirm it works, or accept the documented rollback (`CSP_MODE=report-only` + restart)."
    why_human: "13-VALIDATION Open items 6 and 7 (PD-44 / W-1): the single-thread wasm compile is proven in a browser; the threaded path (importScripts(blob:)) was not exercised, and no first-party caller sets numThreads. Not a must-have truth, so it does not change the score."
---

# Phase 13: Content Safety Verification Report

**Phase Goal:** User-authored content can no longer run code in another user's session.
**Verified:** 2026-10-12
**Status:** human_needed
**Re-verification:** No, initial verification (no previous 13-VERIFICATION.md existed)
**Verifier stance:** FORCE (assume goal not achieved until the tree proves it). SUMMARY, VALIDATION, REVIEW and SECURITY claims were used as a map only.

## Verdict in one paragraph

The goal is achieved in the code. I found no FAILED must-have and no Phase 14 change that regresses a Phase 13 acceptance item. A stored payload can no longer execute because three independent layers are present and wired: a parser-based, re-serializing server sanitizer; a DOM-building (never re-serializing) client renderer on every enumerated render path; and an ENFORCED `script-src 'self' 'wasm-unsafe-eval'` policy with all inline code externalised. The status is `human_needed` rather than `passed` because five items can only be decided by a person (W-2, W-3, G-4, SC-10) or need a run I was told not to make (full browser runners on the final merged tree), plus one low documented residual.

## Goal Achievement

### Observable Truths

Roadmap contract (SC1-SC5) plus PRD acceptance 6, which no SC restates.

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC1. Review bypass payloads and a fuzz corpus are inert on the enumerated render paths; a payload stored by `pmo` does not execute in an admin's browser | VERIFIED | Behavioural probe run by me on `lib/sanitizeHtml.js` (see Spot-Checks): all four R1-03 payloads and 12 more shapes (svg, math/mtext/mglyph/style mXSS, template, iframe srcdoc, noscript title, form/formaction, `//host`, `target=_self`, svg data-URI, css `url()`/`position:fixed`) came out inert and idempotent; non-string yields `''`. Sanitizer is `sanitize-html` configured only from `lib/htmlPolicy.js` (`lib/sanitizeHtml.js:31-32,128-177`), allowlist tags `lib/htmlPolicy.js:28-36`, drop-with-content list `:41-45`, never-list `:49-56`. Client: `public/js/safe-html.js` uses `DOMParser` + `createElement` only (no `innerHTML`/`outerHTML`/`insertAdjacentHTML` in the file; the only `srcdoc` hit is the never-allowed list). Whole-file enumerated paths (`page-layout.js`, `page-cms.js`, `banners.js`, `inline-edit.js`) have zero assigning sinks; `addMessageBubble` escapes then renders through `MASafeHtml.render` (`public/js/transitions.js:3772-3796`); `openHtmlSlide` builds with `createElement`/`textContent` (`:1171-1226`). `pmo` write is 403 under Phase 11 (PD-7), so the real-lane author is a second admin. Tests green on HEAD: `xss-sanitization` 6/6, `safe-html-policy` 8/8, `client-render-paths` 23/23, `resanitize-migration` 8/8. Browser: `evidence/rerun-after-drift-fix/p13-enforce.log` storedXss x real/dev/demo-open `violations=0 canaryHits=0`. |
| 2 | SC2. App pages are served with `script-src 'self' 'wasm-unsafe-eval'` only, inline blocks externalised, after a report-only rollout with zero violations; demo and IL walks pass enforced | VERIFIED (one deliberate literal deviation, see W-2; documented eval-class exception, see item 6) | `lib/csp.js:45` STRICT_SCRIPT_SRC; default mode is `enforce` (`:71`), unknown values fail closed (`:79-85`), header built per request from the egress state (`server.js:228-233`). Inline-free tree: my greps over `public/**/*.html` (excl. vendor/uploads) found zero inline `<script>`, zero `on*=` handlers, zero `javascript:` URLs, zero `srcdoc`; no `javascript:` string literal assigns in `public/js` (only comments and the scheme refusal). `csp-strict-gate` 9/9 and `csp-policy` 10/10 on HEAD. Rollout history retained (`evidence/ro-*.log` then `enf-*.log`); final enforce run 890 PASS / 0 FAIL, EXIT=0; `ilWalk@real violations=0 endpoint=0 inpage=0`, `demoWalk@dev` and `@demo-open` the same. `frame-ancestors 'self'` (PRD literal was `'none'`): see human item 1. |
| 3 | SC3. An uploaded HTML slide runs sandboxed without portal-origin access; non-allowlisted types and over-quota uploads are refused | VERIFIED (and re-proven on the Phase 14 deal-store route) | `lib/slideUpload.js:25-27` SLIDE_SANDBOX_CSP is the PRD string verbatim; allowlist table `:56-64` (html/htm/pdf/png/jpg/jpeg/webp; svg and everything else 415); extension AND declared type AND magic bytes, 10 MB, quota, fixed bodies (`checkUpload` `:345-386`); `openHtmlSlide` frames with `sandbox="allow-scripts"` and no `allow-same-origin` (`transitions.js:1218`). Demo/dev: dedicated mount before the terminal `.html` middleware (`server.js:570`, now inside `if (!dbFiles.IS_REAL_MODE)`). Real mode (Phase 14): the slide is served only by `GET /api/files/slides/:file` (`server.js:9656`), which sets `SLIDE_SANDBOX_CSP`, `nosniff`, `no-store`, `CORP same-origin` (`:9559-9640`, `db/dealFiles.js:431-437`). Phase 14's own browser run of the Phase 13 scenario on the new route: `.planning/phases/14-.../evidence/14-04/p13-slide-sandbox-real.log` 44 PASS / 0 FAIL (framed + top-level probes `blocked:*`, origin `"null"`, canary zero hits, iframe navigation carried the session cookie and got exactly SLIDE_SANDBOX_CSP). `slide-upload-safety` 15 pass / 1 skip (the win32-only live row) on HEAD. |
| 4 | SC4. In real mode no request leaves the host for Gemini, Hugging Face, YouTube or Google Fonts until an admin enables it; dead AI-training upload path gone outside demo | VERIFIED | `lib/egress.js:30-35` real mode defaults every channel off; per-request CSP carries no https origin with defaults (`csp-policy` row "real-mode defaults: no header carries an https: token ... W-6" passes); all three Gemini `fetch` sites in `aiService.js` sit behind `egressAllowsGemini()` (`:26,333,500`) and the routes answer `{ egressDisabled: 'gemini' }` (`server.js:2937,4395`); HF/YouTube are gated client-side with fail-closed `egress` reads (`transitions.js:3264-3282,4204`, `employee.js:1686-1687,1815`). Fonts vendored: `public/vendor/fonts/` (Inter, Outfit woff2 + OFL); the only CDN-string hit outside vendor is a gated YouTube thumbnail builder in `employee.js`. `/api/rag/upload` is a pre-gate 404 in real mode via `UNMOUNTED_API_ROUTES` (`server.js:1179-1189`, survived the Phase 14 rewrite). Browser: `egress@real requests=278 thirdPartyAttempts=0 violations=0`; toggle flips next response. `egress-client` 21/21 on HEAD. |
| 5 | SC5. API responses are `no-store`; logout clears client caches/storage; pages no longer wipe legitimate caches | VERIFIED (PRD acceptance 5 literal wording on localStorage is a human decision, item 2) | no-store middleware precedes every parser and the csp-report limiter (`server.js:326-333`, then `:355`, parser `:405`); `Clear-Site-Data: "cache", "storage"` on logout and on ending the current session (`:1614`, `:1825`); `MAClientStorage.clearOnLogout` clears sessionStorage, every localStorage key except `employeeLanguage`, all Cache Storage and worker registrations, restoring the language key even on request failure (`public/js/client-storage.js:119-146`); grep over `public/` finds no `caches.delete/keys` or worker registration outside `client-storage.js` and the stub; `public/sw.js` is a no-fetch self-unregistering stub; `public/manifest.json` is gone and unreferenced. `caching-safe07` 25/25 on HEAD (now also asserts 413 + no-store after the 2 MiB limit change). Browser: ten loads keep `transformers-cache`; after logout `caches.keys()` = `[]`, sessionStorage empty, language kept. |
| 6 | PRD acceptance 6. Suite green and unchanged for Phase 9/10/11 contracts; soak unchanged; demo showcase unchanged | ? UNCERTAIN (WARNING) | Node suites: gate x20 `GATE PASS runs=20` (1,727/run), soak PASS, perf budgets held, Phase 9 walks 350/0 and 18/0, full unit suite on the 7-plan Phase 14 union 1855 / 1851 pass / 0 fail / 4 skip (reported by the orchestrator, not re-run by me). Browser Phase 10 runner: 689 PASS / 6 FAIL at d25bcfc; G-3 (the 6 FAIL, product defect in `loadEgressPanel`) is fixed in code (`public/js/admin.js:3164-3185`, identity-gated, fail-closed) and re-proven for exactly the two failing scenarios only (`evidence/gap-closure-g3-egress-panel/`). No full single-tree Phase 10 run exists after G-3 or after Phase 14. Not FAILED (no failing evidence), not VERIFIED (not exercised as a whole). See human item 5. |

**Score:** 5/6 truths verified, 0 failed, 1 uncertain, 0 present-but-behavior-unverified.

### Locked decisions (CONTEXT.md) honoured

CONTEXT lists D-13-01..07 as prose, so the automated decision-coverage gate answered `could-not-parse` (reported as "not evaluated"). I checked each by hand against code:

| Decision | Honoured | Where |
|----------|----------|-------|
| D-13-01 vendored `sanitize-html`, same `{ sanitizeHtml }` export, idempotent, non-string `''`, ordered idempotent migration | Yes | `lib/sanitizeHtml.js:192-219`, `validators/index.js:21,238`, `db/migrations/deal/002-resanitize-html.js`, `resanitize-migration` 8/8; loads without `require(esm)` (my `node --no-experimental-require-module` probe exited 0) |
| D-13-02 DOM-building client renderer + static-scan gate | Yes | `public/js/safe-html.js`, `test/client-render-paths.test.js` (23/23 incl. negative controls) |
| D-13-03 strict CSP, externalised inline code, report-only then enforce, `/api/csp-report` + admin list, `CSP_MODE=report-only` rollback | Yes, except literal `frame-ancestors 'none'` (PRD addendum records `'self'`) | `lib/csp.js`, `server.js:3342-3388`, DEPLOYMENT.md:629-655 |
| D-13-04 slide allowlist, 10 MB / 100 MB, sandbox CSP + iframe sandbox | Yes | see truth 3 |
| D-13-05 admin `egress` setting, vendored fonts, RAG upload unmounted outside demo, effective next request | Yes | see truth 4; `server.js:3286-3337` admin-only (`/api/admin` prefix), audited |
| D-13-06 no-store, Clear-Site-Data + storage clearing, wipe removed, one guarded legacy clean-up, sw stub, manifest removed | Yes (localStorage marker wording: human item 2) | see truth 5 |
| D-13-07 Playwright XSS/egress proofs + >= 200-vector corpus | Yes | `scripts/uat/phase13-xss.js`, 313-vector `test/fixtures/xss-corpus.json`, 890/0 runs |

### Required Artifacts (three levels)

| Artifact | Expected | Exists | Substantive | Wired | Status |
|----------|----------|--------|-------------|-------|--------|
| `lib/sanitizeHtml.js` | parser wrapper, fixed-point idempotency, depth cap | yes (219 lines) | yes, behaviourally probed | `validators/index.js:21` -> `htmlField` -> write gate | VERIFIED |
| `lib/htmlPolicy.js` | single allowlist table, deep-frozen | yes (127) | yes | required by sanitizer; client parity test passes | VERIFIED |
| `public/js/safe-html.js` | DOMParser + createElement renderer | yes (294) | yes, no string sinks | loaded first on pages; consumed by 10 client files | VERIFIED |
| `lib/csp.js` | strict/legacy builder, CSP_MODE | yes (124) | yes | `server.js:228-233` per request | VERIFIED |
| `lib/cspReports.js` + `/api/csp-report`, `/api/admin/csp-violations` | bounded store, limiter | yes (315) | yes | `server.js:355-362,3353-3388` | VERIFIED |
| `lib/egress.js` | mode defaults, cached reader | yes (94) | yes | CSP middleware, `aiService.setEgressCheck`, routes | VERIFIED |
| `lib/slideUpload.js` | allowlist, quota, sandbox CSP | yes (565) | yes | `server.js:3774`, mount `:570`, `db/dealFiles.js:41` | VERIFIED |
| `public/js/client-storage.js` | logout clear, legacy clean-up | yes (206) | yes | loaded by login/change-password/transitions paths | VERIFIED |
| `public/sw.js` stub; `public/manifest.json` removed | self-unregistering | yes / absent | yes | n/a | VERIFIED |
| `public/js/pages/*`, `public/js/overview-deck/*` | externalised inline code | yes | yes | referenced at former positions, `csp-strict-gate` | VERIFIED |
| `public/vendor/fonts/*` | vendored woff2 + OFL | yes | yes | local `@font-face` | VERIFIED |
| `test/fixtures/xss-corpus.json`, `scripts/uat/phase13-*` | corpus and runner | yes | yes | consumed by tests / evidence logs | VERIFIED |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `validators/index.js htmlField()` | `lib/sanitizeHtml.js` | unchanged `require` (`:21`), applied `:238` | WIRED |
| `lib/sanitizeHtml.js` | `lib/htmlPolicy.js` | `require('./htmlPolicy')` (`:32`); no duplicate tables | WIRED |
| `public/js/page-layout.js` | `MASafeHtml.render` | richtext + legacy body | WIRED |
| `server.js` security-headers middleware | `lib/csp.js headersFor` | `server.js:232` with `egress.current()` | WIRED |
| `server.js` no-store middleware | every `/api` response | before parsers (`:326-333` < `:405`) | WIRED |
| `/api/slides/upload` | `slideUpload.checkUpload` + sandbox mount / deal-store route | `server.js:3791-3794`, `:570`, `:9625` | WIRED |
| `/api/ai/insight`, RAG, aiService | `egress.allows('gemini')` | `server.js:2937,4395`, `aiService.js:26,333,500` | WIRED |
| logout link / change-password | `MAClientStorage.clearOnLogout` | `caching-safe07` static rows pass | WIRED |
| `admin.js loadEgressPanel` | `/api/admin/egress` | only after `maAccessReady` resolves an admin | WIRED (G-3 closed) |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|----------|------|--------|-----------|--------|
| CMS page body / richtext | stored HTML string | `POST /api/pages` -> `htmlField` -> sanitizer -> store -> `GET /api/pages` -> `MASafeHtml.render` | yes (tracer test through the real route) | FLOWING |
| External-services panel | egress snapshot | `GET /api/admin/egress` -> `lib/egress` -> runtime.db | yes, request issued only for admin | FLOWING |
| CSP header | effective egress | runtime.db via `PRAGMA data_version` cache | yes (cross-process toggle test) | FLOWING |

### Behavioral Spot-Checks (mine, on HEAD 69d4c02)

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Sanitizer neutralises R1-03 + 12 more vectors, idempotent, non-string -> `''` | `node -e` over `lib/sanitizeHtml.js` (16 inputs) | all inert; `idem` on every row; e.g. `<img src="x"onerror=…>` -> `<img src="x" />`, `jav&#x61;script:` and `java\tscript:` -> href dropped, `rel="noopener noreferrer"` forced | PASS |
| Vendored parser tree loads without `require(esm)` | `node --no-experimental-require-module -e "require('sanitize-html')"` | exit 0 | PASS |
| `csp-strict-gate`, `csp-policy`, `client-render-paths`, `resanitize-migration`, `safe-html-policy`, `csp-report`, `xss-sanitization`, `egress-client`, `caching-safe07`, `slide-upload-safety` (one `node --test` per file) | targeted | 9/9, 10/10, 23/23, 8/8, 8/8, 16/16, 6/6, 21/21, 25/25, 15 pass + 1 win32-only skip; 0 fail | PASS |

I did not run the full suite, soak, perf or any browser (instruction). Browser verdicts above are read from the logs on disk and cross-checked against the code they exercised.

### Phase 14 regression review (d25bcfc..HEAD, Phase 13 controls only)

Phase 14 changed `server.js` (+776/-345 net), `lib/slideUpload.js`, `lib/requestPath.js`, and four Phase 13 test/scenario files. I judged only whether a Phase 13 acceptance item regressed. None did.

| Phase 14 change | Phase 13 item touched | Finding |
|-----------------|-----------------------|---------|
| `/uploads/slides` mount moved under `if (!dbFiles.IS_REAL_MODE)` (`server.js:~553-590`), real-mode slides to `/api/files/slides/:file` (`:9656`) | SC3 / acceptance 3 | Sandbox CSP + nosniff + no-store retained (`:9625`, `db/dealFiles.js:436`); browser-proven by 14-04 log. No regression. |
| Body limit 50 MB -> 2 MiB, urlencoded parser removed, large-body parse after auth (`server.js:405-425`) | SC5 / `/api` no-store; csp-report 4 KB bound | no-store still precedes parsers (test pins it); 413 now fixed body and still `no-store` (`caching-safe07` row strengthened to assert 413). csp-report limiter and 4 KB route parser intact (`:355`, `:3353`). Test edits are adaptations, not weakened assertions. |
| `UNMOUNTED_API_ROUTES` table replaces the single rag/upload rule (`server.js:1179`) | SC4 dead RAG path | `/api/rag/upload` `realOnly: true` retained; `Cache-Control: no-store` added to the 404. |
| Static guard before the no-store middleware (`server.js:316`) | SC5 | Only `/sent_emails` and `/uploads` spellings in real mode; `/api` canonical forms unaffected; CSP middleware (`:231`) already ran. |
| `lib/slideUpload.js` media quota + reserved-device-name rule | SAFE-03 sibling | Additive; refusal bodies unchanged for type/size. |
| `admin.js` custom-lane gating, Portable card removal | SAFE-06 panel | `loadEgressPanel` gate intact (`:3164-3185`). |
| `db/dealFiles.js` communications served with `sandbox; default-src 'none'` | SAFE-02 | Stricter than the app CSP. |
| Phase 13 scenario edits (`caching.js`, `review-remediation.js`, `slide-sandbox.js`, `phase13-xss.js`) | proof tooling | Allow-list is exactly one key with value `'1'` and has a negative control; demo-open token-without-cookie matches CR3-02; real-lane slide scenario keeps every probe and adds cookie/CSP asserts. No check was loosened beyond W-3. |

## Requirements Coverage

Every ID in plan frontmatter is accounted for in REQUIREMENTS.md; no orphans (SAFE-04/05/08 are mapped to Phase 14 in the traceability table, and no Phase 13 plan claims them).

| Requirement | Source plans | Status | Evidence |
|-------------|--------------|--------|----------|
| SAFE-01 allowlist parser, inert payloads on enumerated paths | 13-01, 13-05, 13-06, 13-09, 13-11, 13-12..14 | SATISFIED | truth 1 |
| SAFE-02 strict `script-src`, no inline/eval/nonce, report-only rollout, real-browser proof | 13-07, 13-10, 13-11, 13-12..14 | SATISFIED (W-2 literal; eval-class report exception documented) | truth 2 |
| SAFE-03 sandboxed HTML slides, type allowlist, quota | 13-03, 13-12..14 | SATISFIED | truth 3 |
| SAFE-06 no third-party egress by default in real mode, fonts vendored, dead upload path removed | 13-02, 13-08, 13-12..14 | SATISFIED | truth 4 |
| SAFE-07 `no-store`, logout clears, no per-load wipe | 13-04, 13-12..14 | SATISFIED (marker wording: item 2) | truth 5 |

Bookkeeping, not product: `.planning/REQUIREMENTS.md` still shows SAFE-01/02/03/06/07 as `[ ]` / "Pending" (lines 59-61, 64-65, 192-194, 197-198), and ROADMAP Phase 13 and `13-14-PLAN.md` are unchecked (`ROADMAP.md:55,262`). They should be flipped when the orchestrator closes the phase.

## Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| Phase 13 source files (lib, public/js, db migration, sw.js) | n/a | `TBD`/`FIXME`/`XXX`/`TODO`/`HACK`/`PLACEHOLDER` | none found | Debt-marker gate clear |
| `server.js` | 209-213 | stale comment says the CSP keeps `'unsafe-inline'/'unsafe-eval'` (the opposite of the shipped policy) | Info (IN-01, still open) | Misleads a security reader; comment-only fix |
| `test/csp-policy.test.js` | 230-233 | conditional `t.skip` "slides mount not yet sandboxed (plan 13-03 not merged)" inside a PD-37 test | Warning (test hygiene) | Would skip silently instead of failing if the sandbox header regressed; the same fact is hard-asserted in `slide-upload-safety` (a), and the row ran live (0 skipped) on HEAD |
| `lib/sanitizeHtml.js` | 70-111 | `<p><li>` alternation counts as depth 0 (WR-01) | Low (open, dispositioned) | Parse-cost bound only; `HTML_MAX = 20000` bounds every leaf; not an execution vector |
| `test/sanitize-html.test.js` | WR-A06 block | wall-clock `< 100 ms` assertions flake under load (WR-05) | Low (open) | CI flake risk; structural assertions already present |
| `server.js`, `lib/requestPath.js` | n/a | Windows device-name guard (WR-02) | Low (open) | Phase 14 added the media-name half (`lib/slideUpload.js` MEDIA_STORED_NAME_RE); public-tree GET path guard still open; unreproduced on macOS |

Review ledger: 13-REVIEW.md reports 0 critical / 0 high / 0 medium, 5 low, 6 info, all dispositioned `open` with owners in 13-REVIEW-DISPOSITION.md. I re-verified the shape of each prior HIGH/MEDIUM closure that touches the phase goal (CR-A01 slide path, WR-A01 csp-report bound, CR-B01 `playbookLink`, WR-B01, CR3-02/03/04) against the code paths cited above and found them present.

## Test Quality Audit (verifier-phase-gates)

| Test file | Linked req | Active | Skipped | Circular | Assertion level | Verdict |
|-----------|-----------|--------|---------|----------|-----------------|---------|
| `test/sanitize-html.test.js`, `xss-sanitization`, `xss-chain` | SAFE-01 | yes | 0 | no (corpus is a committed fixture, expectations are structural) | Behavioral (parse + idempotency) | OK |
| `test/safe-html-policy.test.js`, `client-render-paths.test.js` | SAFE-01 | 8, 23 | 0 | no | Behavioral + negative controls | OK |
| `test/csp-policy.test.js`, `csp-report`, `csp-strict-gate`, `csp-inline-free-*` | SAFE-02 | 10, 16, 9, ... | 1 conditional (above) | no | Value-level header strings | OK, one warning |
| `test/slide-upload-safety.test.js` | SAFE-03 | 15 | 1 (win32-only, simulated rows (i),(j) cover it) | no | Behavioral through real routes | OK |
| `test/egress-*.test.js` | SAFE-06 | 21+ | 0 | no | Behavioral (incl. zero outbound fetch) | OK |
| `test/caching-safe07.test.js` | SAFE-07 | 25 | 0 | no | Behavioral across the status matrix | OK |

Disabled tests on requirements: 0 blockers. Circular patterns: 0.

## Open Items Classified (nothing hidden behind a PASS)

| Item | Classification | Why |
|------|----------------|-----|
| G-1 `ma.legacyCleanup.v1` in localStorage after logout (now W-3) | HUMAN DECISION (WARNING) | Harness allows exactly that key and value; product behaviour is PRD-sanctioned (D-13-06 c) but conflicts with acceptance-5 wording. No user data survives. |
| G-2 demo-open endpoint read 403 | CLOSED | Runner sent cookie and token; CR3-02 correctly lets the session win. Fix is in the runner (`scripts/uat/phase13-xss.js:583-593`); 890/0. |
| G-3 non-admin `/admin.html` 403 | CLOSED (product defect fixed) | `public/js/admin.js:3164-3185`; RED/GREEN `e8e47f6`/`0d40675`; re-proven for the two failing runner scenarios. |
| G-4 evidence size | HUMAN DECISION, non-product | 2,300 KB vs 1,500 KB; the plan's own `du -sk` verify clause fails. |
| W-2 `frame-ancestors 'self'` | HUMAN CONFIRMATION | Justified by first-party framing (`public/overview.html:63`); PRD addendum records it; still a literal deviation. |
| SC-10 v2.1.0 public "Latest" | HUMAN DECISION, non-Phase-13 code | Release process. |
| Phase 10 runner not re-run as a whole | WARNING (uncertain, not failed) | See truth 6. |
| Threaded Transformers / eval-class reports | LOW documented residual | Rollback documented in DEPLOYMENT.md. |
| SC-11/12/13 | NON-BLOCKING | Release-tooling and archived-deal concerns outside the phase goal; `threats_open: 0`. |

## Gaps Summary

No gaps block the phase goal and no must-have is FAILED. The code contains every control the goal needs, wired end to end, and the controls survived the Phase 14 merges on the points I could check statically and with ten targeted test files. The phase cannot be called `passed` for these reasons only:

1. Four decisions belong to the user: W-2, W-3, G-4, SC-10.
2. PRD acceptance 6 has no whole-run browser attestation on the final merged tree. This is an evidence-freshness gap, not a code defect, and is a good fit for the Phase 14 close-out runs.
3. One low documented residual (threaded Transformers under the strict policy) is unexercised by design.

If the user accepts W-2 and W-3 as written, waives or resolves G-4 and SC-10, and a Phase 10 + Phase 13 runner pass is recorded on the Phase 14 final tree, the phase becomes `passed` with no code change.

---

_Verified: 2026-10-12_
_Verifier: Claude (gsd-verifier)_
