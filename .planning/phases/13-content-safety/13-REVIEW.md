---
phase: 13-content-safety
reviewed: 2026-10-12T00:00:00Z
depth: standard
review_type: final-state re-review (diff 2b5a7e4..HEAD d25bcfc = v3.0.0-rc.1 + 1 docs commit)
files_reviewed: 62
files_reviewed_list:
  - .gitattributes
  - .github/workflows/release-smoke.yml
  - .gitignore
  - DEPLOYMENT.md
  - RELEASE-NOTES-v3.0.0-rc.1.md
  - aiService.js
  - db/migrations/deal/002-resanitize-html.js
  - lib/csp.js
  - lib/cspReports.js
  - lib/requestPath.js
  - lib/sanitizeHtml.js
  - lib/slideUpload.js
  - package.json
  - public/js/account-menu.js
  - public/js/admin.js
  - public/js/client-storage.js
  - public/js/dashboard.js
  - public/js/employee.js
  - public/js/login.js
  - public/js/pages/overview-1.js
  - public/js/pmo.js
  - public/js/transitions.js
  - public/login.html
  - scripts/build-release.sh
  - scripts/perf/migration-002-timing.js
  - scripts/uat/phase13-scenarios/_shared.js
  - scripts/uat/phase13-scenarios/caching.js
  - scripts/uat/phase13-scenarios/client-corpus.js
  - scripts/uat/phase13-scenarios/csp-walks.js
  - scripts/uat/phase13-scenarios/egress.js
  - scripts/uat/phase13-scenarios/review-remediation.js
  - scripts/uat/phase13-scenarios/slide-sandbox.js
  - scripts/uat/phase13-scenarios/stored-xss.js
  - scripts/uat/phase13-xss.js
  - server.js
  - test/admin-token-bridge.test.js
  - test/busy-503-contract.test.js
  - test/caching-safe07.test.js
  - test/client-authz-hiding.test.js
  - test/client-render-paths.test.js
  - test/csp-inline-free-decks.test.js
  - test/csp-inline-free-pages.test.js
  - test/csp-policy.test.js
  - test/csp-report.test.js
  - test/csp-strict-gate.test.js
  - test/deal-lifecycle.test.js
  - test/deal-membership-control-plane.test.js
  - test/egress-client.test.js
  - test/egress-settings.test.js
  - test/helpers/egress-server.js
  - test/media-upload-safety.test.js
  - test/no-developer-paths.test.js
  - test/overview-relay-origin.test.js
  - test/resanitize-migration.test.js
  - test/safe-html-policy.test.js
  - test/sanitize-html.test.js
  - test/slide-upload-safety.test.js
  - test/url-field-safety.test.js
  - validators/cms.js
  - validators/index.js
  - validators/settings.js
  - validators/workstream.js
findings:
  critical: 0
  high: 0
  medium: 0
  low: 5
  info: 6
  warning: 5   # contract key: Low findings are reported as warnings
  total: 11
status: issues_found
---

# Phase 13: Code Review Report — final state (v3.0.0-rc.1 + docs)

**Reviewed:** 2026-10-12
**Depth:** standard (changed hunks of the five large files via `git diff 2b5a7e4..HEAD` plus surrounding context; every small file read whole; static reading only — no suite, server, browser or Docker run; two sub-second `node -e` probes of `lib/sanitizeHtml.js` for WR-01)
**Files reviewed:** 62
**Status:** issues_found (no Critical, High or Medium; 5 Low, 6 Info)

## Summary

The implementation holds up. I went in expecting to find a regression behind the fixer claims and did not: every prior HIGH and MEDIUM
finding is closed in code, the F-1 deal-membership hole is closed at one mount-level rule that cannot be skipped by any registered route,
the browser break-glass bridge is gone from `public/`, and session identity beats the `X-Admin-Token` header at both the `/api` gate and
the inline `isAdminRequest()` re-checks. The remaining findings are residuals around the edges the fixes drew: a depth cap that is weaker
than its comment claims, a Windows-alias guard that omits reserved device names, cacheable non-`/api` static responses that can hold MNPI,
and a few documentation/test-reliability items.

