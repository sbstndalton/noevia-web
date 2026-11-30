'use strict';
// Settings sweep (v2 shell): failed loads show an error state instead of defaults or "No loaded model";
// hardcoded English in SettingsPanes / SettingsDialog / layout options moves to translation keys;
// dates use the app's locale helper. Static source checks, like the other v2 shell tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const V2_SHELL = path.join(__dirname, '..', '..', 'src', 'v2', 'shell');
const read = (f) => fs.readFileSync(path.join(V2_SHELL, f), 'utf8');
const panes = read('SettingsPanes.tsx');
const dialog = read('SettingsDialog.tsx');
// Base catalogue (first screen) plus the Settings segment, both plain TypeScript with no imports.
const en = Object.assign({}, ...[
  path.join(__dirname, '..', '..', 'src', 'i18n', 'en-GB.ts'),
  path.join(__dirname, '..', '..', 'src', 'i18n', 'settings', 'en-GB.ts'),
].map((file) => Object.values(require(file)).find((v) => v && typeof v === 'object')));

test('Integrations keeps the ChatGPT load error and renders an error state instead of Loading forever', () => {
  assert.match(panes, /const \[chatgpt, , chatgptError\] = useLoad<ChatGptStatus>\(fetchChatGptStatus, \[tick\]\)/);
  assert.match(panes, /chatgptError \?/);
});

test('failed Engine and Privacy loads show an error state, not false defaults or "No loaded model"', () => {
  for (const name of ['routingError', 'reasoningError', 'samplingError', 'modelsError', 'framingError', 'mirrorError']) {
    assert.match(panes, new RegExp(`const \\[[^\\]]*, ${name}\\]|, ${name}\\] = useLoad`), `${name} must be captured from useLoad`);
  }
  assert.match(panes, /\{modelsError \? <LoadFailed \/> : mtpModels\.length === 0/, 'No loaded model text only renders when the model list loaded');
  assert.match(panes, /\{reasoningError \? <LoadFailed \/> : \(?\s*<Choice/);
  assert.match(panes, /\{samplingError \? <LoadFailed \/> : \(?\s*<Row/);
  assert.match(panes, /\{framingError \|\| mirrorError/);
});

test('settings saves report common.saved, not a hardcoded "Saved."', () => {
  assert.doesNotMatch(panes, /'Saved\.'/);
  assert.ok((panes.match(/t\('common\.saved'\)/g) || []).length >= 4, 'every Saved. site uses common.saved');
  assert.ok(en['common.saved']);
});

test('the profile sentence is a translated template with placeholders', () => {
  assert.doesNotMatch(panes, /Signed in as \$\{/);
  assert.match(panes, /t\('settings\.profile\.signedInAdmin', \{ username: user\.username \}\)/);
  assert.match(panes, /t\('settings\.profile\.signedIn', \{ username: user\.username \}\)/);
  assert.match(en['settings.profile.signedIn'], /\{username\}/);
  assert.match(en['settings.profile.signedInAdmin'], /\{username\}/);
});

test('dates in Settings use the app locale helper, not the browser default', () => {
  assert.doesNotMatch(panes, /toLocaleString\(undefined/);
  assert.match(panes, /toLocaleString\(appLocale\(\)/);
  assert.match(panes, /import \{[^}]*\bappLocale\b[^}]*\} from '\.\.\/\.\.\/user-preferences'/);
});

test('contrast warnings and the theme note use translation keys with placeholders', () => {
  assert.doesNotMatch(dialog, /Low contrast: /);
  assert.doesNotMatch(dialog, /Readable contrast</);
  assert.doesNotMatch(dialog, /Showing \{PRESETS/);
  assert.match(dialog, /t\('settings\.theme\.lowContrast', \{ issues:/);
  assert.match(dialog, /t\('settings\.theme\.showing', \{ preset:/);
  for (const key of ['settings.theme.lowContrast', 'settings.theme.contrastItem', 'settings.theme.contrastOk', 'settings.theme.showing']) {
    assert.ok(en[key], `${key} exists in en-GB`);
  }
  assert.match(en['settings.theme.contrastItem'], /\{label\}.*\{ratio\}.*\{floor\}/);
  for (const key of ['textOnBackground', 'textOnSurface', 'mutedText', 'subtleText', 'accentOnBackground']) {
    assert.ok(en[`settings.theme.contrast.${key}`], `contrast label ${key} exists`);
  }
});

test('every layout option label and hint resolves to an en-GB key and is rendered through it', () => {
  const layout = require(path.join(V2_SHELL, 'layout-model.ts'));
  const tables = [layout.RAIL_SECTIONS, layout.MODE_SWITCH, layout.SHOW_HIDE, layout.INSPECTOR_DEFAULT, layout.DENSITY, layout.AGENT_MODES];
  let checked = 0;
  for (const table of tables) {
    for (const entry of table) {
      assert.ok(en[entry.labelKey], `${entry.id} labelKey ${entry.labelKey} exists in en-GB`);
      checked += 1;
      if (entry.hint !== undefined) {
        assert.ok(en[entry.hintKey], `${entry.id} hintKey ${entry.hintKey} exists in en-GB`);
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 24, 'all option tables were checked');
  assert.doesNotMatch(dialog, /\{m\??\.(label|hint)\}/, 'layout options are not rendered as raw English text');
  assert.match(dialog, /t\(m\.labelKey\)/, 'agent mode picker renders its label through t()');
  assert.match(dialog, /t\(o\.labelKey\)/, 'segmented layout options are mapped through t() before rendering');
});
