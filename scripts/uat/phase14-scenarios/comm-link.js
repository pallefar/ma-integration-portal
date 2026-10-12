// Phase 14 plan 14-02 - commLink: the STOP gate (PD-10).
//
// The whole /api/files route design (D-14-02, D-14-03) rests on ONE browser fact:
// a staff member opens a stored communication by clicking a `target=_blank` link
// in a communications ledger, and Chromium sends the SameSite=Strict `ma_session`
// cookie on that top-level, same-site navigation. If it does not, the route cannot
// authenticate the popup and the plan stops BLOCKED - no URL capability token, no
// SameSite change, no other workaround (PRD risk note).
//
// Real lane, end to end. Which surface renders the link: in a deal-bound session
// the dashboard shows the deal home (public/js/dashboard.js D-19 dispatcher), NOT
// the demo communications hub, so the IL's own ledger is the Communications tab of
// the admin console (hrbp may open admin.html, D-02) and the PMO's is pmo.html.
// Both are exercised, each at 1440 and 390:
//   IL   (hrbp, bound to deal A)  admin.html > Communications > "View Sent HTML"
//   PMO  (pmo,  bound to deal A)  pmo.html  > Integration Mail Ledger > HTML
// The popup's document request must carry the session, answer 200 with the comm
// CSP and show the subject. The IL bound to deal B (a member of A too) gets 404 at
// the same URL, an anonymous context 401, an employee of A 403.

'use strict';

// D-14-02: the communication reply document policy (db/dealFiles.js
// COMM_RESPONSE_CSP). Spelled out here so a drift in the product string fails.
const COMM_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'";

const SURFACES = {
  il: {
    label: 'IL admin console',
    page: '/admin.html',
    tab: '.admin-tab-btn[data-tab="communication"]',
    container: '#comm-ledger-container',
  },
  pmo: {
    label: 'PMO console',
    page: '/pmo.html',
    tab: null,
    container: '#pmo-comm-ledger-container',
  },
};

function documentEntry(page, url) {
  const hits = page.reqLog.filter((e) => e.url === url && e.type === 'document');
  return hits.length ? hits[hits.length - 1] : null;
}

async function sendComm(ctx, user, who, subject) {
  const pmo = who === 'pmo';
  const sent = await ctx.api(user.cookie, 'POST', '/api/communications/send', {
    sender: pmo ? 'PMO Steering Office' : 'Integration Leadership Team',
    senderRole: pmo ? 'PMO' : 'Integration Leader',
    recipientType: 'all',
    recipientId: 'all',
    recipientEmail: 'all@te.com',
    recipientName: 'All Legacy Employees',
    subject,
    template: 'custom',
    body: 'Synthetic body for the Phase 14 browser proof of the file route.',
  });
  return { status: sent.status, comm: sent.json && sent.json.communication, text: sent.text };
}

// The staff member's real gesture: open the ledger, click the link, a new tab opens.
async function openFromLedger(ctx, user, comm, who, viewport, label) {
  const surface = SURFACES[who];
  const page = await ctx.newPage({ cookies: [user.cookie], width: viewport.width, height: viewport.height });
  await page.goto(ctx.base + surface.page, { waitUntil: 'load' });
  await ctx.settle(page, 1200);
  if (surface.tab) await page.locator(surface.tab).first().evaluate((el) => el.click());
  const link = page.locator(`${surface.container} a[target="_blank"][href="${comm.htmlEmailPath}"]`).first();
  await link.waitFor({ state: 'attached', timeout: 20000 });
  await link.scrollIntoViewIfNeeded();
  await ctx.shot(page, `p14-comm-link-ledger-${label}`, 55);

  const url = ctx.base + comm.htmlEmailPath;
  const [popup] = await Promise.all([
    page.waitForEvent('popup', { timeout: 15000 }),
    link.click({ timeout: 15000 }),
  ]);
  await popup.waitForLoadState('load', { timeout: 15000 }).catch(() => { /* tiny document */ });

  const entry = documentEntry(page, url);
  let reqHeaders = {};
  let resHeaders = {};
  if (entry && entry.req) reqHeaders = await entry.req.allHeaders();
  if (entry && entry.res) resHeaders = await entry.res.allHeaders();
  const carried = /(?:^|;\s*)ma_session=/.test(String(reqHeaders.cookie || ''));

  ctx.check(`${label}: the popup's document request carried the ma_session cookie`, carried,
    carried ? 'cookie header present (value not logged)' : 'STOP: session not carried');
  ctx.check(`${label}: the popup answered 200`, !!entry && entry.status === 200, entry ? entry.status : 'no document request seen');
  ctx.check(`${label}: content-security-policy equals the D-14-02 comm string`,
    resHeaders['content-security-policy'] === COMM_CSP, resHeaders['content-security-policy'] || '(absent)');
  ctx.check(`${label}: content-type text/html, cache-control no-store, nosniff`,
    /^text\/html;\s*charset=utf-8$/i.test(resHeaders['content-type'] || '')
      && /no-store/.test(resHeaders['cache-control'] || '')
      && String(resHeaders['x-content-type-options'] || '').toLowerCase() === 'nosniff',
    { type: resHeaders['content-type'], cache: resHeaders['cache-control'], nosniff: resHeaders['x-content-type-options'] });
  const bodyText = await popup.locator('body').innerText({ timeout: 10000 }).catch(() => '');
  ctx.check(`${label}: the subject is visible in the popup`, bodyText.indexOf(comm.subject) !== -1,
    bodyText.indexOf(comm.subject) !== -1 ? 'subject text found' : bodyText.slice(0, 120));
  await ctx.shot(popup, `p14-comm-link-popup-${label}`, 55);
  return { carried, status: entry ? entry.status : null };
}

