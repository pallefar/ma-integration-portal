// Phase 14 plan 14-10 - demoUnchanged: the demo-mode contract of the Phase 14 PRD,
// proved in a REAL Chromium against the open showcase (DEMO_OPEN=1, anonymous visitor).
//
// "Byte-for-byte" items of the contract:
//   * the tracked showcase e-mail is served at its legacy URL, anonymously, and its bytes
//     equal the committed git blob;
//   * the showcase slide is the static `/slides/welcome-slide.html`: anonymous 200, bytes
//     equal the committed blob, listed by /api/slides under that url;
//   * a demo-lane comm send keeps the legacy shape `/sent_emails/<id>.html` and is served
//     from the demo lane directory; deleting the comm removes the file;
//   * demo-lane media (`/uploads/<name>`) and slides (`/uploads/slides/<name>`, Phase 13
//     headers) keep their legacy layout.
// The dev / demo-open children of the runner write the demo-lane files into runner-owned
// temp directories (MA_DEMO_SENT_EMAILS_DIR, MA_DEMO_MEDIA_DIR, MA_SLIDES_UPLOAD_DIR),
// so this scenario never writes into the repository's public/ tree; the runner's
// `git status --porcelain -- data public` guard proves it.

'use strict';

const path = require('path');

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SHOWCASE_EMAIL = 'comm_1783454326531.html';

async function getRaw(ctx, urlPath) {
  const res = await fetch(ctx.base + urlPath, { redirect: 'manual' });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buf };
}

