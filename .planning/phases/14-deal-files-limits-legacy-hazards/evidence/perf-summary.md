# Plan 14-10 Task 1 - Phase 12 budgets re-asserted on the Phase 14 tree (`23288e0`)

`npm run perf -- --assert` (= `node scripts/perf/run-all.js --assert --assert`), budgets exactly as committed. **Nothing
was edited to make any number pass.** Verdict: **PERF PASS on the third attempt, on a quiet host** (`perf.log`, load
average 3-4). Attempts 1 and 2 ran while the host was loaded (load average 5-16: another VM / Docker stack and chat clients
outside this repository) and failed `load-40` (and attempt 1 one `pack-isolation` round); the same failure reproduces on the
unmodified Phase 13 head under the same load, so it is the host, not Phase 14 (gap G-1, CLOSED by the quiet run).

## Numbers (budget | Phase 13 final value from 13-VALIDATION (a different, quieter host) | Phase 14 loaded attempts | Phase 13 head on the same loaded host | Phase 14 quiet host)

| Budget | Phase 13 final (13-14 host) | Phase 14 attempt 1 (`perf-attempt1-fail.log`, load 8.5 -> 7.1) | Phase 14 attempt 2 (`perf-attempt2-fail.log`, load 13.7 -> 10.2) | Phase 13 head `d25bcfc`, loaded host (`perf-phase13-head-baseline.log`, load 5.6 -> 15.6) | **Phase 14 quiet host (`perf.log`, load 3.0 -> 4.2)** |
|--------|-----------------------------|----------------------------------|-----------------------------------|---------------------------------------------------------------------|------------------------------------------------|
| median write <= 40 ms, 1 audit row per create, 0 per reorder | raid 13.7 / task 5.2 ms | raid 16.9 / task 6.1, 1.0 row, 0 per reorder | raid 17.1 / task 6.2 | raid 18.5 / task 6.2 | **raid 12.8 / task 5.8 ms**, 1.0 row, 0 per reorder - **PASS** |
| 10 users x 3 list reads p95 <= 300 ms | 103.2 / 104.1 / 101.8 ms | 146.2 / 146.3 / 142.5 | 170.5 / 178.5 / 196.9 | 152.3 / 147.4 / 151.1 | **106.8 / 108.6 / 114.7 ms** - **PASS** |
| 40 clients event-loop p99 <= 100 ms (fresh deal per run) | 88.0 / 85.9 / 91.0 ms | 110.9 / 108.6 / 115.2 **OVER** | 108.5 / 121.6 / 204.2 **OVER** | 108.9 / 145.9 / 124.3 **OVER** | **96.2 / 88.6 / 87.7 ms** - **PASS (3/3)** |
| pack render loop p99 <= 50 ms, second pack 429 | worst 6.6 ms, 429 | worst 59.6 ms **OVER** (rounds 10.5 / 59.6 / 7.1), 429 | worst 42.9 ms (42.9 / 16.3 / 6.4) PASS, 429 | worst 10.1 ms PASS, 429 | **worst 9.2 ms**, 429 - **PASS** |

Host load (`uptime`, 1/5/15 min) is the first and last line of every log; load-40 also prints its own before/after load per
run (quiet run 1: `3.0/3.7/8.0 -> 3.9/3.8/7.9`; loaded attempt 1 run 1: `16.2/16.9/14.0 -> 9.8/15.1/13.5`).

## Reading

* **The final Phase 14 tree holds every Phase 12 budget** once the host is quiet. Margin note: load-40 run 1 of the quiet
  attempt was 96.2 ms against the 100 ms budget (runs 2 and 3: 88.6 / 87.7), so the headroom is thin on this machine - the
  same shape as Phase 13's 88-91 ms.
* **The loaded-host failures are not caused by Phase 14.** `load-40` fails identically on the unmodified Phase 13 head under
  the same load (108.9 / 145.9 / 124.3 ms) - same machine, same minute, same harness. The two budgets Phase 14's edge changes
  could touch (write latency: parsers + static guard on the route path; list reads: every request passes the guard in real
  mode) were within budget on every attempt.
* **Profile of the dominant path** (`perf-load40-cpuprof.txt`, `NODE_OPTIONS=--cpu-prof`, one 30 s run taken on the loaded
  host): the server process is CPU-saturated (169 ms idle of 30,766 ms) in the Phase 12 store read path -
  `sqliteTransaction` 26.6 %, `readProjection` 15.5 %, the JSON parse / stringify and SHA-1 ETag of the 1.7 MB RAID list
  (`db/store.js:636`, `utf8Write`, `createFromString`, `hash.update`) - which is exactly 12-CARRY-INS #9. The Phase 14 code
  on the same profile: `lib/staticGuard.js` 1.0 ms (0.00 %), `db/dealFiles.js` 1.2 ms, `lib/fileReadAudit.js` 0.0 ms,
  body-parser + raw-body 75 ms (0.25 %), `lib/requestPath.js` 48.6 ms (0.16 %, shared with Phase 13).
* **pack-isolation attempt 1 round 2 (59.6 ms)** was a single-round spike (rounds 1 and 3: 10.5 / 7.1 ms) with `ping p99
  47.8 ms` on a loaded machine; attempt 2, the Phase 13 head and the quiet run all passed.

## Which Phase 14 changes sit on the measured paths

* Real-mode static guard (`lib/staticGuard.js`): one `realpath` per non-/api GET/HEAD in real mode only; dev/demo are a bare
  `next()`. The perf harness drives `/api` routes, so the guard's own cost on the profile is 1.0 ms in total.
* Parsers (D-14-07): default `express.json` 2 MiB on `/api`, `urlencoded` removed, three large-body routes parsed after
  authorization. body-parser + raw-body = 0.25 % of the profile.
* Deal files (`/api/files/*`, `db/dealFiles.js`): not exercised by any perf script.
* Unmount table (`UNMOUNTED_API_ROUTES`): `pathForms` now runs for every request in dev as well (14-07 note); a few string
  operations, inside the `lib/requestPath.js` 0.16 %.

## Gap

**G-1 (CLOSED)** - budgets unmet on a loaded host, met on a quiet one, unchanged between the two; recorded here with all
three attempts rather than retried into a pass silently. If a later run on a loaded machine fails `load-40` again, compare
with `perf-phase13-head-baseline.log` before suspecting Phase 14.
