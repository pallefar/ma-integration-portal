// Phase 14 plan 14-10 - dealFilesReal: PRD acceptance 1 + 7 (D-14-01..D-14-04) in a
// REAL Chromium against the real-deal lane.
//
// What a staff member does with deal files, end to end, and what everyone else gets:
//   media   admin bound to deal A uploads a PNG: the file lands in
//           <MA_DATA_DIR>/deals/<A>.files/media/ (0600 in a 0700 tree), the record
//           carries no original name, GET /api/files/media/<name> answers with exactly
//           the D-14-02 header set (no ETag / Last-Modified / Range, `Range` is a full
//           200), IL and employee of A read it, IL bound to B gets 404, anonymous 401;
//           hostile spellings 404.
//   comm    a comm sent by the IL is staff-only: the employee of A gets 403, IL bound to
//           B 404, anonymous 401 (the browser click-through is the commLink scenario).
//   slide   a plain HTML slide in the deal store is opened by the REAL
//           window.openHtmlSlide() overlay at 1440 and 390: the sandboxed iframe's
//           navigation carries the SameSite=Strict `ma_session`, answers 200 with
//           exactly SLIDE_SANDBOX_CSP, and renders non-blank content.
//   unbound an admin session with NO deal gets the fixed 409 dealRequired body on every
//           file write / delete route and a 404 on the read route.
// The runner's own guards prove committed DBs and the public/ tree are unchanged; the
// scenario re-checks public/ with the same hash around its own steps.
//
// Screenshots: the runner writes them to --out. The Phase 14 evidence tree is over
// its size cap already, so the evidence run points --out OUTSIDE the repository and
// commits the log only.

'use strict';

const fs = require('fs');
const path = require('path');

// A valid 1x1 PNG (the same probe the media tests use).
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// D-14-01: the one refusal body for a real-deal file write with no deal (db/dealFiles.js
// DEAL_REQUIRED_BODY). Spelled out here so a drift in the product string fails.
const DEAL_REQUIRED = { error: 'Choose a deal first: files are kept with a deal.', dealRequired: true };
const COMM_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'";

async function getFile(ctx, cookie, urlPath, headers) {
  const res = await fetch(ctx.base + urlPath, {
    method: 'GET',
    headers: Object.assign(cookie ? { Cookie: cookie } : {}, headers || {}),
    redirect: 'manual',
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buf };
}

function modeOf(p) {
  try { return fs.statSync(p).mode & 0o777; } catch (e) { return null; }
}

function listAll(dir) {
  const out = [];
  (function walk(d) {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { out.push(p); walk(p); } else out.push(p);
    }
  }(dir));
  return out;
}

