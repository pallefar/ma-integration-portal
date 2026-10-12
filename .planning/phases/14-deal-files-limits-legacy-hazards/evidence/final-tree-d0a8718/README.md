# Whole-run browser attestation on one stable tree - d0a8718 (2026-10-12)

Tree: `d0a8718` = v3.0.0-rc.1 + Phase 13 gap closures (runner drift, egress panel 403 + demo-open correction) + Phase 14
plans 14-01..14-10 + stale-assertion amendments. Machine idle (no other executor ran); nothing was merged into the
working tree while these ran. Screenshots went to a scratch directory (not committed; evidence dir is over its cap, G-2).

| File | Command | Result |
|------|---------|--------|
| `p13-enforce.log` | `node scripts/uat/phase13-xss.js` (enforce, default) | **899 PASS / 0 FAIL, EXIT=0** |
| `p13-report-only.log` | `node scripts/uat/phase13-xss.js --csp-mode report-only` | **899 PASS / 0 FAIL, EXIT=0** |
| `phase10-walk.log` | `node scripts/uat/phase10-walk.js` (all lanes) | **698 PASS / 0 FAIL, EXIT=0** |

Supersedes: 13-14's 877/8 (+689/6), the report-only rerun at 8bcaf49 (overlapped merges), and 14-10's 894/4 + 693/2
(whose failures were G-3/G-4/G-5, all closed by 13-QUICK-egress-panel-demo-open and 14-QUICK-stale-runner-assertions).
Host: macOS arm64, 18 CPUs, Node v22.23.3, Playwright 1.63.0 + Chromium 1243, axe-core 4.13.0 (read-only installs of
another project). Paths scrubbed to <PLAYWRIGHT_HOST_INSTALL>/<SCRATCH>/<REPO>/<HOME>.
