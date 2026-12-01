'use strict';
// Mobile navigation organisation: the bottom bar owns Chat, Agents, Diary and More; the mobile sidebar keeps
// only quick actions and chats; More groups Projects and Engine under Workspace and Settings under App; the
// Settings dialog has a search field and its tab strip scrolls under a title row, so the close button never covers it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '../../src', p), 'utf8');
const appShell = read('v2/shell/AppShell.tsx');
const settings = read('v2/shell/SettingsDialog.tsx');
const agents = read('v2/surfaces/Agents.tsx');

test('the mobile bottom bar is Chat, Agents, Diary and More', () => {
  assert.match(appShell, /const TABS: Surface\[\] = \['chat', 'agents', 'diary'\]/);
});

test('the mobile sidebar drops the surface links it duplicates from the bottom bar', () => {
  assert.match(appShell, /rail=\{layout\.rail\.filter\(\(e\) => e\.id !== 'surfaces'\)\}/);
});

test('More groups Projects and Engine under Workspace, and Settings under App', () => {
  assert.match(appShell, />Workspace<\/div>/);
  assert.match(appShell, />App<\/div>/);
  assert.ok(appShell.indexOf('>Workspace<') < appShell.indexOf('>App<'), 'Workspace comes before App');
});

test('the Settings dialog has a search field and a title row above its tab strip on mobile', () => {
  assert.match(settings, /aria-label="Search settings"/);
  assert.match(settings, /md:hidden">Settings</);
  assert.match(settings, /No matching settings/);
});

test('the Agents tab row scrolls rather than running off a narrow screen', () => {
  assert.match(agents, /<TabsList className="max-w-full overflow-x-auto">/);
});

test('searching settings jumps the content to the first match', () => {
  assert.match(settings, /if \(matches\.length && !matches\.includes\(cat\)\) setCat\(matches\[0\]\)/);
});
