// Phase 14 plan 14-02 - demoEmail: the D-14-01 demo contract for the tracked
// showcase e-mail. The committed `public/sent_emails/comm_1783454326531.html` is
// part of the demonstration data set; the new file routes and lanes must leave it
// served at its legacy URL, anonymously, byte-for-byte identical to the committed
// git blob, in the dev lane and in the open demo lane.

'use strict';

const SHOWCASE = 'comm_1783454326531.html';
const SHOWCASE_URL = '/sent_emails/' + SHOWCASE;
const SHOWCASE_BLOB = 'HEAD:public/sent_emails/' + SHOWCASE;

async function demoEmail(ctx) {
  const blob = ctx.gitShow(SHOWCASE_BLOB);

  // An anonymous browser context: no cookie of any kind.
  const page = await ctx.newPage({ cookies: [] });
  const res = await page.context().request.get(ctx.base + SHOWCASE_URL);
  const body = await res.body();
  ctx.check('anonymous GET of the showcase e-mail answers 200', res.status() === 200, res.status());
  ctx.check(`showcase e-mail bytes equal the committed git blob (${blob.length} bytes)`,
    Buffer.compare(body, blob) === 0, { served: body.length, committed: blob.length });

  const nav = await page.goto(ctx.base + SHOWCASE_URL, { waitUntil: 'load' });
  ctx.check('anonymous top-level navigation to the showcase e-mail answers 200', nav && nav.status() === 200, nav ? nav.status() : 'no response');
  await ctx.shot(page, `p14-demo-email-${ctx.lane}`, 55);

  if (ctx.lane !== 'demo-open') return;

  // The open showcase visitor opens the communications list and clicks through.
  // The showcase e-mail was sent by the "IMO Steering Lead" (role "PMO
  // Coordinator"), so its ledger is the PMO console's Integration Mail Ledger
  // (the dashboard hub only lists Integration Leader senders).
  const hub = await ctx.newPage({ cookies: [] });
  await hub.goto(ctx.base + '/pmo.html', { waitUntil: 'load' });
  await ctx.settle(hub, 1200);
  const sel = '#pmo-comm-ledger-container a[target="_blank"]';
  await hub.locator(sel).first().waitFor({ state: 'attached', timeout: 15000 }).catch(() => { /* asserted below */ });
  const hrefs = await hub.evaluate((s) => Array.from(document.querySelectorAll(s)).map((a) => a.getAttribute('href')), sel);
  const legacy = hrefs.filter((h) => /^\/sent_emails\/comm_[a-z0-9]+\.html$/.test(h || ''));
  ctx.check('the showcase communications list renders legacy /sent_emails links', legacy.length > 0, { links: hrefs.length, legacy: legacy.length });
  if (!legacy.length) return;
  const href = legacy.indexOf(SHOWCASE_URL) !== -1 ? SHOWCASE_URL : legacy[0];
  await ctx.shot(hub, 'p14-demo-email-hub-demo-open', 55);
  const link = hub.locator(`#pmo-comm-ledger-container a[target="_blank"][href="${href}"]`).first();
  await link.scrollIntoViewIfNeeded();
  const [popup] = await Promise.all([
    hub.waitForEvent('popup', { timeout: 15000 }),
    link.click({ timeout: 15000 }),
  ]);
  await popup.waitForLoadState('load', { timeout: 15000 }).catch(() => { /* tiny document */ });
  const entry = hub.reqLog.filter((e) => e.type === 'document' && e.url === ctx.base + href).pop();
  ctx.check(`clicking the link (${href === SHOWCASE_URL ? 'the showcase e-mail' : 'first legacy link'}) opens it with 200`,
    !!entry && entry.status === 200, entry ? entry.status : 'no document request seen');
}

module.exports = { demoEmail, __lanes: ['dev', 'demo-open'] };