async function demoUnchanged(ctx) {
  const { SLIDE_SANDBOX_CSP } = require(path.join(ctx.repoRoot, 'lib', 'slideUpload.js'));
  const stamp = Date.now().toString(36);

  // ---- tracked showcase e-mail --------------------------------------------
  const emailBlob = ctx.gitShow('HEAD:public/sent_emails/' + SHOWCASE_EMAIL);
  const email = await getRaw(ctx, '/sent_emails/' + SHOWCASE_EMAIL);
  ctx.check('showcase e-mail: anonymous GET /sent_emails/<tracked> answers 200 text/html',
    email.status === 200 && /^text\/html/i.test(email.headers.get('content-type') || ''), { status: email.status, type: email.headers.get('content-type') });
  ctx.check(`showcase e-mail: bytes equal the committed git blob (${emailBlob.length} bytes)`, email.buf.equals(emailBlob),
    { served: email.buf.length, committed: emailBlob.length });
  const emailPage = await ctx.newPage({ cookies: [] });
  const emailNav = await emailPage.goto(ctx.base + '/sent_emails/' + SHOWCASE_EMAIL, { waitUntil: 'load' });
  ctx.check('showcase e-mail: the browser opens it (200)', !!emailNav && emailNav.status() === 200, emailNav ? emailNav.status() : 'no response');
  await ctx.shot(emailPage, 'p14-demo-unchanged-showcase-email', 55);

  // ---- static showcase slide ------------------------------------------------
  const slideBlob = ctx.gitShow('HEAD:public/slides/welcome-slide.html');
  const slide = await getRaw(ctx, '/slides/welcome-slide.html');
  ctx.check('showcase slide: anonymous GET /slides/welcome-slide.html answers 200', slide.status === 200, slide.status);
  ctx.check(`showcase slide: bytes equal the committed git blob (${slideBlob.length} bytes)`, slide.buf.equals(slideBlob),
    { served: slide.buf.length, committed: slideBlob.length });
  const listing = await ctx.api(null, 'GET', '/api/slides');
  ctx.check('showcase slide: /api/slides still lists it under the static url',
    listing.status === 200 && listing.text.indexOf('/slides/welcome-slide.html') !== -1, { status: listing.status });
  for (const [label, vp] of [['1440', ctx.viewports.desktop], ['390', ctx.viewports.phone]]) {
    const page = await ctx.newPage({ cookies: [], width: vp.width, height: vp.height });
    const nav = await page.goto(ctx.base + '/slides/welcome-slide.html', { waitUntil: 'load' });
    const text = await page.evaluate(() => (document.body ? document.body.innerText : '').trim().length);
    ctx.check(`showcase slide @${label}: the browser renders it (200, non-empty body)`, !!nav && nav.status() === 200 && text > 0, { status: nav ? nav.status() : null, chars: text });
    await ctx.shot(page, 'p14-demo-unchanged-welcome-slide-' + label, 55);
  }

  // ---- demo-lane comm send: the legacy URL shape ----------------------------
  const subject = 'P14 demo-lane comm ' + stamp;
  const sent = await ctx.api(null, 'POST', '/api/communications/send', {
    sender: 'PMO Steering Office', senderRole: 'PMO', recipientType: 'all', recipientId: 'all', recipientEmail: 'all@te.com',
    recipientName: 'All Legacy Employees', subject, template: 'custom', body: 'Synthetic body for the Phase 14 demo contract.',
  });
  const comm = sent.json && sent.json.communication;
  ctx.check('demo lane: a comm send answers 201 with the legacy /sent_emails/<id>.html url',
    sent.status === 201 && !!comm && /^\/sent_emails\/comm_[a-z0-9]+\.html$/.test(comm.htmlEmailPath || ''),
    comm ? comm.htmlEmailPath : { status: sent.status, body: sent.text.slice(0, 160) });
  if (comm && /^\/sent_emails\//.test(comm.htmlEmailPath || '')) {
    const served = await getRaw(ctx, comm.htmlEmailPath);
    ctx.check('demo lane: the stored e-mail is served anonymously at its legacy url (200) and carries the subject',
      served.status === 200 && served.buf.toString('utf8').indexOf(subject) !== -1, { status: served.status, bytes: served.buf.length });
    const del = await ctx.api(null, 'DELETE', '/api/communications/' + comm.id);
    ctx.check('demo lane: deleting the comm answers 200', del.status === 200, del.status);
    const gone = await getRaw(ctx, comm.htmlEmailPath);
    ctx.check('demo lane: the deleted e-mail is no longer served (not 200)', gone.status !== 200, gone.status);
  }

  // ---- demo-lane media: /uploads/<name> --------------------------------------
  const media = await ctx.api(null, 'POST', '/api/media', {
    fileName: 'p14-demo-' + stamp + '.png', fileData: 'data:image/png;base64,' + PNG_B64, kind: 'image/png',
  });
  const item = media.json && media.json.media;
  ctx.check('demo lane: a media upload answers 200 with the legacy /uploads/<name> url and keeps its file name in the record',
    media.status === 200 && !!item && /^\/uploads\/\d+_p14-demo-[a-z0-9]+\.png$/.test(item.url || '') && typeof item.fileName === 'string',
    item ? { url: item.url, keys: Object.keys(item) } : { status: media.status, body: media.text.slice(0, 160) });
  if (item && item.url) {
    const img = await getRaw(ctx, item.url);
    ctx.check('demo lane: the media file is served at /uploads/<name> (200 image/png)',
      img.status === 200 && /^image\/png/i.test(img.headers.get('content-type') || ''), { status: img.status, type: img.headers.get('content-type') });
    const del = await ctx.api(null, 'DELETE', '/api/media/' + item.id);
    ctx.check('demo lane: deleting the media record answers 200', del.status === 200, del.status);
  }

  // ---- demo-lane slide: /uploads/slides/<name>, Phase 13 headers ----------------
  const html = '<!doctype html><html><head><meta charset="utf-8"><title>P14 demo slide</title></head><body><h1>P14 demo slide ' + stamp + '</h1></body></html>';
  const up = await ctx.api(null, 'POST', '/api/slides/upload', { filename: 'p14-demo-' + stamp + '.html', type: 'text/html', content: html });
  const url = up.json && up.json.url;
  ctx.check('demo lane: a slide upload answers 200 with the legacy /uploads/slides/<name> url',
    up.status === 200 && /^\/uploads\/slides\/[A-Za-z0-9._-]+\.html$/.test(url || ''), url || { status: up.status, body: up.text.slice(0, 160) });
  if (url) {
    const served = await getRaw(ctx, url);
    ctx.check('demo lane: the slide is served with exactly SLIDE_SANDBOX_CSP and nosniff (Phase 13 headers unchanged)',
      served.status === 200 && served.headers.get('content-security-policy') === SLIDE_SANDBOX_CSP
        && String(served.headers.get('x-content-type-options') || '').toLowerCase() === 'nosniff',
      { status: served.status, csp: served.headers.get('content-security-policy') });
  }
}

module.exports = { demoUnchanged, __lanes: ['demo-open'] };