async function commLink(ctx) {
  const fx = await ctx.fixture();
  const { il, il2, pmo, emp } = fx.users;
  const stamp = Date.now().toString(36);

  const sentIl = await sendComm(ctx, il, 'il', 'P14 synthetic IL comm ' + stamp);
  ctx.check('IL bound to deal A sent a comm (201, deal-store URL)',
    sentIl.status === 201 && !!sentIl.comm && /^\/api\/files\/communications\/comm_[a-z0-9]+\.html$/.test(sentIl.comm.htmlEmailPath || ''),
    sentIl.comm ? sentIl.comm.htmlEmailPath : { status: sentIl.status, body: sentIl.text.slice(0, 120) });
  if (!sentIl.comm) return;
  const sentPmo = await sendComm(ctx, pmo, 'pmo', 'P14 synthetic PMO comm ' + stamp);
  ctx.check('PMO bound to deal A sent a comm (201, deal-store URL)',
    sentPmo.status === 201 && !!sentPmo.comm && /^\/api\/files\/communications\/comm_[a-z0-9]+\.html$/.test(sentPmo.comm.htmlEmailPath || ''),
    sentPmo.comm ? sentPmo.comm.htmlEmailPath : { status: sentPmo.status, body: sentPmo.text.slice(0, 120) });
  if (!sentPmo.comm) return;

  const runs = [
    ['il', il, sentIl.comm, 'il-desktop-1440', ctx.viewports.desktop],
    ['il', il, sentIl.comm, 'il-phone-390', ctx.viewports.phone],
    ['pmo', pmo, sentPmo.comm, 'pmo-desktop-1440', ctx.viewports.desktop],
    ['pmo', pmo, sentPmo.comm, 'pmo-phone-390', ctx.viewports.phone],
  ];
  for (const [who, user, comm, label, vp] of runs) {
    const gate = await openFromLedger(ctx, user, comm, who, vp, label);
    if (!gate.carried || gate.status !== 200) {
      ctx.say('STOP: session not carried (PD-10) - the plan is BLOCKED; no token / SameSite workaround is permitted.');
      return;
    }
  }

  const comm = sentIl.comm;
  const url = ctx.base + comm.htmlEmailPath;

  // The same URL for the IL bound to deal B (a MEMBER of deal A, but its session
  // resolves deal B, where no such record exists): the fixed 404.
  const p2 = await ctx.newPage({ cookies: [il2.cookie] });
  const r2 = await p2.goto(url, { waitUntil: 'load' });
  ctx.check('IL bound to deal B (member of A) gets 404 at the same URL', r2 && r2.status() === 404, r2 ? r2.status() : 'no response');
  const t2 = await p2.locator('body').innerText().catch(() => '');
  ctx.check('the 404 body carries neither the subject nor the comm id',
    t2.indexOf(comm.subject) === -1 && t2.indexOf(comm.id) === -1, t2.slice(0, 80));

  // A signed-out browser: 401, nothing of the document.
  const p3 = await ctx.newPage({ cookies: [] });
  const r3 = await p3.goto(url, { waitUntil: 'load' });
  ctx.check('an anonymous context gets 401', r3 && r3.status() === 401, r3 ? r3.status() : 'no response');
  const t3 = await p3.locator('body').innerText().catch(() => '');
  ctx.check('the 401 body does not carry the subject', t3.indexOf(comm.subject) === -1, t3.slice(0, 80));

  // The role-read rule: an employee of deal A cannot open staff communications.
  const p4 = await ctx.newPage({ cookies: [emp.cookie] });
  const r4 = await p4.goto(url, { waitUntil: 'load' });
  ctx.check('an employee of deal A gets 403 (role-read rule)', r4 && r4.status() === 403, r4 ? r4.status() : 'no response');
}

module.exports = { commLink, __lanes: ['real'] };
