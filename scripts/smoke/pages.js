// Page registry for the browser smoke harness (scripts/smoke/run.js, QUAL-02).
//
// THIS is the only file a later phase edits to put a new page under smoke
// coverage: append one entry, never touch run.js.
//
// Entry shape:
//   name       short id, used by `--pages a,b` and the printed table
//   path       URL path served by the isolated real-deal server
//   as         'anonymous' | 'il' | 'admin'
//                anonymous  no session (login page)
//                il         an Integration Lead account (role hrbp), a member
//                           of the harness's synthetic deal, deal selected
//                admin      the bootstrap admin (rotated), no deal bound
//   widths     viewport widths to visit; height follows (1440 -> 900, 390 -> 844)
//   afterLoad  optional async (page) => void — drive the page to the state that
//              should be measured (open a tab, expand a panel) before axe runs
//   allow      optional [{ url: RegExp, status?: number }] — same-origin
//              responses >= 400 that are EXPECTED for this page. Empty by
//              default: every other 4xx/5xx raised by the page load fails the run.
//   allowConsole  optional [RegExp] — console.error texts that are EXPECTED for
//              this page (matched ones are reported as notes, not failures).
//              The shared KNOWN_CONSOLE list is merged in by withDefaults().
//   landmarks  optional CSS selectors that must each match something in the
//              rendered page. Default ['main'].
//
// The array is passed through withDefaults() at the bottom, which merges the shared
// KNOWN_CONSOLE allow-list into every entry — just append plain objects.

'use strict';

// Pre-existing, site-wide console errors the harness tolerates (each one is a
// finding owned by a later phase — delete the entry when the cause is fixed,
// so the harness starts failing on it again).
const KNOWN_CONSOLE = [
  // public/css/style.css @imports https://fonts.googleapis.com/..., which the
  // served CSP (server.js) rejects under connect-src: one console.error per
  // page load on every page. Tracked for the accessibility/UI phase; the
  // fonts fall back to the system stack.
  /fonts\.googleapis\.com[\s\S]*Content Security Policy/,
];

function withDefaults(entry) {
  return Object.assign({}, entry, { allowConsole: KNOWN_CONSOLE.concat(entry.allowConsole || []) });
}

