'use strict';
// Sweep (misc): the v2 sign-in, composer, quick toggles, generative UI and Diary date read their text
// through the interface-language keys (src/i18n/en-GB.ts) and the interface locale.
// Rendering uses Vite's SSR pipeline with a German catalogue that maps every English key to "§key",
// so any English literal left in the markup fails the test. Menus and the model picker's error
// state only render when opened, so those are checked against their source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

async function render(build) {
  const { createServer } = require('./vite-ssr-server.cjs');
  const server = await createServer({ configFile: false, root: ROOT, server: { middlewareMode: true }, appType: 'custom', plugins: [(await import('@vitejs/plugin-react')).default()] });
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  global.window = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {}, localStorage: store };
  // vaul (the mobile drawer) inserts a style element through the DOM at import time.
  const node = () => ({ appendChild() {}, insertBefore() {}, setAttribute() {}, style: {} });
  global.document = { documentElement: { dataset: {}, lang: '' }, head: node(), createElement: node, createTextNode: () => ({}), getElementsByTagName: () => [node()] };
  global.localStorage = store;
  // Node defines `navigator` as a getter-only global, so a plain assignment is ignored the first time.
  Object.defineProperty(global, 'navigator', { value: { language: 'de-DE', languages: ['de-DE'], platform: 'Linux' }, configurable: true, writable: true });
  try {
    const core = await server.ssrLoadModule('/src/i18n/core.ts');
    const { EN_GB } = await server.ssrLoadModule('/src/i18n/en-GB.ts');
    core.registerCatalogue('de-DE', Object.fromEntries(Object.keys(EN_GB).map((key) => [key, `§${key}`])));
    const React = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    const mods = {
      SignIn: (await server.ssrLoadModule('/src/v2/shell/SignIn.tsx')).SignIn,
      Composer: (await server.ssrLoadModule('/src/v2/components/Composer.tsx')).Composer,
      QuickToggles: (await server.ssrLoadModule('/src/v2/components/QuickToggles.tsx')).QuickToggles,
      GenUi: (await server.ssrLoadModule('/src/v2/genui/Renderer.tsx')).GenUi,
      DiarySurface: (await server.ssrLoadModule('/src/v2/surfaces/Diary.tsx')).DiarySurface,
      ShellContext: (await server.ssrLoadModule('/src/v2/shell/shell-context.tsx')).ShellContext,
      TooltipProvider: (await server.ssrLoadModule('/src/v2/components/ui/tooltip.tsx')).TooltipProvider,
    };
    return build({ ...mods, React, html: (el) => renderToStaticMarkup(el) });
  } finally {
    delete global.window; delete global.document; delete global.localStorage; delete global.navigator;
    await server.close();
  }
}

// English copy that must no longer appear in the German render (attribute values and text).
const ENGLISH_SIGN_IN = /Sign in to Noevia|>Username<|>Password<|Signing in|>Sign in</;
const ENGLISH_COMPOSER = /aria-label="Message"|aria-label="Add"|Web search (on|off)|>Web<|Reply to Noevia|aria-label="Send"|aria-label="Stop generating"|Model Auto/;

test('sign-in renders its copy through the translation keys', () => render(({ SignIn, React, html }) => {
  const out = html(React.createElement(SignIn, { onSubmit: async () => {}, checking: false }));
  for (const key of ['signIn.title', 'signIn.username', 'signIn.password', 'signIn.submit', 'signIn.classicLink']) assert.match(out, new RegExp(`§${key.replace('.', '\\.')}`), key);
  assert.doesNotMatch(out, ENGLISH_SIGN_IN);
}));

test('composer labels, placeholder and model trigger read from keys', () => render(({ Composer, React, html }) => {
  const out = html(React.createElement(Composer, { onSend: () => {} }));
  for (const key of ['composer.replyPlaceholder', 'composer.message', 'composer.add', 'composer.webSearchOff', 'composer.web', 'composer.send', 'modelPicker.triggerAria', 'modelPicker.auto']) assert.match(out, new RegExp(`§${key.replace(/\./g, '\\.')}`), key);
  assert.doesNotMatch(out, ENGLISH_COMPOSER);
}));

