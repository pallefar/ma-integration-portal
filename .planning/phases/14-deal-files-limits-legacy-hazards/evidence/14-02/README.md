# Plan 14-02 evidence (Task 1: the browser STOP gate)

Runner: `scripts/uat/phase14-files.js` (Playwright 1.63.0, its cached Chromium, headless).
Each log ends `EXIT=<code>`; the runner prints its own data-integrity rows (committed
`data/demo.db` + `control.db` sha256, real-lane `public/` tree hash, `git status --porcelain -- data public`).
Everything is synthetic; generated passwords are redacted and session cookie values are never printed.

| File | What it proves | Acceptance item |
|------|----------------|-----------------|
| `p14-comm-link.log` | Real lane: the IL (admin console Communications tab) and the PMO (PMO console ledger), each at 1440 and 390, click the `target=_blank` link; the popup's document request carries `ma_session`, answers 200 with the D-14-02 comm CSP, `no-store`, `nosniff`, subject visible; IL bound to deal B 404, anonymous 401, employee 403 | PD-10 STOP gate; D-14-02, D-14-03 |
| `p14-comm-link-ledger-*.jpg` | The ledger row with the link (admin console / PMO console) before the click | same |
| `p14-comm-link-popup-*.jpg` | The opened document in the popup | same |
| `p14-demo-email.log` | dev + demo-open: `/sent_emails/comm_1783454326531.html` anonymous 200, bytes equal `git show HEAD:public/sent_emails/comm_1783454326531.html`; demo-open also clicks it from the PMO console's showcase ledger | D-14-01 demo contract |
| `p14-demo-email-{dev,demo-open}.jpg`, `p14-demo-email-hub-demo-open.jpg` | The served showcase e-mail, and the showcase ledger | same |

## Plan reality note

The plan names the dashboard communications hub as the IL's link surface. In a deal-bound
session `public/js/dashboard.js` (D-19 dispatcher) renders the deal home and never runs the demo
hub, so that surface does not exist for a real-lane IL. The IL's own ledger is the admin console's
Communications tab (hrbp may open `admin.html`, D-02) and the PMO's is `pmo.html`; both are driven.
In demo-open the showcase e-mail's sender is a PMO role, so its ledger is `pmo.html`.
