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

// ── SSR helper: real v2 components, rendered with the providers a screen needs ──────────────

async function withV2(fn) {
  const { createServer } = require('./vite-ssr-server.cjs');
  const server = await createServer({ configFile: false, root: ROOT, server: { middlewareMode: true }, appType: 'custom', plugins: [(await import('@vitejs/plugin-react')).default()] });
  global.window = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  global.document = { documentElement: { dataset: {}, lang: '' }, addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' };
  global.localStorage = global.window.localStorage;
  Object.defineProperty(global, 'navigator', { value: { language: 'en-GB', languages: ['en-GB'], platform: 'MacIntel' }, configurable: true, writable: true });
  try {
    const React = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    const load = (p) => server.ssrLoadModule(p);
    const { UnfinishedOverride } = await load('/src/v2/lib/unfinished.tsx');
    const { ShellContext } = await load('/src/v2/shell/shell-context.tsx');
    const { TooltipProvider } = await load('/src/v2/components/ui/tooltip.tsx');
    const shell = { isMobile: false, isTablet: false, inspectorOpen: false, setInspectorOpen() {}, openHistory() {}, openSettings() {}, layout: { agentMode: 'briefing', modeSwitch: 'composer', suggestions: 'show', quickPills: 'show', inspector: 'auto', density: 'comfortable', rail: [] }, setLayout() {} };
    /** Renders `element` with the switch pinned ON or OFF. */
    const render = (element, unfinished) => renderToStaticMarkup(
      React.createElement(UnfinishedOverride, { value: unfinished },
        React.createElement(ShellContext.Provider, { value: shell },
          React.createElement(TooltipProvider, null, element))));
    return await fn({ React, load, render });
  } finally {
    delete global.window; delete global.document; delete global.localStorage; delete global.navigator;
    await server.close();
  }
}
module.exports.withV2 = withV2;

// ── 2. Shell: nav, pills, Chat home, composer menu, reduce motion ─────────────────────────────

test('surfaces and quick actions with nothing real behind them are hidden, and a hidden surface falls back to Chat', () => {
  const { surfaceVisible, resolveSurface, quickActionVisible } = model();
  const off = { unfinished: false, agentsAvailable: false, isAdmin: false, diaryEnabled: true };
  assert.equal(surfaceVisible('agents', off), false, 'a member with no Agents backend does not see Agents');
  assert.equal(resolveSurface('agents', off), 'chat');
  assert.equal(surfaceVisible('agents', { ...off, agentsAvailable: true }), true, 'the backend answers');
  assert.equal(surfaceVisible('agents', { ...off, isAdmin: true }), true, 'an administrator keeps the live code tasks');
  assert.equal(surfaceVisible('agents', { ...off, unfinished: true }), true);
  assert.equal(surfaceVisible('diary', { ...off, diaryEnabled: false }), false, 'Diary switched off for the account');
  assert.equal(resolveSurface('diary', { ...off, diaryEnabled: false }), 'chat');
  assert.equal(surfaceVisible('diary', { ...off, diaryEnabled: false, unfinished: true }), true);
  for (const s of ['chat', 'projects', 'engine']) assert.equal(surfaceVisible(s, off), true, s);
  assert.equal(resolveSurface('engine', off), 'engine');
  assert.equal(quickActionVisible('new', off), true);
  assert.equal(quickActionVisible('scheduled', off), false, 'nothing can be scheduled yet');
  assert.equal(quickActionVisible('brief', off), false);
  assert.equal(quickActionVisible('brief', { ...off, agentsAvailable: true }), true);
  assert.equal(quickActionVisible('scheduled', { ...off, unfinished: true }), true);
});

test('rail, mobile tabs and route use the same visibility rules, and a hidden deep link is rewritten to Chat', () => {
  const rail = read('shell', 'Rail.tsx');
  assert.match(rail, /surfaceVisible\(s, facts\)/);
  assert.match(rail, /TOP_ACTIONS\.filter\(\(a\) => quickActionVisible\(a\.id, facts\)\)/);
  assert.match(rail, /onClick=\{\(\) => nav\('projects', p\.id\)\}/, 'a project row opens that project');
  const shell = read('shell', 'AppShell.tsx');
  assert.match(shell, /resolveSurface\(urlSurface, facts\)/);
  assert.match(shell, /TABS\.filter\(\(s\) => surfaceVisible\(s, facts\)\)/);
  assert.match(shell, /window\.location\.replace\('#\/chat'\)/);
});

test('top-bar pills: OFF shows no Remote Browser pill and no Engine pill while the model is up; ON keeps both', async () => {
  await withV2(async ({ React, load, render }) => {
    const { QuickToggles } = await load('/src/v2/components/QuickToggles.tsx');
    const off = render(React.createElement(QuickToggles), false);
    assert.doesNotMatch(off, /Remote Browser/);
    assert.doesNotMatch(off, /Engine/);
    assert.equal(off, '', 'engine state is not known yet, so nothing is drawn');
    const on = render(React.createElement(QuickToggles), true);
    assert.match(on, /Remote Browser/);
    assert.match(on, /Engine/);
  });
});

test('Chat home: OFF has generic starters and no Chat | Agent segment or owner-life rows; ON keeps the samples', () => {
  const chat = read('surfaces', 'Chat.tsx');
  assert.match(chat, /\(unfinished \? SUGGESTIONS : STARTERS\)\.map/);
  assert.match(chat, /unfinished && layout\.modeSwitch !== 'hidden' && !segmentInTopbar && <ModeSegment \/>/);
  assert.match(chat, /const segmentInTopbar = unfinished && layout\.modeSwitch === 'topbar'/);
  const starters = chat.slice(chat.indexOf('export const STARTERS'), chat.indexOf('];', chat.indexOf('export const STARTERS')));
  assert.doesNotMatch(starters, /HomeLab|meals|Wi-Fi/);
});

test('composer + menu: OFF has only "Tools and connections"; ON keeps the disabled placeholders', async () => {
  const composer = read('components', 'Composer.tsx');
  assert.match(composer, /unfinished \? \(/);
  assert.match(composer, /openSettings\('Integrations'\)[\s\S]*Tools and connections/);
  const dialog = read('shell', 'SettingsDialog.tsx');
  assert.match(dialog, /includes\(category\)\) setCat\(category as/);
});

test('Settings: Reduce motion is a working switch (stored with the appearance, applied as data-motion), and Layout hides the agent pieces when OFF', () => {
  const dialog = read('shell', 'SettingsDialog.tsx');
  assert.match(dialog, /<Switch aria-label="Reduce motion" checked=\{appearance\.reduceMotion\} onCheckedChange=\{\(v\) => set\('reduceMotion', v\)\}/);
  assert.match(read('shell', 'theme.ts'), /if \(appearance\.reduceMotion\) ds\.motion = 'reduce'; else delete ds\.motion;/);
  assert.match(fs.readFileSync(path.join(V2, 'tokens.css'), 'utf8'), /:root\[data-motion="reduce"\][\s\S]*--dur-fast: 0ms/);
  assert.match(dialog, /\{unfinished && \(\s*<Section title="Agent workspace mode"/);
  assert.match(dialog, /\{unfinished && <Segmented label="Chat \| Agent switcher"/);
  assert.match(read('shell', 'theme.ts'), /radius: 'default', reduceMotion: false,/, 'the default is off');
});