async function dealFilesReal(ctx) {
  const { SLIDE_SANDBOX_CSP } = require(path.join(ctx.repoRoot, 'lib', 'slideUpload.js'));
  const fx = await ctx.fixture();
  const { admin, il, il2, pmo, emp } = fx.users;
  const stamp = Date.now().toString(36);
  const publicBefore = ctx.publicHash();
  const filesRoot = path.join(ctx.dataDir, 'deals', fx.dealA + '.files');
  const ORIGINAL = 'p14-original-name-' + stamp;

  // ------------------------------------------------------------------ media
  const png = Buffer.from(PNG_B64, 'base64');
  const up = await ctx.api(admin.cookie, 'POST', '/api/media', {
    fileName: ORIGINAL + '.png', fileData: 'data:image/png;base64,' + PNG_B64, kind: 'image/png',
  });
  const media = up.json && up.json.media;
  ctx.check('admin bound to deal A uploads a PNG: 200, deal-store url, record has no original file name',
    up.status === 200 && !!media && /^\/api\/files\/media\/media_[a-z0-9]+\.png$/.test(media.url || '')
      && media.fileName === undefined && JSON.stringify(media).indexOf(ORIGINAL) === -1,
    media ? { url: media.url, keys: Object.keys(media) } : { status: up.status, body: up.text.slice(0, 160) });
  if (!media) return;
  const name = media.url.split('/').pop();

  const onDisk = path.join(filesRoot, 'media', name);
  ctx.check('the file exists only in <MA_DATA_DIR>/deals/<deal>.files/media/ (0600 file, 0700 directories)',
    fs.existsSync(onDisk) && modeOf(onDisk) === 0o600 && modeOf(filesRoot) === 0o700 && modeOf(path.join(filesRoot, 'media')) === 0o700,
    { file: modeOf(onDisk) !== null ? modeOf(onDisk).toString(8) : null, root: modeOf(filesRoot) !== null ? modeOf(filesRoot).toString(8) : null,
      kindDir: modeOf(path.join(filesRoot, 'media')) !== null ? modeOf(path.join(filesRoot, 'media')).toString(8) : null });
  ctx.check('the original file name appears nowhere in the deal file tree (names, not contents)',
    listAll(filesRoot).every((p) => p.indexOf(ORIGINAL) === -1), listAll(filesRoot).map((p) => path.relative(filesRoot, p)));
  ctx.check('public/ is byte-identical after the upload (sha256 tree hash)', ctx.publicHash() === publicBefore);

  const adminRead = await getFile(ctx, admin.cookie, media.url);
  const h = adminRead.headers;
  ctx.check('GET by the uploading admin: 200 with the stored bytes', adminRead.status === 200 && adminRead.buf.equals(png), { status: adminRead.status, bytes: adminRead.buf.length });
  ctx.check('headers: image/png, nosniff, no-store, CORP same-origin, Content-Disposition inline with the minted name',
    /^image\/png$/i.test(h.get('content-type') || '')
      && String(h.get('x-content-type-options') || '').toLowerCase() === 'nosniff'
      && /no-store/.test(h.get('cache-control') || '')
      && h.get('cross-origin-resource-policy') === 'same-origin'
      && h.get('content-disposition') === 'inline; filename="' + name + '"',
    { type: h.get('content-type'), cache: h.get('cache-control'), corp: h.get('cross-origin-resource-policy'), disposition: h.get('content-disposition') });
  ctx.check('Content-Security-Policy is exactly SLIDE_SANDBOX_CSP; no Report-Only header',
    h.get('content-security-policy') === SLIDE_SANDBOX_CSP && !h.get('content-security-policy-report-only'),
    h.get('content-security-policy') || '(absent)');
  ctx.check('no ETag, Last-Modified, Accept-Ranges or Content-Range',
    !h.get('etag') && !h.get('last-modified') && !h.get('accept-ranges') && !h.get('content-range'),
    { etag: h.get('etag'), lastModified: h.get('last-modified'), acceptRanges: h.get('accept-ranges') });
  const ranged = await getFile(ctx, admin.cookie, media.url, { Range: 'bytes=0-3' });
  ctx.check('a Range request is a full 200, never 206', ranged.status === 200 && ranged.buf.equals(png), { status: ranged.status, bytes: ranged.buf.length });

  const ilRead = await getFile(ctx, il.cookie, media.url);
  ctx.check('IL of deal A reads the media file (200)', ilRead.status === 200, ilRead.status);
  const empRead = await getFile(ctx, emp.cookie, media.url);
  ctx.check('employee of deal A reads the media file (200, media is an ALL-roles read)', empRead.status === 200, empRead.status);
  const il2Read = await getFile(ctx, il2.cookie, media.url);
  ctx.check('IL bound to deal B (a member of A too) gets 404 at the same URL', il2Read.status === 404, il2Read.status);
  const anonRead = await getFile(ctx, null, media.url);
  ctx.check('no cookie: 401 and no bytes', anonRead.status === 401 && !anonRead.buf.equals(png), anonRead.status);

  const hostile = [
    ['upper-case name', '/api/files/media/' + name.toUpperCase()],
    ['trailing dot', '/api/files/media/' + name + '.'],
    ['encoded traversal', '/api/files/media/..%2f..%2f' + name],
    ['encoded backslash traversal', '/api/files/media/..%5c..%5c' + name],
    ['unknown id', '/api/files/media/media_doesnotexist.png'],
    ['wrong kind directory', '/api/files/slides/' + name],
  ];
  for (const [label, url] of hostile) {
    const r = await getFile(ctx, admin.cookie, url);
    ctx.check('hostile spelling (' + label + ') is 404 and serves no image bytes', r.status === 404 && !r.buf.equals(png), r.status);
  }

  // ------------------------------------------------------------------ comm (read rules)
  const sent = await ctx.api(il.cookie, 'POST', '/api/communications/send', {
    sender: 'Integration Leadership Team', senderRole: 'Integration Leader', recipientType: 'all', recipientId: 'all',
    recipientEmail: 'all@te.com', recipientName: 'All Legacy Employees', subject: 'P14 deal-files comm ' + stamp,
    template: 'custom', body: 'Synthetic body for the Phase 14 deal-files proof.',
  });
  const comm = sent.json && sent.json.communication;
  ctx.check('IL bound to deal A sends a comm: 201, /api/files/communications url',
    sent.status === 201 && !!comm && /^\/api\/files\/communications\/comm_[a-z0-9]+\.html$/.test(comm.htmlEmailPath || ''),
    comm ? comm.htmlEmailPath : { status: sent.status, body: sent.text.slice(0, 160) });
  if (comm) {
    const ilComm = await getFile(ctx, il.cookie, comm.htmlEmailPath);
    ctx.check('IL reads the comm (200) with exactly the D-14-02 comm CSP and no-store',
      ilComm.status === 200 && ilComm.headers.get('content-security-policy') === COMM_CSP && /no-store/.test(ilComm.headers.get('cache-control') || ''),
      { status: ilComm.status, csp: ilComm.headers.get('content-security-policy') });
    const pmoComm = await getFile(ctx, pmo.cookie, comm.htmlEmailPath);
    ctx.check('PMO of deal A reads the comm (200, staff read)', pmoComm.status === 200, pmoComm.status);
    const empComm = await getFile(ctx, emp.cookie, comm.htmlEmailPath);
    ctx.check('employee of deal A gets 403 (role-read rule) on the comm', empComm.status === 403, empComm.status);
    const il2Comm = await getFile(ctx, il2.cookie, comm.htmlEmailPath);
    ctx.check('IL bound to deal B gets 404 on the comm', il2Comm.status === 404, il2Comm.status);
    const anonComm = await getFile(ctx, null, comm.htmlEmailPath);
    ctx.check('no cookie: 401 on the comm', anonComm.status === 401, anonComm.status);
    const commFull = await getFile(ctx, il.cookie, comm.htmlEmailPath, { Range: 'bytes=0-9' });
    ctx.check('a Range request on the comm is a full 200', commFull.status === 200 && commFull.buf.length > 10, { status: commFull.status, bytes: commFull.buf.length });
  }

  // ------------------------------------------------------------------ slide + overlay
  const slideHtml = '<!doctype html><html><head><meta charset="utf-8"><title>P14 deal slide</title></head><body>'
    + '<h1 id="p14-slide-marker">P14 deal slide ' + stamp + '</h1><p>Synthetic slide stored in the deal file store.</p></body></html>';
  const su = await ctx.api(admin.cookie, 'POST', '/api/slides/upload', { filename: 'p14-slide-' + stamp + '.html', type: 'text/html', content: slideHtml });
  const slideUrl = su.json && su.json.url;
  ctx.check('admin bound to deal A uploads a plain HTML slide: 200, /api/files/slides url',
    su.status === 200 && /^\/api\/files\/slides\/slidefile_[a-z0-9]+\.html$/.test(slideUrl || ''), slideUrl || { status: su.status, body: su.text.slice(0, 160) });
  if (!slideUrl) return;
  const slideRead = await getFile(ctx, admin.cookie, slideUrl);
  ctx.check('the slide is served with exactly SLIDE_SANDBOX_CSP, text/html, no-store',
    slideRead.status === 200 && slideRead.headers.get('content-security-policy') === SLIDE_SANDBOX_CSP
      && /^text\/html/i.test(slideRead.headers.get('content-type') || '') && /no-store/.test(slideRead.headers.get('cache-control') || ''),
    { status: slideRead.status, csp: slideRead.headers.get('content-security-policy') });
  const il2Slide = await getFile(ctx, il2.cookie, slideUrl);
  ctx.check('IL bound to deal B gets 404 on the slide', il2Slide.status === 404, il2Slide.status);
  const anonSlide = await getFile(ctx, null, slideUrl);
  ctx.check('no cookie: 401 on the slide', anonSlide.status === 401, anonSlide.status);

  const runs = [['1440', ctx.viewports.desktop], ['390', ctx.viewports.phone]];
  for (const [label, vp] of runs) {
    const page = await ctx.newPage({ cookies: [admin.cookie], width: vp.width, height: vp.height });
    await page.goto(ctx.base + '/admin.html', { waitUntil: 'load' });
    await ctx.settle(page, 800);
    const opened = await page.evaluate(([u, l]) => {
      if (typeof window.openHtmlSlide !== 'function') return false;
      window.openHtmlSlide(u, l);
      return true;
    }, [slideUrl, 'P14 deal slide ' + label]);
    ctx.check('overlay ' + label + ': window.openHtmlSlide exists and was called', opened === true);
    if (!opened) continue;
    const frameEl = page.locator('#html-slide-overlay iframe.slide-overlay-frame');
    await frameEl.waitFor({ state: 'attached', timeout: 15000 });
    const sandbox = await frameEl.getAttribute('sandbox');
    ctx.check('overlay ' + label + ': the iframe is sandboxed allow-scripts only (no allow-same-origin)',
      sandbox === 'allow-scripts', sandbox);
    const handle = await frameEl.elementHandle();
    const frame = await handle.contentFrame();
    let text = '';
    if (frame) {
      await frame.waitForSelector('#p14-slide-marker', { timeout: 15000 }).catch(() => { /* asserted below */ });
      text = await frame.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
    }
    ctx.check('overlay ' + label + ': the sandboxed frame rendered the slide (non-blank, marker text visible)',
      text.indexOf('P14 deal slide ' + stamp) !== -1, text.slice(0, 80));
    const box = await frameEl.boundingBox();
    ctx.check('overlay ' + label + ': the frame fills the viewport width (' + vp.width + ')',
      !!box && box.width >= vp.width - 2 && box.height > 200, box);

    const entry = page.reqLog.filter((e) => e.type === 'document' && e.url === ctx.base + slideUrl).pop();
    let reqHeaders = {};
    let resHeaders = {};
    if (entry && entry.req) reqHeaders = await entry.req.allHeaders();
    if (entry && entry.res) resHeaders = await entry.res.allHeaders();
    const carried = /(?:^|;\s*)ma_session=/.test(String(reqHeaders.cookie || ''));
    ctx.check('overlay ' + label + ': the iframe navigation carried the ma_session cookie',
      carried, carried ? 'cookie header present (value not logged)' : 'STOP: session not carried');
    ctx.check('overlay ' + label + ': the iframe navigation answered 200 with exactly SLIDE_SANDBOX_CSP',
      !!entry && entry.status === 200 && resHeaders['content-security-policy'] === SLIDE_SANDBOX_CSP,
      entry ? { status: entry.status, csp: resHeaders['content-security-policy'] } : 'no document request seen');
    ctx.check('overlay ' + label + ': no page error, no external request', page.pageErrors.length === 0 && page.externalBlocked.length === 0,
      { pageErrors: page.pageErrors, external: page.externalBlocked });
    const file = await ctx.shot(page, 'p14-deal-slide-overlay-' + label, 60);
    ctx.say('  screenshot ' + path.basename(file) + ' ' + fs.statSync(file).size + ' bytes');
  }

  // ------------------------------------------------------------------ unbound admin
  // A second admin account that never selects a deal: a real-mode session with no
  // deal is the unbound lane (Phase 11 SC-02): every file write is the fixed 409.
  const unb = await ctx.createAccount('p14unbound', 'p14.unbound', 'Phase Fourteen Unbound Admin', 'admin');
  const sameBody = (r) => r.status === 409 && JSON.stringify(r.json) === JSON.stringify(DEAL_REQUIRED);
  const uMedia = await ctx.api(unb, 'POST', '/api/media', { fileName: 'unbound.png', fileData: 'data:image/png;base64,' + PNG_B64, kind: 'image/png' });
  ctx.check('unbound admin: POST /api/media is 409 with exactly the dealRequired body', sameBody(uMedia), { status: uMedia.status, body: uMedia.json });
  const uSlide = await ctx.api(unb, 'POST', '/api/slides/upload', { filename: 'unbound.html', type: 'text/html', content: '<p>x</p>' });
  ctx.check('unbound admin: POST /api/slides/upload is 409 with exactly the dealRequired body', sameBody(uSlide), { status: uSlide.status, body: uSlide.json });
  const uComm = await ctx.api(unb, 'POST', '/api/communications/send', {
    sender: 'IMO', senderRole: 'Admin', recipientType: 'all', recipientId: 'all', recipientEmail: 'all@te.com',
    recipientName: 'All', subject: 'P14 unbound', template: 'custom', body: 'x',
  });
  ctx.check('unbound admin: POST /api/communications/send is 409 with exactly the dealRequired body', sameBody(uComm), { status: uComm.status, body: uComm.json });
  const uDelMedia = await ctx.api(unb, 'DELETE', '/api/media/' + media.id);
  ctx.check('unbound admin: DELETE /api/media/:id is 409 and the deal-A file survives', sameBody(uDelMedia) && fs.existsSync(onDisk),
    { status: uDelMedia.status, body: uDelMedia.json, fileStillThere: fs.existsSync(onDisk) });
  const uDelComm = comm ? await ctx.api(unb, 'DELETE', '/api/communications/' + comm.id) : null;
  if (uDelComm) ctx.check('unbound admin: DELETE /api/communications/:id is 409', sameBody(uDelComm), { status: uDelComm.status, body: uDelComm.json });
  const uRead = await getFile(ctx, unb, media.url);
  ctx.check('unbound admin: GET /api/files/media/<name> is 404 (no deal, no lookup)', uRead.status === 404 && !uRead.buf.equals(png), uRead.status);

  ctx.check('public/ is byte-identical at the end of the scenario (sha256 tree hash)', ctx.publicHash() === publicBefore);
}

module.exports = { dealFilesReal, __lanes: ['real'] };
