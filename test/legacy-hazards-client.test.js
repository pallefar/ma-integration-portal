// SAFE-08 client side (Phase 14, plan 14-08, D-14-08).
//
// The server half (plan 14-07) refuses / unmounts the legacy admin routes. These rows prove
// the CLIENT never offers them:
//   * the "Portable IMO App Package" card (whole-tree zip download) is gone in every mode;
//   * the DEMO/CUSTOM pill, the custom-M&A reset card and the DB-migration card ship hidden
//     (data-custom-lane-only + inline display:none) and are revealed only where the server's
//     `access.customLane` AND `access.configWrite` allow it; their handlers do nothing without
//     customLane.
//
// Static scans use comment-stripped source; behaviour rows run the REAL function source in
// node:vm against a recording fake DOM (the pattern of test/client-authz-hiding.test.js). The
// server rows boot the real app against isolated MA_* temp stores, never data/*.db.
//
// node:test - run via `node --test test/legacy-hazards-client.test.js`.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const readPublic = (...segs) => fs.readFileSync(path.join(PUBLIC, ...segs), 'utf8');
const ADMIN_HTML = readPublic('admin.html');
const PMO_HTML = readPublic('pmo.html');
const ADMIN_SRC = readPublic('js', 'admin.js');
const PMO_SRC = readPublic('js', 'pmo.js');

/** Markup without HTML comments (a removed card must not survive as a comment either). */
const stripHtmlComments = (html) => html.replace(/<!--[\s\S]*?-->/g, '');

// ================================================== Task 1: the Portable card is gone
test('D-14-08 (a): admin.html carries no Portable package card and no whole-tree download link', () => {
  for (const [name, src] of [['admin.html (raw)', ADMIN_HTML], ['admin.html (no comments)', stripHtmlComments(ADMIN_HTML)]]) {
    assert.ok(!/Portable IMO App Package/i.test(src), `${name}: card heading`);
    assert.ok(!/download-zip/.test(src), `${name}: /api/admin/download-zip reference`);
    assert.ok(!/Download Portable App Zip/i.test(src), `${name}: button label`);
    assert.ok(!/start\.command/.test(src), `${name}: the zip's run instructions`);
  }
});

test('D-14-08 (a): admin.js no longer looks the zip link up, in code or in a comment', () => {
  assert.ok(!/download-zip/.test(ADMIN_SRC), 'no /api/admin/download-zip reference left in admin.js');
  assert.ok(!/zipLink|zipCard/.test(ADMIN_SRC), 'no leftover zip-card variable');
});

test('D-14-08 (a): no served client file references the whole-tree package route', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === 'vendor' || ent.name === 'node_modules') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(full); continue; }
      if (!/\.(html|js|css)$/.test(ent.name)) continue;
      if (/download-zip/.test(fs.readFileSync(full, 'utf8'))) offenders.push(path.relative(PUBLIC, full));
    }
  };
  walk(PUBLIC);
  assert.deepStrictEqual(offenders, []);
});

test('D-14-08 (a): admin.html stays balanced after the card block is removed', () => {
  const html = stripHtmlComments(ADMIN_HTML);
  const opens = (html.match(/<div[\s>]/g) || []).length;
  const closes = (html.match(/<\/div>/g) || []).length;
  assert.strictEqual(opens, closes, '<div> / </div> balance');
  // the neighbours of the removed card are still there, in order
  const ted = html.indexOf('TE TEd Bypass');
  const rag = html.indexOf('AI RAG PDF Trainer');
  assert.ok(ted > 0 && rag > ted, 'TEd card then the RAG trainer card, nothing between them but markup');
});