Nothing found would, on its own, let a non-member read or write another deal's data, let attacker-controlled markup execute under the
shipped enforcing CSP, or ship a secret / `data/real` / local-only file in a release bundle.

### Prior HIGH / MEDIUM findings — verified against the shipped code

| Finding (source) | Verdict | Evidence |
|---|---|---|
| CR-A01 HIGH — slide mount bypass via Windows spellings (13-REVIEW part A) | CLOSED | Structural: default dir outside `public/` `lib/slideUpload.js:79-92`; mount serves only `^[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$` + allowlisted ext `lib/slideUpload.js:107-124`, wired at `server.js:484-491`, terminal 404 `:508`; first middleware refuses `\`, NUL, trailing `.`/space, `:`/`~` outside `/api` `server.js:131-143` + `lib/requestPath.js:89-102`. Residual: WR-02 (device names). |
| WR-A01 MEDIUM — csp-report 4 KB bound defeated by 50 MB global parsers | CLOSED | limiter runs before parsers `server.js:341-348`; global `express.json`/`urlencoded` skip the canonical path via `type:` `server.js:349-358`; route parser `application/csp-report`/`reports+json` at 4 KB `server.js:3209-3213`. Equivalence of the `type` functions with body-parser's default confirmed (`req.is('application/json')` / urlencoded). |
| CR-B01 HIGH — pmo-writable `modules.playbookLink` raw into `href` | CLOSED | `renderActionModules` is DOM-built, link via `setAttribute('href', safeHref(..) \|\| '/playbook.html')` `public/js/dashboard.js:459-535`; write-side `urlField` `validators/index.js:126-135`, applied at `validators/workstream.js:413`, `validators/cms.js:73` and the four menu/landing/bookmark/CTA fields, `validators/settings.js` welcomeVideoUrl*. |
| WR-B01 MEDIUM — "End this session" bypassed sign-out clearing | CLOSED | `public/js/account-menu.js:274-299` snapshots the language key, then `clearOnLogout()` then leaves; server sets `Clear-Site-Data` only on `endedCurrent` `server.js:1659`. |
| WR-B02 MEDIUM — render-path gate false passes | CLOSED (judged by reading) | Sink list extended (`setHTMLUnsafe`, `createContextualFragment`, `.srcdoc`, `parseFromString`, `importNode`/`adoptNode`, `insertAdjacentElement`), render-kind entries need the literal `MASafeHtml.render(`/`toFragment(` call, plus negative controls (`test/client-render-paths.test.js`, `test/safe-html-policy.test.js`). |
| WR-A04 LOW — sessionless logout wiped storage | CLOSED | `if (token) res.setHeader('Clear-Site-Data', …)` `server.js:1454`. |
| WR-A05/A06/A07, IN-A01..04, WR-A02/A03, WR-B03/B04/B06, IN-B02/B04 | CLOSED (A06 with a weaker-than-claimed cap, see WR-01; A03 with a documented residual, see WR-04) | `db/migrations/deal/002-resanitize-html.js:158-166`; `lib/sanitizeHtml.js:55-114,196-200`; `lib/cspReports.js:133-199`; `lib/slideUpload.js:139-183`; `public/js/pages/overview-1.js:14-25`; `public/js/transitions.js:2778-2790`, `:1911-1916`. |
| WR-B05 (class redress) | ACCEPTED residual, documented | `DEPLOYMENT.md` "Authored content may use the portal's own CSS class names". Not re-reported. |
| F-1 HIGH (milestone review) — non-member hrbp reads/rewrites another deal's grants | CLOSED | `app.use('/api/deals/:id', …)` `server.js:2227-2232`, registered after the only static siblings (`wizard/basics` `:2078`, `select` `:2178`, `GET /api/deals` `:2201`) and before every `:id` handler (`:2240, 2272, 2370, 2396, 2448`); admin passes via `isDealMember`'s admin rule `db/controlStore.js:235-241`; byte-identical `404 Deal not found.`. No `/api/deals/*` route is registered before the mount (grep of all `app.*('/api/deals…` sites). `:id` values reaching disk are validated by `DEAL_ID_RE` first (`db/dbFiles.js:147,204`). |
| CR3-02 MEDIUM — persisted `admin_token` bridge | CLOSED | Zero hits for `admin_token` / `X-Admin-Token` / token prompt anywhere under `public/` (excl. vendor); fetch wrapper `public/js/transitions.js:42-85,1081-1085`; server: session resolved first, token only when no live session `server.js:1105-1128`; same precedence in `isAdminRequest()` `server.js:1221-1231`; the only two `req.get('X-Admin-Token')` reads in the file are those two. |
| CR3-03 LOW — stale browser state at sign-in | CLOSED | `clearForNewSession()` `public/js/client-storage.js:152-160`, called before the redirect `public/js/login.js:136-143`, script ordered in `public/login.html:49`. |
| CR3-04 LOW — AI plan via `innerHTML` | CLOSED | `renderMarkdownPlan` `public/js/dashboard.js:1183-1240`: no string sink, fail-closed when `MASafeHtml` is missing, styles re-applied from a constant table. |
| T-13-13 MEDIUM — egress change without audit under DEMO_OPEN + token | CLOSED | `server.js:3146-3201`: attributed `admin-token` actor, audit first then write, compensating `egress-settings-change-failed`. `EGRESS_KINDS` is exported by `lib/egress.js:94` (checked, since that file is outside the diff). |
| Media upload hole (`POST /api/media` any extension into public root) | CLOSED | `checkMediaUpload` before any fs call `server.js:3818-3830`, `lib/slideUpload.js:403-461`; delete contained by `resolveMediaFile` `:463-482`. Legacy files already in `public/uploads/` are an operator audit item (documented). |
| N-03 — developer path in demo data / AI template | CLOSED for shipped bytes | `aiService.js:312-314`; `grep -a` of `data/demo.db` and `data/control.db` finds no `/Users/` or account name. Residual in tracked files: IN-04. |

---

## Warnings

### WR-01: Nesting cap in `sanitizeHtml` is not the bound its comment and tests claim (`<p><li>` alternation counts as depth 0)

**Severity:** Low
**File:** `lib/sanitizeHtml.js:65-114` (`NON_NESTING_TAGS`, `nestingEstimate`), `:196-200`; pinned by `test/sanitize-html.test.js` (WR-A06 block)
**Issue:** The WR-A06 fix excludes `p li dt dd tr td th option optgroup rb rt rtc rp thead tbody tfoot` from the depth estimate on the
claim that they "cannot build depth in the parser either". htmlparser2's `openImpliesClose` only closes when the *current top of stack*
is in the implied set, so any interleaving defeats it: `<p><li><p><li>…` nests every element. Measured on the committed code:

```
'<p><li>'.repeat(2800)  len=19 600  nestingEstimate=0  -> parsed, real depth 5 600, depthFallbacks 0
'<p><li>'.repeat(7000)  len=49 000  nestingEstimate=0  -> parsed, real depth 14 000, 39 ms
'<b>'.repeat(7000)                  estimate=7000      -> escaped fallback, 1 ms
```

So the cap is bypassed by a two-tag shape, and the same nesting that is refused as `<b>` is accepted as `<p><li>`. Today this is only
latent: `validators/cms.js` `HTML_MAX = 20000` bounds every leaf (the `<p><li>` worst case at that size measured 16 ms), and the new test
`WR-A06 … exactly HTML_MAX` only feeds `<b>`/`<div>`, never the shape that evades the estimator; `est('<p>a'.repeat(5000)) === 0` is
pinned as intended behaviour but alternation is never exercised. If `HTML_MAX` is raised (the exact scenario the DEPLOYMENT.md text warns
about) or a code path feeds the sanitizer an un-capped string, the superlinear parse cost WR-A06 set out to remove is back.
**Fix:** make the estimator mimic the parser instead of whitelisting names: keep a small name stack, on an opening tag pop while the
top is in that tag's implied-close set (same table htmlparser2 uses), push unless void, on a closing tag pop to the nearest match; the
estimate is the stack's max length. Linear, still stops at `MAX_NESTING + 1`. Add `'<p><li>'.repeat(5000)` and
`'<td><b>'.repeat(5000)` to the tests as must-be-capped inputs.

### WR-02: The Windows path-alias guard does not cover reserved device names

**Severity:** Low (Windows hosts only; availability; not reproduced — macOS review host)
**File:** `lib/requestPath.js:89-102` (`windowsAmbiguousPath`), `lib/slideUpload.js:107` (`SLIDE_NAME_RE`), `server.js:131-143`
**Issue:** The guard exists to refuse "every spelling a Windows host resolves to a different file than the POSIX reading". It handles
`\`, NUL, trailing `.`/space, `:` and `~`, but not the reserved DOS device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`, with or
without an extension). `GET /uploads/slides/CON.html`, `/uploads/slides/NUL.png` and `/CON.html` all pass: the slide-name regex accepts
`CON.html` and the first middleware does not look at it (grep of `test/` and `lib/` finds no mention of device names). On Windows,
Win32 path normalisation maps `<dir>\CON.html` to the console device regardless of whether a file exists, so `send` would `stat`
and stream a device. The file name uploaded by an admin is safe (the stored name is `<ms>_<hex>_<name>`), so the exposure is the
unauthenticated GET path only: a request that can block on `CON`/`AUX`/`COM1` reads or return an empty `NUL` 200. The same applies to
the whole `public/` tree and predates Phase 13, but this fix is the one that claims to close the Windows-alias class, and the Windows
bundle is a shipped deliverable.
**Fix:** in `windowsAmbiguousPath` add, per decoded segment, `/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i` -> refuse (all
paths, including `/api`, since a static fallthrough is never reached for `/api` anyway). Add the three spellings to the existing
`slide-upload-safety (i)` Win32-simulated row, and extend the live Windows row (k) with `GET /uploads/slides/CON.html` expecting 404.

### WR-03: MNPI-bearing static responses outside `/api` are cacheable (`/sent_emails/*` stored, `/uploads/*` images `public` for 30 days)

**Severity:** Low
**File:** `server.js:392-396` (`sendHtml`), `:550-563` (static `setHeaders`), `:3257` / `:9267-9299` (sent-email writer)
**Issue:** D-13-06 puts `no-store` on every `/api` response; the only other responses that carry deal text are static:
- `public/sent_emails/<id>.html` is the rendered body of a real-deal communication (`compileHtmlEmail`), served with
  `Cache-Control: no-cache` (stored, revalidated).
- `public/uploads/<ms>_<name>.{png,jpg,jpeg,webp}` (the media library) matches the static handler's asset regex and is served
  `Cache-Control: public, max-age=2592000`. A PDF there gets Express's default `public, max-age=0` + ETag.

Consequences: on a shared workstation or plain-HTTP LAN host (where `Clear-Site-Data` is ignored, per DEPLOYMENT.md and the T-13-34
note) nothing clears the HTTP cache at sign-out, so the next person's browser still holds the previous user's email preview and media;
and a media item an admin *deletes* (`DELETE /api/media/:id`, e.g. a mistaken upload) keeps being served from browser and shared caches
for up to 30 days without revalidation. The release notes list "readable without a session" for these mounts but not this.
**Fix:** in the static `setHeaders`, branch on the path: for files under `/sent_emails/` and `/uploads/` (non-slides) set
`Cache-Control: private, no-store`; keep `public, max-age=…` only for `/js`, `/css`, `/vendor`, `/img`-style shipped assets. `sendHtml`
should set `no-store` when the served file is under `public/sent_emails/`. Add a row to `test/caching-safe07.test.js`.

### WR-04: Deleting a slide irreversibly removes a file whose reference check sees only one store

**Severity:** Low (documented residual; data-loss shape)
**File:** `server.js:3562-3571` (`DELETE /api/slides/:id`), `lib/slideUpload.js:168-183` (`removeUnreferencedUpload`)
**Issue:** The "no other record references this URL" test runs against `db.slides` of the request-bound store only, while the slide
directory is instance-wide. A slide URL pasted into a second deal's slide record (or held in a stashed legacy-project CMS bundle) is not
seen, and `fs.rmSync` is immediate and unrecoverable (the previous behaviour left the file). The fixer recorded this as deviation 7 and
DEPLOYMENT.md documents it; I verified the code matches that description and found no additional referrer shape (menus/pages/banners
reference slides only through slide records). Re-reported only because deletion is irreversible and the mitigation today is an operator
convention ("upload each deal's slides separately").
**Fix (cheap):** move instead of unlink — rename the file to `<slidesDir>/.trash/<name>` (outside the mount's name allowlist, ignored by
`libraryBytes` because of the dot) and let the existing boot sweep purge `.trash` entries older than N days. Quota is freed after the
purge; an accidental or cross-deal delete becomes recoverable.

### WR-05: Wall-clock `< 100 ms` assertions make CI flaky; five fix summaries record the same failure

**Severity:** Low (test reliability — in scope per the "flaky patterns" clause)
**File:** `test/sanitize-html.test.js` (WR-A06 block: `bestOf3Ms` bounds of 100 ms and 1000 ms); CI trigger `.github/workflows/test.yml` (`on: push, pull_request`, `node --test`, ubuntu + windows)
**Issue:** `WR-A06: 200 000 nested <b> / <div> … < 100 ms` is recorded as failing under load in the client-bridge (216 ms), deal-membership
(139.7 ms), demo-links, release and smoke-workflow summaries, each time "passes alone". `test.yml` runs the whole suite on shared GitHub
runners on every push, so this will turn builds red intermittently, and a team trained to re-run a red build is exactly how a real
regression of the cap slips through. The assertion that matters (the cap engages, output is inert, no parser pass) is already made
structurally by the `depthFallbacks` counter and the `!out.includes('<')` check.
**Fix:** keep the structural assertions; replace the millisecond bound with a generous ratio/ceiling (for example `< 2000 ms`, i.e. orders
of magnitude below the 36-50 s regression) or compare against a linear baseline measured in the same process.

---

## Info

### IN-01: Stale security comments now state the opposite of the shipped policy

**Files:** `server.js:209-213` ("The CSP keeps 'unsafe-inline'/'unsafe-eval' because the app relies on inline scripts…"),
`test/csp-strict-gate.test.js:33` ("public/doom/*.js are never-referenced saved HTML 404 pages… a Phase 14 clean-up" — the files were
deleted by `fa9974e`).
**Issue:** the header comment above the security-headers middleware is the first thing a reader of a security review sees and it is false
since plan 13-13 (default is the strict enforcing policy). **Fix:** replace with a two-line pointer to `lib/csp.js`.

### IN-02: The `CSP_MODE=report-only` rollback is not escalated in real-deal mode

**File:** `lib/csp.js:97-102` (`logBootMode`), `server.js:228`
**Issue:** the documented rollback silently re-enables `'unsafe-inline' 'unsafe-eval'` as the *enforced* policy. The only trace is one
`console.log` line at boot; `console.warn` is used only for an invalid value. On a real-deal host an operator who sets it "temporarily"
and forgets has a downgraded content-safety posture with no recurring signal (the mode is visible to admins only through
`GET /api/admin/csp-violations`). Operator-controlled and documented, hence Info. **Fix:** emit `console.warn('[security] …')` when
`mode === 'report-only' && dbFiles.IS_REAL_MODE`, and include `cspMode` in the readiness/`/healthz` payload so a supervisor can alert on it.

### IN-03: Slide `url` is the one stored URL field with no scheme rule; `admin-cms.js` has a bare `window.open` fallback

**Files:** `validators/cms.js:261` (`SlideUpsertSchema.url`: `z.string().trim().min(1).max(2000)`), `public/js/admin-cms.js:1136`
**Issue:** `openHtmlSlide` (`public/js/transitions.js:1171-1219`) is safe — it admits only http(s) and builds the overlay with
`createElement`/`textContent` — but the admin slide list falls back to `window.open(s.url, '_blank')` when `openHtmlSlide` is absent
(transitions.js is loaded on every page, so in practice never). With `javascript:` stored the fallback is a navigation sink; under the
enforcing CSP it is inert. Fixer C left this as a recorded open item. **Fix:** apply `urlField(2000)` to the slide url (every
committed and uploaded value, `/slides/…` and `/uploads/slides/…`, already satisfies it) and delete the `window.open` branch.

### IN-04: The developer's OS account name is still in tracked files of a public repository

**Files:** `db.json` (2 hits), `data/ma-portal.db` (1), 594 tracked files under `.planning/`, `scripts/export-session-state.sh:91`,
`scripts/smoke/README.md:60`
**Issue:** the N-03 fix scrubs what ships (`aiService.js`, `data/demo.db`) and `test/no-developer-paths.test.js` is scoped to shipped
source. The legacy `db.json` and `data/ma-portal.db` are export-ignored from the zips but remain in the public git tree and history.
No credential is involved. **Fix:** `git rm` the two legacy files (nothing reads them: `ragService.js:190` is guarded by `existsSync`,
`db/store.js` `DEFAULT_DB_PATH` is unused) and scrub the two script comments; history rewrite is a separate decision.

### IN-05: `package.json` scripts and workflow header describe files/states that do not exist in the shipped bundle

**Files:** `package.json` (`perf`, `smoke`, `soak`, `test:gate` -> `scripts/perf/`, `scripts/smoke/`, `scripts/soak.js`,
`scripts/test-gate.js`, all excluded by `.gitattributes` and `scripts/build-release.sh` `EXCLUDE_PATHS`),
`.github/workflows/release-smoke.yml:58-61`
**Issue:** in an unzipped bundle `npm run perf|smoke|soak|test:gate` fail with MODULE_NOT_FOUND (cosmetic, already noted in the release
SUMMARY). The workflow header still says "the PowerShell lane has never run anywhere yet" while `RELEASE-NOTES-v3.0.0-rc.1.md` cites run
38167098446 on `windows-latest`; the workflow file was not edited between the two, so the comment is simply stale.
**Fix:** drop or stub the four npm scripts in the release tree (or document them as repo-only); update the header after the first run.

### IN-06: Minor correctness notes on the new code (no action required to ship)

- `server.js:3177-3191`: the egress handler records `egress-settings-changed` even when the patch equals the current values
  (`before == after`); harmless audit noise, and the `{}` case is already refused.
- `lib/cspReports.js:213`: the foreign/first-party split uses the request's own `Host` header as the reference origin; an
  anonymous caller controls it, so "foreign" is advisory only — consistent with the accepted WR-A07 residual and the DEPLOYMENT.md
  "treat the list as advisory" text.
- `lib/slideUpload.js:130,185-206`: `*.tmp` upload temps are removed at boot only when older than an hour, but never counted toward
  quota — an attacker who can crash the process mid-write can leave at most one temp per upload, bounded by the 10 MB file cap.

---

## Checked and clean (areas with no finding)

- **Authorization / membership (a):** all 9 `/api/admin/*` and 5 `/api/deals/:id*` routes enumerated; admin-only via `ROLE_WRITE_POLICY`
  first row (`server.js:714`) and `gatePolicy.isAdminPath`, every deal-id-in-path or body route either under the F-1 mount, the admin
  prefix, or an inline `isDealMember` (`POST /api/deals/select`). `/api/auth/me` resolves its own session and never consults the token.
  Non-members get the same body as a missing deal; pmo/employee get the id-independent 403 (no oracle). `PUBLIC_API_PATHS` is
  exactly the five mount-relative paths, none shares a method with a gated handler.
- **Token bridge (c):** see table above. `test/admin-token-bridge.test.js` asserts the real HTTP behaviour (pmo cookie + valid token ->
  the same 403 and byte-identical body on `/api/admin/users`, `/api/admin/egress`, `/api/settings`; dead cookie + token -> 200), and its
  static rows would fail if the bridge came back. Not a tautology.
- **CSP / sinks (b):** `lib/csp.js` default `enforce`, unknown value fails closed, `report-uri` only; per-request header from the egress
  state; the slide mount is the only override and it sits before the terminal `.html` middleware; `frame-ancestors 'self'` +
  `X-Frame-Options: SAMEORIGIN`. Own greps of `public/js` for `href|src|action|poster` interpolations, `.href=`/`.src=` assignments,
  `setAttribute('href'…)`, `location =`, `url(${…})`: every remaining non-constant sink is behind `safeHref`/`safeLink`/`safeUrl`/
  `safeVdrUrl`, a validated 11-char YouTube id, or a static constant (`transitions.js:2141` is a catalog constant). `compileHtmlEmail`
  escapes all five caller-supplied fields.
- **Caching / sign-out (d):** `no-store` precedes every parser and covers 400/413/401/403/404/409/500/503 for `/api`; the `/API/…`
  guard now sets it too (`server.js:258-266`); logout and own-session end send `Clear-Site-Data` only with a cookie; client clearing
  is unconditional and restores the language key even when the request fails; `pageshow` persisted -> reload. Gap: WR-03 (non-`/api`).
- **Egress (e):** server-side enforcement unchanged and intact (route markers, `aiService` backstop, real-mode 404 for
  `/api/rag/upload`); admin-only + strict schema; audit-first with a compensating row; no non-self origin in any real-mode policy string;
  employee.js YouTube id now `^[\w-]{11}$` before it reaches an iframe `src`, thumbnail URL or CSS `url()`.
- **Migration `deal/002` (f):** only the three htmlField paths, writes only rows with a changed leaf, no invented `version`,
  idempotent by sanitizer fixed point, unparsable rows skipped, runs inside the runner's transaction (a throw leaves the file not-ready
  per `db/migrate.js`), row id now logged as an 8-hex digest and the file by name digest. `data/demo.db` carries no developer path.
- **Release tooling (g):** `scripts/build-release.sh` archives tracked files only (`git archive` of a clean HEAD, dirty/untracked tree
  refused), removes `.planning`, `.claude`, `.github`, `test`, `scripts/{uat,perf,smoke}`, legacy `db.json` / `data/ma-portal.db`,
  verifies the bundled Node byte-for-byte against nodejs.org, and fails on any `.db` other than `demo`/`control`, any `-wal`/`-shm`,
  any `sent_emails` file other than the one tracked demo email, any private-key header, `.env`/`.pem`/`id_rsa`. `.gitignore` covers
  `data/real/`, `data/*/`, `data/slides/`, `public/uploads/`. `.gitattributes` patterns are root-anchored and cannot hit
  `node_modules`. `release-smoke.yml`: `workflow_dispatch` only, single `contents: write` (documented reason), no checkout, token
  scoped to the two `gh` steps, inputs reach the shell only via `env:` with a character-set check, generated password masked and
  passed through `MA_BOOTSTRAP_PASSWORD`.
- **Sanitizer / validators:** `escapeAsText` rewrite is output-identical (only `& < >`, the fixed-point set); `urlField` regex
  `^(?:\/(?![/\\])|#|\?|https?:\/\/)` plus control-character refusal checked against `//host`, `/\host`, `/<TAB>/host`, `javascript:`,
  `data:`; `i18nOrString` key bound applied; `DATA_URL_HEADER_RE` is linear (every repetition starts at a literal `;`).
- **Tests judged for strength:** F-1 (`deal-membership-control-plane`) asserts byte-identity with the missing-deal response and no
  state/audit change and was shown red against the pre-fix server; `admin-token-bridge`, `url-field-safety` (runs the real
  `renderActionModules` + `safe-html.js` under vm with throwing sinks), `media-upload-safety`, `csp-report` (spy that no global parser
  read the body), `overview-relay-origin`, `csp-strict-gate` (negative control per rule). None found vacuous. Only the timing
  assertion in WR-05 is unreliable.

---

_Reviewed: 2026-10-12_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
