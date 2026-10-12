// ISO-01 / D-07 / T-03-01: real-deal databases (data/deals/<id>.db), the live
// session store (data/runtime.db) and the compliance audit trail
// (data/audit.db) must NEVER reach git. This must be proven BEFORE any of those
// files can exist — Phase 3 Plan 01 lands the exclusion list before Plan 02
// creates the first such file, exactly the way Phase 1 pre-empted the .db
// artifact family before wave 2 created data/ma-portal.db (see 01-01-PLAN.md
// Task 3).
//
// Phase 14 / D-14-08 (plan 14-07): the admin `download-zip` export used to be
// the SECOND way such a file could leave the host (its `-x` exclusion list was
// asserted here). The route was removed, so those assertions became ONE
// structural proof that NO archive export exists; every .gitignore assertion
// below is unchanged.
//
// node:test — Node's built-in runner, zero new dependency. Run via
// `node --test` (bare) or `npm test`.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const GITIGNORE_PATH = path.join(__dirname, '..', '.gitignore');
const SERVER_PATH = path.join(__dirname, '..', 'server.js');

function gitignoreLines() {
  return fs.readFileSync(GITIGNORE_PATH, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

test('db-artifact-exclusion: .gitignore excludes data/runtime.db*, data/audit.db*, data/deals/', () => {
  const nonCommentLines = gitignoreLines();

  assert.ok(
    nonCommentLines.includes('data/runtime.db*'),
    '.gitignore must have "data/runtime.db*" on its own non-comment line — live session store must never be committed'
  );
  assert.ok(
    nonCommentLines.includes('data/audit.db*'),
    '.gitignore must have "data/audit.db*" on its own non-comment line — compliance audit trail must never be committed'
  );
  assert.ok(
    nonCommentLines.includes('data/deals/'),
    '.gitignore must have "data/deals/" on its own non-comment line — every real-deal database (MNPI) must never be committed'
  );
});

// D-14-08 (a) (replaces the three download-zip `-x` list assertions): there is
// no archive export of the host at all — no shell-out to an archiver and no
// route for the old path — so there is no exclusion list left to keep in step
// with the .gitignore families above and below.
test('db-artifact-exclusion: no archive export exists (no `zip -r` shell-out, no download-zip route)', () => {
  const contents = fs.readFileSync(SERVER_PATH, 'utf8');
  // Line-anchored comment stripping: the `-x` glob strings of the removed
  // command (`"node_modules/*"` ... `"*/.DS_Store"`) would defeat a naive
  // block-comment regex and hide the very text this test looks for.
  const code = contents
    .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
  assert.ok(!/zip\s+-r/.test(code), 'server.js (comments stripped) must contain no `zip -r` shell-out');
  assert.ok(!/execSync\(\s*`zip/.test(code), 'server.js must not build an archive through execSync');
  assert.ok(
    !/app\.(get|post|put|patch|delete|all|use)\(\s*['"`]\/api\/admin\/download-zip/.test(code),
    'server.js must register no route for /api/admin/download-zip'
  );
});

// D-10-01 (Phase 10): the real-deal-mode data directory (MA_MODE=real default
// data/real/) holds accounts, deal databases, sessions and the audit trail —
// MNPI. It must not reach git.
test('db-artifact-exclusion: data/real/ is gitignored', () => {
  assert.ok(
    gitignoreLines().includes('data/real/'),
    '.gitignore must have "data/real/" on its own non-comment line — the real-deal data directory (MNPI) must never be committed'
  );
});

// D-12-04 (Phase 12): per-deal audit partitions (data/audit/<dealId>.db) hold full
// MNPI before/after snapshots and their file names ARE deal ids — they must not
// reach git.
test('db-artifact-exclusion: data/audit/ is gitignored', () => {
  assert.ok(
    gitignoreLines().includes('data/audit/'),
    '.gitignore must have "data/audit/" on its own non-comment line — audit partitions (MNPI) must never be committed'
  );
});
