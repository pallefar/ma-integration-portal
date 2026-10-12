# Plan 14-10 Task 1 - Phase 12 budgets re-asserted on the Phase 14 tree (`23288e0`)

`npm run perf -- --assert` (= `node scripts/perf/run-all.js --assert --assert`), budgets exactly as committed. **Nothing
was edited to make any number pass.** Verdict: **PERF FAIL (load-40 on every run, pack-isolation on attempt 1) - recorded
as gap G-1 / BLOCKED, with an A/B on the unmodified Phase 13 head under the same host load.**

Host: macOS arm64, 18 CPUs, Node v22.23.3. The machine was **not idle**: another VM / Docker stack and chat clients
held `load average` 5-16 for the whole session (values captured by `uptime` immediately before and after each run
below). The plan asked for an idle host; none was available, so every number carries its load figures.

## Numbers (budget | Phase 13 final value from 13-VALIDATION (different, quieter host) | this tree attempt 1 | this tree rerun | Phase 13 head `d25bcfc` re-run HERE)

| Budget | Phase 13 final (13-14 host) | Phase 14 attempt 1 (`perf.log`) | Phase 14 rerun (`perf-rerun.log`) | Phase 13 head on this host (`perf-phase13-head-baseline.log`) | Verdict |
|--------|-----------------------------|-----------------------------------|-------------------------------------|-----------------------------------------------------------------|---------|
| median write <= 40 ms, 1 audit row per create, 0 per reorder | raid 13.7 / task 5.2 ms | raid **16.9** / task **6.1** ms, 1.0 row, 0 per reorder | raid 17.1 / task 6.2 ms | raid 18.5 / task 6.2 ms | **PASS** both attempts |
| 10 users x 3 list reads p95 <= 300 ms | 103.2 / 104.1 / 101.8 ms | **146.2 / 146.3 / 142.5** ms | 170.5 / 178.5 / 196.9 ms | 152.3 / 147.4 / 151.1 ms | **PASS** both attempts |
| 40 clients event-loop p99 <= 100 ms (fresh deal per run) | 88.0 / 85.9 / 91.0 ms | **110.9 / 108.6 / 115.2** ms OVER | 108.5 / 121.6 / 204.2 ms OVER | 108.9 / 145.9 / 124.3 ms OVER | **FAIL (0/3 runs)** - identical failure on the unmodified Phase 13 head |
| pack render loop p99 <= 50 ms, second pack 429 | worst 6.6 ms, 429 | worst round **59.6** ms OVER (rounds: 10.5 / 59.6 / 7.1), 429 | worst 42.9 ms (42.9 / 16.3 / 6.4), 429 PASS | worst 10.1 ms (8.2 / 10.1 / 9.3), 429 PASS | attempt 1 FAIL (one spike), rerun PASS |

Host load (`uptime`, 1/5/15 min) around each run: attempt 1 `8.52 15.40 13.50` -> `7.06 12.54 12.69`; rerun
`13.70 11.94 12.29` -> `10.21 10.55 11.62`; Phase 13 head `5.64 11.57 12.33` -> `15.56 12.23 12.39`. Inside load-40 the
harness prints its own before/after load per run (e.g. attempt 1 run 1: `16.2/16.9/14.0 -> 9.8/15.1/13.5`).

## Reading

* **The two budgets Phase 14's edge changes could touch pass**: write latency (parsers, static guard sit on the route
  path) and the 10x3 list reads (every request goes through the new guard in real mode) are within budget on both
  attempts; the slowdown against Phase 13's final numbers (list reads 103 -> 146 ms) is also present on the Phase 13
  head on this host (152 ms), i.e. it is the host.
* **load-40 fails identically on the unmodified Phase 13 head** under the same load (108.9 / 145.9 / 124.3 ms), so it is
  not caused by Phase 14. The Phase 13 final numbers (88-91 ms) were measured on a different, quieter host.
* **Profile of the dominant path** (`perf-load40-cpuprof.txt`, `NODE_OPTIONS=--cpu-prof`, one 30 s run): the server
  process is CPU-saturated (169 ms idle of 30,766 ms) in the Phase 12 store read path - `sqliteTransaction` 26.6 %,
  `readProjection` 15.5 %, the JSON parse / stringify and SHA-1 ETag of the 1.7 MB RAID list (`db/store.js:636`,
  `utf8Write`, `createFromString`, `hash.update`) - which is exactly 12-CARRY-INS #9. The Phase 14 code on the same
  profile: `lib/staticGuard.js` 1.0 ms (0.00 %), `db/dealFiles.js` 1.2 ms, `lib/fileReadAudit.js` 0.0 ms, body-parser +
  raw-body 75 ms (0.25 %), `lib/requestPath.js` 48.6 ms (0.16 %, shared with Phase 13).
* **pack-isolation attempt 1 round 2 (59.6 ms)** is a single-round spike (rounds 1 and 3 were 10.5 / 7.1 ms; the rerun
  and the Phase 13 head passed); it carries a `ping p99 47.8 ms` on a loaded machine. Recorded, not retried into a pass:
  both attempts are kept.

## Which Phase 14 changes sit on the measured paths

* Real-mode static guard (`lib/staticGuard.js`): one `realpath` per non-/api GET/HEAD in real mode only; dev/demo are a
  bare `next()`. The perf harness drives `/api` routes, so the guard's own cost on this profile is 1.0 ms total.
* Parsers (D-14-07): default `express.json` 2 MiB on `/api`, `urlencoded` removed, three large-body routes parsed after
  authorization. body-parser + raw-body = 0.25 % of the profile.
* Deal files (`/api/files/*`, `db/dealFiles.js`): not exercised by any perf script.
* Unmount table (`UNMOUNTED_API_ROUTES`): `pathForms` now runs for every request in dev as well (14-07 note); it is a
  few string operations and within the `lib/requestPath.js` 0.16 %.

## Gap

**G-1** - `load-40` p99 over budget on every run on this host, on both the Phase 14 tree and the Phase 13 head; one
`pack-isolation` round over on attempt 1. Root cause read from the tree: CPU saturation of the Phase 12 store read path
by the 40-client profile on a host shared with other workloads (12-CARRY-INS #9). Fix lives in: re-run on a quiet host
(orchestrator); the single-record write path / cheaper ETag remains 12-CARRY-INS #9 (Phases 18 / 20).
