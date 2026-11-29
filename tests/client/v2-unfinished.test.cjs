'use strict';
// "Show unfinished features" (docs/qa/v2-placeholder-audit-2026-11-29.md, v2-ia-proposal-2026-11-29.md):
// with the switch OFF (the default) nothing that looks real but does nothing is shown; with it ON the
// labelled previews return. The rules live in src/v2/lib/unfinished-model.ts (plain TypeScript, loaded
// directly); components are rendered through Vite's SSR pipeline where they can stand alone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const V2 = path.join(ROOT, 'src', 'v2');
const read = (...p) => fs.readFileSync(path.join(V2, ...p), 'utf8');
const model = () => require(path.join(V2, 'lib', 'unfinished-model.ts'));

// ── 1. The switch ────────────────────────────────────────────────────────────────────────────

test('the switch defaults to OFF and only the stored text "true" turns it on', () => {
  const { parseShowUnfinished, SHOW_UNFINISHED_KEY } = model();
  assert.equal(SHOW_UNFINISHED_KEY, 'noevia.v2.showUnfinished');
  for (const raw of [null, undefined, '', 'false', '0', 'null', 'yes', '"true"']) assert.equal(parseShowUnfinished(raw), false, String(raw));
  assert.equal(parseShowUnfinished('true'), true);
});

test('the stored switch counts only for an administrator', () => {
  const { effectiveShowUnfinished } = model();
  assert.equal(effectiveShowUnfinished(true, true), true);
  assert.equal(effectiveShowUnfinished(true, false), false);
  assert.equal(effectiveShowUnfinished(false, true), false);
});

test('the hook is one small context hook that defaults to OFF, fed by one provider above the shell', () => {
  const hook = read('lib', 'unfinished.tsx');
  assert.match(hook, /createContext\(false\)/, 'a screen outside the provider sees OFF');
  assert.match(hook, /readPref<boolean>\(SHOW_UNFINISHED_PREF, false\)/, 'stored value defaults to false');
  assert.match(hook, /effectiveShowUnfinished\(stored, isAdmin\)/);
  assert.match(read('main.tsx'), /<UnfinishedProvider>[\s\S]*<AppShell \/>/);
});

test('Settings has an Advanced group with the toggle, for administrators only', () => {
  const dialog = read('shell', 'SettingsDialog.tsx');
  assert.match(dialog, /'Engine', 'Advanced'\] as const/);
  assert.match(dialog, /c !== 'Advanced' \|\| isAdmin/);
  assert.match(dialog, /cat === 'Advanced' \? <AdvancedPane \/>/);
  const panes = read('shell', 'SettingsPanes.tsx');
  assert.match(panes, /export function AdvancedPane[\s\S]*Show unfinished features[\s\S]*<Switch aria-label="Show unfinished features" checked=\{on\} onCheckedChange=\{setOn\}/);
});
