# Phase 13 / plan 13-14 - Phase 12 performance budgets re-measured on the final Phase 13 tree

Command (committed scripts, budgets unchanged): `node scripts/perf/run-all.js --assert` (= `npm run perf`: write-latency,
list-reads `--runs 3`, load-40 `--runs 3` each on a fresh deal, pack-isolation).
Log: `perf.log` (ends `PERF PASS` / `EXIT=0`). Migration timing: `migration-002-timing.log` (`EXIT=0`).

Tree: `d25bcfc` (= v3.0.0-rc.1 + 1 docs commit), the FINAL Phase 13 tree: strict CSP ENFORCING by default, per-request
CSP builder, `no-store` middleware before the parsers, Windows-spelling first middleware, `urlField` validators, media
allowlist, F-1 deal-membership mount on `/api/deals/:id*`, browser admin-token bridge removed. No product file, script,
threshold, mix, duration or client count was touched by this plan. This is the first and only perf run on this tree (nothing
was re-run to get a pass).

Host: darwin-arm64, 18 CPUs, Node v22.23.3, Chromium not involved. The orchestrator had stopped its own server; Docker
holds port 3000 (unrelated, untouched). Host load average (1 / 5 / 15 min) was 3.5 / 4.8 / 5.4 when the run started,
3.6 - 5.9 across load-40 (printed beside every load-40 run in `perf.log`) and 5.85 / 5.29 / 5.49 at the migration timing.
The Phase 12 quiet-host rule (1-minute load < 10) held for the whole run.

## Budget table (budget | Phase 12 final | Phase 13 run 1 | run 2 | run 3 | verdict)

| Budget | Phase 12 final (12-14 refresh) | Run 1 | Run 2 | Run 3 | Verdict |
|---|---|---|---|---|---|
| Write median <= 40 ms at 1k tasks / 5k RAID / 200 positions; exactly 1 audit row per create; 0 per reorder | raid 13.4 ms / task 5.0 ms median, 1.0 / 1.0 rows, reorder 0 rows | raid **13.7** ms (p95 15.7, max 16.1, n=21), task **5.2** ms (p95 5.6), audit rows per create **1.0** / **1.0**, reorder **0** rows (11.6 ms, order persisted) | (single measurement, n=21) | | **PASS** |
| 10 users x 3 list reads: p95 <= 300 ms, each of 3 runs | p95 115.2 / 108.4 / 103.5 ms | p95 **103.2** ms (p50 95.4) | p95 **104.1** ms (p50 96.2) | p95 **101.8** ms (p50 94.0) | **PASS** x3 |
| 40 clients, each run on a FRESH deal: event-loop p99 <= 100 ms, each of 3 runs | p99 93.9 / 89.7 / 90.8 ms | p99 **88.0** ms (295.4 rps; host load 3.6 -> 5.8) | p99 **85.9** ms (298.8 rps; 5.8 -> 5.2) | p99 **91.0** ms (290.9 rps; 5.2 -> 5.9) | **PASS** x3 |
| Pack render: other requests' event-loop p99 <= 50 ms, second concurrent pack refused (429) | worst round p99 9.6 ms (rounds 9.6 / 6.3 / 6.9), B = 429 Retry-After 5 | round 1: **6.3** ms, B = 429 Retry-After 5 | round 2: **6.3** ms, B = 429 | round 3: **6.6** ms, B = 429 | **PASS** (worst 6.6 ms) |

Informational numbers printed by the same run: list-reads event loop during the 10 x 3 rounds p99 53.8 / 29.2 / 26.9 ms
(Phase 12: 66.1 / 62.4 / 61.9); `GET /api/raid` single sequential median 13.6 ms (1,696,528 B), `?limit=50` 5.4 ms
(16,784 B), tasks 2.2 ms, positions 0.7 ms; paged form under the 10-user round p95 62.5 ms.

## Reading the numbers (honest margins)

- **Every budget holds in every run; nothing was tuned.** Every Phase 13 number is at or below the Phase 12 final value
  except write median (raid 13.7 vs 13.4 ms, task 5.2 vs 5.0 ms) and load-40 run 3 (91.0 vs 90.8 ms), all inside the
  run-to-run spread recorded in Phase 12 (load-40 89.7 - 93.9 ms). This host (18 CPUs, 1-minute load 3.6 - 5.9) is
  faster and quieter than the Phase 12 evidence host, so the lower list-read and event-loop figures are a host
  difference, not a Phase 13 improvement.
- **load-40 remains the thin budget (85.9 - 91.0 ms against 100 ms)** and is met only on a quiet host (the Phase 12
  caveat stands). Phase 13 adds per-request work on every response (CSP header assembly from the in-memory egress value
  plus one `PRAGMA data_version`, the `no-store` and Windows-spelling middlewares, the F-1 membership mount on
  `/api/deals/:id*`); none of it shows up as a measurable regression in write latency or pack isolation.
- For history only: the earlier 13-14 attempt on a different host and a pre-merge tree (2026-10-11) recorded raid 14.0 ms /
  task 5.0 ms, list-reads p95 114.7 / 115.5 / 124.1 ms, load-40 p99 97.0 / 94.1 / 91.1 ms, pack worst 13.6 ms, all PASS.
  Those logs were overwritten by this run; the figures above are the final-tree evidence.

## Migration deal/002 (resanitize-html) duration on the perf volume deal - `migration-002-timing.log`

`node scripts/perf/migration-002-timing.js`: a real deal seeded from the demo template (pages, courses, i18n) plus the R5
volume (1,000 tasks, 5,000 RAID, 200 positions), stamped at `user_version 1`, opened through `openDbFile()` (the boot
path). Host load 5.85 / 5.29 / 5.49 at the start.

| Variant | File before | First open (runs 002) | Changed | Second open (v2) |
|---|---|---|---|---|
| A: volume deal exactly as the perf scripts build it (template content only) | 3.05 MiB | **21.0 ms** | 0 values in 0 rows | 2.9 ms |
| B: A + 300 legacy pages (every 4th carries markup the old sanitiser passed) + 150 legacy lessons (every 3rd dirty) | 4.89 MiB | **75.7 ms** | 200 values in 90 rows | 3.3 ms |

The migration reads only the HTML-bearing collections (pages, courses), so the 6,200 volume rows cost nothing; a deal
with 300 pages + 150 lessons pays ~55 ms extra for 200 rewrites. No PRD budget covers migration time; the one-time boot
cost is negligible next to the Phase 12 audit migration (Phase 12 open item 5).
