// Phase 14 plan 14-10 - staticGuard: PRD acceptance 3 (D-14-06) in a REAL Chromium.
//
// real       every spelling of the legacy file trees - /sent_emails (incl. the tracked
//            showcase e-mail), /uploads, /uploads/slides - is a fixed 404 text/plain
//            `Not found`: never the bytes, never index.html markup. The raw request
//            line is sent through node:http (no client-side normalisation, the way the
//            Phase 14 unit matrix does) for GET and HEAD, anonymous AND signed-in, and
//            the canonical URL is also driven through the browser (page.goto) so the
//            browser-visible document is plain text. Positive controls prove the
//            application itself is served (the 404s are the guard, not a dead server).
// dev        the tracked showcase e-mail is served anonymously, byte-identical to the
// demo-open  committed git blob (the legacy mounts are untouched); `/uploads/foo` is
//            NOT the guard's fixed answer.
//
// A symlink alias spelling needs a symlink planted inside the repository's public/
// tree; that row lives in test/static-guard.test.js (it runs against a temp public/),
// not here: this scenario never writes into the repository.

'use strict';

const http = require('http');

const SHOWCASE = 'comm_1783454326531.html';
const SHOWCASE_URL = '/sent_emails/' + SHOWCASE;
const SHOWCASE_BLOB = 'HEAD:public/sent_emails/' + SHOWCASE;

// The acceptance-3 spellings (PRD) plus the Windows / identity quirks the 14-05 unit
// matrix covers. Each is sent byte for byte.
const SPELLINGS = [
  SHOWCASE_URL,
  SHOWCASE_URL + '?v=1',
  '/SENT_EMAILS/' + SHOWCASE,
  '/Sent_Emails/' + SHOWCASE,
  '/%73ent_emails/' + SHOWCASE,
  '/sent_emails%2F' + SHOWCASE,
  '/js/../sent_emails/' + SHOWCASE,
  '/js/%2e%2e/sent_emails/' + SHOWCASE,
  '//sent_emails//' + SHOWCASE,
  '/sent_emails./' + SHOWCASE,
  '/sent_emails%20/' + SHOWCASE,
  '/sent_emails%5C' + SHOWCASE,
  '/sent_emails::$DATA/' + SHOWCASE,
  '/SENT_E~1/' + SHOWCASE,
  '/%C5%BFent_emails/' + SHOWCASE,
  '/sent_emails',
  '/sent_emails/',
  '/uploads',
  '/uploads/',
  '/uploads/foo',
  '/UPLOADS/foo',
  '/%75ploads/slides/x.html',
  '/js/../uploads/foo',
  '/uploads/slides/1_aa_probe.html',
];

function rawRequest(base, rawPath, method, cookie) {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    const headers = { Accept: '*/*', 'Accept-Encoding': 'identity' };
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ host: u.hostname, port: Number(u.port), method, path: rawPath, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('request timed out')));
    req.end();
  });
}

const looksLikeApp = (buf) => /<!doctype html|<html|<body|<script/i.test(buf.toString('utf8', 0, 4096));