module.exports = [
  {
    name: 'login',
    path: '/login.html',
    as: 'anonymous',
    widths: [1440, 390],
    // public/login.html ships no <main>/<header> landmark at all. That is a
    // finding for the accessibility phase (axe reports it as "landmark-one-main"
    // / "region"), not something this harness can paper over, so the landmark
    // requirement is empty here rather than failing every run.
    landmarks: [],
  },
  {
    // The deal home: dashboard.html loads deal-home.js for the signed-in IL.
    name: 'dashboard', path: '/dashboard.html', as: 'il', widths: [1440, 390],
  },
  { name: 'execution', path: '/execution.html', as: 'il', widths: [1440, 390] },
  { name: 'due-diligence', path: '/due-diligence.html', as: 'il', widths: [1440, 390] },
  { name: 'org', path: '/org.html', as: 'il', widths: [1440, 390] },
  {
    // admin.html opens on the Projects tab; the Users tab (ACCT-01) is what
    // gets measured: reveal it, then wait for its table.
    name: 'admin-users',
    path: '/admin.html',
    as: 'admin',
    widths: [1440, 390],
    afterLoad: async (page) => {
      await page.waitForSelector('#admin-tab-btn-users', { state: 'visible', timeout: 15000 });
      await page.click('#admin-tab-btn-users');
      await page.waitForSelector('#users-list .au-table', { timeout: 10000 });
      await page.waitForSelector('#tab-users.active', { timeout: 5000 });
    },
  },
  {
    // Phase 14 (SAFE-08 / D-14-08): the real-deal admin console's Settings tab. The
    // DEMO/CUSTOM pill, the custom-M&A reset card and the database-migration card
    // ship hidden and appear only where the server grants `customLane` (never in
    // real mode), and the "Portable IMO App Package" card is gone in every mode.
    // Reveal the tab, let the access probe settle, then throw when any of them is
    // visible or any text of the removed card is on the page.
    name: 'admin-settings',
    path: '/admin.html',
    as: 'admin',
    widths: [1440, 390],
    afterLoad: async (page) => {
      await page.waitForSelector('.admin-tab-btn[data-tab="system"]', { state: 'attached', timeout: 15000 });
      await page.locator('.admin-tab-btn[data-tab="system"]').first().evaluate((el) => el.click());
      await page.waitForFunction(() => {
        const t = document.getElementById('tab-system');
        return !!t && getComputedStyle(t).display !== 'none';
      }, null, { timeout: 15000 });
      await page.waitForFunction(() => !!window.maAccessReady, null, { timeout: 15000 });
      await page.evaluate(() => window.maAccessReady);
      await page.waitForTimeout(1200); // settings fetch + reveal + header rebuild settle
      const seen = await page.evaluate(() => {
        const visible = (el) => {
          if (!el) return false;
          for (let p = el; p && p !== document.body; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          }
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const out = [];
        if (visible(document.getElementById('demo-mode-switcher-container'))) out.push('DEMO/CUSTOM pill visible');
        if (visible(document.getElementById('admin-custom-ma-card'))) out.push('custom-M&A card visible');
        if (visible(document.getElementById('admin-db-migration-card'))) out.push('database-migration card visible');
        const text = (document.body.innerText || '') + (document.body.textContent || '');
        if (text.indexOf('Portable IMO App Package') !== -1) out.push('Portable IMO App Package text present');
        if (document.querySelector('a[href="/api/admin/download-zip"]')) out.push('download-zip link present');
        return out;
      });
      if (seen.length) throw new Error('admin-settings: ' + seen.join('; '));
    },
  },
  {
    // Phase 14 (SAFE-04 / D-14-02 / D-14-03): the Integration Lead's ledger link to a
    // stored communication. The deal home (dashboard.html) renders no communications
    // list for a deal-bound session (plan 14-02, deviation 1), so the IL's own ledger
    // is the Communications tab of the admin console (hrbp may open admin.html, D-02).
    // Send a comm through an in-page fetch, reload so the ledger renders it, click its
    // target=_blank link and throw unless the popup answers 200 with the comm CSP
    // (that is, the SameSite=Strict session cookie reached the new tab).
    name: 'comm-link',
    path: '/admin.html',
    as: 'il',
    widths: [1440, 390],
    afterLoad: async (page) => {
      const COMM_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'";
      const subject = 'Smoke comm link ' + Date.now().toString(36);
      const sent = await page.evaluate(async (subj) => {
        const res = await fetch('/api/communications/send', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender: 'Integration Leadership Team', senderRole: 'Integration Leader', recipientType: 'all', recipientId: 'all',
            recipientEmail: 'all@te.com', recipientName: 'All Legacy Employees', subject: subj, template: 'custom',
            body: 'Synthetic body for the Phase 14 smoke entry.',
          }),
        });
        let json = null;
        try { json = await res.json(); } catch (e) { /* non-JSON */ }
        return { status: res.status, path: json && json.communication && json.communication.htmlEmailPath };
      }, subject);
      if (sent.status !== 201 || !/^\/api\/files\/communications\/comm_[a-z0-9]+\.html$/.test(sent.path || '')) {
        throw new Error('comm-link: send answered ' + sent.status + ' ' + (sent.path || '(no path)'));
      }
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.admin-tab-btn[data-tab="communication"]', { state: 'attached', timeout: 15000 });
      await page.locator('.admin-tab-btn[data-tab="communication"]').first().evaluate((el) => el.click());
      const link = page.locator('#comm-ledger-container a[target="_blank"][href="' + sent.path + '"]').first();
      await link.waitFor({ state: 'attached', timeout: 20000 });
      await link.scrollIntoViewIfNeeded();
      const seen = [];
      const onResponse = (r) => { if (r.url().endsWith(sent.path)) seen.push(r); };
      page.context().on('response', onResponse);
      try {
        const [popup] = await Promise.all([
          page.waitForEvent('popup', { timeout: 15000 }),
          link.click({ timeout: 15000 }),
        ]);
        await popup.waitForLoadState('load', { timeout: 15000 }).catch(() => { /* tiny document */ });
        const res = seen[seen.length - 1];
        if (!res) throw new Error('comm-link: the popup made no document request');
        const headers = await res.allHeaders();
        if (res.status() !== 200) throw new Error('comm-link: the popup answered ' + res.status() + ' (session not carried?)');
        if (headers['content-security-policy'] !== COMM_CSP) {
          throw new Error('comm-link: the popup CSP was ' + (headers['content-security-policy'] || '(absent)'));
        }
        const text = await popup.locator('body').innerText({ timeout: 10000 }).catch(() => '');
        if (text.indexOf(subject) === -1) throw new Error('comm-link: the subject is not visible in the popup');
        await popup.close();
      } finally {
        page.context().off('response', onResponse);
      }
    },
  },
  {
    // Phase 14 (SAFE-04 / D-14-04): a slide in the deal file store opens in the
    // sandboxed overlay WITH the viewer's session. The harness admin is unbound, so
    // bind the harness deal for the duration of the check, upload a plain HTML slide,
    // open it through the real window.openHtmlSlide() and wait for a non-blank
    // sandboxed frame; `finally` restores the unbound session, and this entry is
    // registered LAST so no other entry can inherit the binding.
    name: 'deal-slide-overlay',
    path: '/admin.html',
    as: 'admin',
    widths: [1440, 390],
    afterLoad: async (page) => {
      const post = (url, body) => page.evaluate(async ([u, b]) => {
        const res = await fetch(u, {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
        });
        let json = null;
        try { json = await res.json(); } catch (e) { /* non-JSON */ }
        return { status: res.status, json };
      }, [url, body]);
      let bound = false;
      try {
        const deals = await page.evaluate(async () => {
          const res = await fetch('/api/deals', { credentials: 'same-origin' });
          return res.ok ? res.json() : null;
        });
        const list = Array.isArray(deals) ? deals : (deals && Array.isArray(deals.deals) ? deals.deals : []);
        const deal = list.find((d) => d && /Smoke synthetic deal/.test(d.name || '')) || list[0];
        if (!deal || !deal.id) throw new Error('deal-slide-overlay: no deal to bind');
        const sel = await post('/api/deals/select', { dealId: deal.id });
        if (sel.status !== 200) throw new Error('deal-slide-overlay: deal select answered ' + sel.status);
        bound = true;
        const marker = 'Smoke deal slide ' + Date.now().toString(36);
        const html = '<!doctype html><html><head><meta charset="utf-8"><title>Smoke deal slide</title></head>'
          + '<body><h1 id="smoke-slide-marker">' + marker + '</h1></body></html>';
        const up = await post('/api/slides/upload', { filename: 'smoke-deal-slide.html', type: 'text/html', content: html });
        const url = up.json && up.json.url;
        if (up.status !== 200 || !/^\/api\/files\/slides\/slidefile_[a-z0-9]+\.html$/.test(url || '')) {
          throw new Error('deal-slide-overlay: upload answered ' + up.status + ' ' + (url || '(no url)'));
        }
        const opened = await page.evaluate(([u, l]) => {
          if (typeof window.openHtmlSlide !== 'function') return false;
          window.openHtmlSlide(u, l);
          return true;
        }, [url, 'Smoke deal slide']);
        if (!opened) throw new Error('deal-slide-overlay: window.openHtmlSlide is not defined');
        const frameEl = page.locator('#html-slide-overlay iframe.slide-overlay-frame');
        await frameEl.waitFor({ state: 'attached', timeout: 15000 });
        const sandbox = await frameEl.getAttribute('sandbox');
        if (sandbox !== 'allow-scripts') throw new Error('deal-slide-overlay: sandbox attribute was ' + sandbox);
        const frame = await (await frameEl.elementHandle()).contentFrame();
        if (!frame) throw new Error('deal-slide-overlay: no frame content');
        await frame.waitForSelector('#smoke-slide-marker', { timeout: 15000 });
        const text = await frame.evaluate(() => (document.body ? document.body.innerText : ''));
        if (text.indexOf(marker) === -1) throw new Error('deal-slide-overlay: the sandboxed frame is blank');
      } finally {
        if (bound) {
          const back = await post('/api/deals/select', { dealId: null });
          if (back.status !== 200) throw new Error('deal-slide-overlay: could not restore the unbound session (' + back.status + ')');
        }
      }
    },
  },
].map(withDefaults);
