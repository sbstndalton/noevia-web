'use strict';
// A failed sign-out in the v2 account menu must be reported, not left as an unhandled promise rejection.
// The menu item is radix-driven, so this checks the wiring in the source: every signOut() call from the
// menu has a catch that shows the existing translated message (account.signOutError, already in en-GB).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const rail = fs.readFileSync(path.join(root, 'src/v2/shell/Rail.tsx'), 'utf8');
const enGB = fs.readFileSync(path.join(root, 'src/i18n/en-GB.ts'), 'utf8');

test('the account menu sign-out reports a failure instead of leaving it unhandled', () => {
  const calls = [...rail.matchAll(/signOut\(\)/g)];
  assert.ok(calls.length >= 1, 'the account menu no longer calls signOut()');
  const item = rail.match(/<DropdownMenuItem onSelect=\{\(\) => void signOut\(\)\}>/);
  assert.equal(item, null, 'the Sign out item still fires signOut() with no catch');
  assert.match(rail, /signOut\(\)\.catch\(\(\) => window\.alert\(t\('account\.signOutError'\)\)\)/);
});

test('the sign-out failure message exists in the en-GB source', () => {
  assert.match(enGB, /'account\.signOutError':\s*'Could not sign out\. Please retry\.'/);
});