async function staticGuard(ctx) {
  const blob = ctx.gitShow(SHOWCASE_BLOB);

  if (ctx.lane === 'real') {
    const fx = await ctx.fixture();
    let bad = 0;
    for (const spelling of SPELLINGS) {
      for (const method of ['GET', 'HEAD']) {
        const r = await rawRequest(ctx.base, spelling, method, null);
        const type = String(r.headers['content-type'] || '');
        const ok = r.status === 404 && /^text\/plain/i.test(type)
          && (method === 'HEAD' ? r.body.length === 0 : r.body.toString('utf8').trim() === 'Not found')
          && !r.body.equals(blob) && !looksLikeApp(r.body);
        if (!ok) bad++;
        ctx.check(`anonymous ${method} ${spelling} -> 404 text/plain, no bytes, no index.html`, ok,
          { status: r.status, type, bytes: r.body.length, body: method === 'HEAD' ? '' : r.body.toString('utf8').slice(0, 40) });
      }
    }
    ctx.check(`all ${SPELLINGS.length * 2} anonymous probes (GET + HEAD) refused`, bad === 0, { failed: bad });

    // The same answer for a signed-in staff member and for the admin.
    for (const who of ['il', 'admin']) {
      const r = await rawRequest(ctx.base, SHOWCASE_URL, 'GET', fx.users[who].cookie);
      ctx.check(`${who} (signed in, bound to deal A) GET ${SHOWCASE_URL} -> the same fixed 404`,
        r.status === 404 && /^text\/plain/i.test(String(r.headers['content-type'] || '')) && r.body.toString('utf8').trim() === 'Not found' && !looksLikeApp(r.body),
        { status: r.status });
    }

    // Positive controls: the application is served; only the legacy trees are not.
    for (const p of ['/index.html', '/js/transitions.js']) {
      const r = await rawRequest(ctx.base, p, 'GET', null);
      ctx.check(`positive control ${p} is served (200)`, r.status === 200 && r.body.length > 100, { status: r.status, bytes: r.body.length });
    }

    // What the browser shows.
    const page = await ctx.newPage({ cookies: [] });
    const nav = await page.goto(ctx.base + SHOWCASE_URL, { waitUntil: 'load' });
    const info = await page.evaluate(() => ({
      contentType: document.contentType,
      text: (document.body ? document.body.innerText : '').trim().slice(0, 40),
      scripts: document.scripts.length,
      title: document.title,
    }));
    ctx.check('browser: /sent_emails/<showcase e-mail> is a 404 plain-text document reading `Not found`',
      !!nav && nav.status() === 404 && /^text\/plain/i.test(info.contentType) && info.text === 'Not found' && info.scripts === 0, { status: nav ? nav.status() : null, info });
    await ctx.shot(page, 'p14-static-guard-sent-emails-real', 55);
    const nav2 = await page.goto(ctx.base + '/uploads/foo', { waitUntil: 'load' });
    const info2 = await page.evaluate(() => ({ contentType: document.contentType, text: (document.body ? document.body.innerText : '').trim().slice(0, 40) }));
    ctx.check('browser: /uploads/foo is a 404 plain-text document reading `Not found` (never the index page)',
      !!nav2 && nav2.status() === 404 && /^text\/plain/i.test(info2.contentType) && info2.text === 'Not found', { status: nav2 ? nav2.status() : null, info: info2 });
    return;
  }

  // dev + demo-open: the legacy tree is untouched, byte for byte.
  const anon = await rawRequest(ctx.base, SHOWCASE_URL, 'GET', null);
  ctx.check(`${ctx.lane}: anonymous GET ${SHOWCASE_URL} answers 200 text/html`,
    anon.status === 200 && /^text\/html/i.test(String(anon.headers['content-type'] || '')), { status: anon.status, type: anon.headers['content-type'] });
  ctx.check(`${ctx.lane}: the served bytes equal the committed git blob (${blob.length} bytes)`, anon.body.equals(blob),
    { served: anon.body.length, committed: blob.length });
  const head = await rawRequest(ctx.base, SHOWCASE_URL, 'HEAD', null);
  ctx.check(`${ctx.lane}: HEAD answers 200 with no body`, head.status === 200 && head.body.length === 0, head.status);
  const foo = await rawRequest(ctx.base, '/uploads/foo', 'GET', null);
  ctx.check(`${ctx.lane}: /uploads/foo is not the real-mode guard answer (no rule outside real mode)`,
    !(foo.status === 404 && foo.body.toString('utf8').trim() === 'Not found' && /^text\/plain/i.test(String(foo.headers['content-type'] || ''))),
    { status: foo.status, type: foo.headers['content-type'] });
  const page = await ctx.newPage({ cookies: [] });
  const nav = await page.goto(ctx.base + SHOWCASE_URL, { waitUntil: 'load' });
  ctx.check(`${ctx.lane}: browser navigation to the tracked e-mail answers 200`, !!nav && nav.status() === 200, nav ? nav.status() : 'no response');
  await ctx.shot(page, 'p14-static-guard-sent-emails-' + ctx.lane, 55);
}

module.exports = { staticGuard, __lanes: ['real', 'dev', 'demo-open'] };