// The pills read the shell (mobile, layout) and sit in a tooltip provider, as they do in the app.
const shellValue = { isMobile: false, isTablet: false, inspectorOpen: false, setInspectorOpen() {}, openHistory() {}, layout: { quickPills: 'show' } };

test('quick toggles read their labels and state names from keys', () => render(({ QuickToggles, ShellContext, TooltipProvider, React, html }) => {
  const out = html(React.createElement(ShellContext.Provider, { value: shellValue }, React.createElement(TooltipProvider, null, React.createElement(QuickToggles))));
  for (const key of ['quickToggles.group', 'quickToggles.engine', 'quickToggles.remoteBrowser', 'quickToggles.stateOff']) assert.match(out, new RegExp(`§${key.replace(/\./g, '\\.')}`), key);
  assert.doesNotMatch(out, /aria-label="Quick toggles"|Remote Browser off|Engine off|>Engine</);
}));

test('generative UI controls, validation copy and the Preview badge read from keys', () => render(({ GenUi, React, html }) => {
  const spec = {
    v: 1,
    nodes: [
      { type: 'form', id: 'f', title: 'Details', fields: [{ id: 'n', kind: 'number', label: 'N', min: 1, required: true }, { id: 's', kind: 'select', label: 'S', options: [{ id: 'a', label: 'A' }] }] },
      { type: 'approval', id: 'ap', title: 'Do it?', rows: [{ key: 'k', value: 'v' }] },
    ],
  };
  const out = html(React.createElement(GenUi, { uiId: 'u1', spec }));
  for (const key of ['genui.preview', 'genui.previewHint', 'genui.select', 'genui.submit', 'genui.approve', 'genui.reject']) assert.match(out, new RegExp(`§${key.replace(/\./g, '\\.')}`), key);
  assert.doesNotMatch(out, />Preview</);
  assert.doesNotMatch(out, />Select…</);
  assert.doesNotMatch(out, />Submit</);
  assert.doesNotMatch(out, />Approve</);
  assert.doesNotMatch(out, />Reject</);
}));

test('Diary dates use the interface locale, not a hard-coded en-GB', () => render(({ DiarySurface, ShellContext, TooltipProvider, React, html }) => {
  const out = html(React.createElement(ShellContext.Provider, { value: shellValue }, React.createElement(TooltipProvider, null, React.createElement(DiarySurface))));
  assert.match(out, /Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag/);
  assert.doesNotMatch(out, /Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/);
}));

test('the menu items and picker error states are keyed (checked in source: they render only when open)', () => {
  const composer = read('src/v2/components/Composer.tsx');
  assert.doesNotMatch(composer, /\/>\s*(Add files|Project context|From the vault|Tools|Connectors \(MCP\)…|Not available|Attach files)/);
  assert.doesNotMatch(composer, /title="(Attach|Not available)/);
  const picker = read('src/v2/components/ModelPicker.tsx');
  assert.doesNotMatch(picker, /\.catch\(\(\) => undefined\)/, 'effort load failures are not swallowed');
  assert.doesNotMatch(picker, /setModels\(\[\]\)/, 'model load failures are not swallowed');
  assert.match(picker, /role="alert"[^>]*>\{t\('modelPicker\.loadError'\)\}/);
  assert.match(picker, /role="alert"[^>]*>\{t\('modelPicker\.effortLoadError'\)\}/);
  const toggles = read('src/v2/components/QuickToggles.tsx');
  assert.doesNotMatch(toggles, /label="Engine"|label="Remote Browser"/);
});

test('every new v2 key exists in the English source', () => {
  const src = read('src/i18n/en-GB.ts');
  for (const key of ['modelPicker.loadError', 'modelPicker.effortLoadError', 'composer.menu.fromVault', 'signIn.classicLink', 'quickToggles.stateOn', 'genui.previewHint']) {
    assert.ok(src.includes(`'${key}':`), key);
  }
});
