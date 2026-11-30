'use strict';
// PB29 residual (a): a member who deep-links to an admin-only Settings pane (/settings/users, /settings/status)
// must not mount that pane before the profile says administrator. The redirect that moves them to Appearance
// waits for the profile; the pane itself is gated on isAdmin. Source-contract checks, as in not-found-1469.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const shell = fs.readFileSync(path.join(__dirname, '../../src/components/SettingsShell.tsx'), 'utf8');

test('the Users and Service status panes are not in the unconditional section list (a member never mounts them)', () => {
  const list = shell.match(/\{\[([^\]]*)\]\.includes\(section\) \|\| \(\['users', 'status'\]\.includes\(section\) && isAdmin\) \? \(/);
  assert.ok(list, 'the SettingsView branch must gate users/status on isAdmin');
  assert.doesNotMatch(shell.slice(shell.indexOf('<SettingsPanelBoundary>'), shell.indexOf('<SettingsPanelBoundary>') + 900), /\['security', 'users'/);
});

test('the admin-only panes stay gated on isAdmin, and the redirect for a member waits for the profile', () => {
  assert.match(shell, /if \(profileKnown && !groups\.some\(\(g\) => g\.items\.some\(\(\[id\]\) => id === section\)\)\) \{ setSection\('appearance'\); props\.onSection\?\.\('appearance', \{ replace: true \}\); \}/);
  assert.match(shell, /section === 'machines' && isAdmin \?/);
  assert.match(shell, /section === 'address' && isAdmin \?/);
  assert.match(shell, /section === 'backups' && isAdmin \?/);
  assert.match(shell, /section === 'capabilities' && isAdmin \?/);
});
