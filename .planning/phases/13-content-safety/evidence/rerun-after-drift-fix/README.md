# Phase 13 — full browser-runner re-run after the CR3 drift fix (2026-10-12)

Why: plan 13-14's runs on `d25bcfc` ended `877 PASS / 8 FAIL` in both CSP modes (gaps G-1, G-2). The test-harness fix
(`13-QUICK-runner-drift`, merged `8bcaf49`) was proven with targeted runs; these are the FULL runner, all scenarios and
lanes, on the merged tree.

| File | Mode | Result | Tree |
|------|------|--------|------|
| `p13-enforce.log` | `--csp-mode enforce` (default) | **890 PASS / 0 FAIL, EXIT=0** | `8bcaf49` code (= d25bcfc + drift fix + 14-01); stable for the whole run (later merges were planning-only until it finished) |
| `p13-report-only.log` | `--csp-mode report-only` | **890 PASS / 0 FAIL, EXIT=0** | **NOT a single stable tree**: the run overlapped orchestrator merges of Phase 14 plans 14-08/14-05/14-03/14-04 into the same working tree, so lanes started late ran against slightly newer code. Treat as "passes throughout", not as a clean one-commit attestation. Re-run on the final tree if an exact attestation is needed. |

Host: macOS arm64, 18 CPUs, Node v22.23.3, Playwright 1.63.0 + Chromium 1243, axe-core 4.13.0 (read-only installs belonging
to another project). Paths in the logs are replaced with `<PLAYWRIGHT_HOST_INSTALL>`, `<SCRATCH>`, `<REPO>`, `<HOME>`.
Screenshots were written to a scratch directory and are not committed (the evidence directory is already over the 1500 KB cap, gap G-4).
Command: `PLAYWRIGHT_PATH=… AXE_CORE_PATH=… node scripts/uat/phase13-xss.js [--csp-mode report-only] --out <scratch>`.
