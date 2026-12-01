'use strict';
// Engine > Live memory bar (R3 of the review of #197): the two segments must be told apart from each other, not only from the track. WCAG 1.4.11 asks
// 3:1 for the parts of a graphic, so every pair is measured: model files vs other in use, each against the track the bar sits on (the --field wash over the
// card) and against the card (where the legend swatch sits). Dark, light and true black, on every curated preset. The colours are the ones tokens.css
// computes (color-mix in oklab, evaluated by css-color-eval.cjs); the same pairs are measured again in a real browser during the release check.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rootVars, resolve, over, contrastOf } = require('./css-color-eval.cjs');
const { startServer, withDom } = require('./v2-dom-harness.cjs');

const V2 = path.join(__dirname, '..', '..', 'src', 'v2');
const presetIds = () => {
  const themeTs = fs.readFileSync(path.join(V2, 'shell', 'theme.ts'), 'utf8');
  const list = themeTs.slice(themeTs.indexOf('export const PRESETS'), themeTs.indexOf('] as const;', themeTs.indexOf('export const PRESETS')));
  return [...list.matchAll(/id: '([a-z]+)'/g)].map((m) => m[1]);
};
const THEMES = [['dark', false], ['dark', true], ['light', false]];
const NAME = (mode, oled, preset) => `${oled ? 'true black' : mode}/${preset}`;

function measure(mode, oled, preset) {
  const vars = rootVars({ mode, oled, preset });
  const card = resolve('var(--surface)', vars);
  const track = over(resolve('var(--field)', vars), card);
  const files = resolve('var(--seg-model)', vars);
  const other = resolve('var(--seg-kv)', vars);
  return {
    filesVsOther: contrastOf(files, other),
    filesVsTrack: contrastOf(files, track), otherVsTrack: contrastOf(other, track),
    filesVsCard: contrastOf(files, card), otherVsCard: contrastOf(other, card),
    mutedVsCard: contrastOf(resolve('var(--text-muted)', vars), card), mutedVsTrack: contrastOf(resolve('var(--text-muted)', vars), track),
  };
}

test('every preset, dark / light / true black: the two bar segments are 3:1 apart, and 3:1 from the track and from the card', () => {
  const ids = presetIds();
  assert.ok(ids.length >= 10, `expected at least 10 presets, got ${ids.length}`);
  let checked = 0;
  for (const [mode, oled] of THEMES) {
    for (const preset of ids) {
      const m = measure(mode, oled, preset);
      const name = NAME(mode, oled, preset);
      assert.ok(m.filesVsOther >= 3, `${name}: model files vs other in use ${m.filesVsOther.toFixed(2)}:1`);
      assert.ok(m.filesVsTrack >= 3, `${name}: model files vs track ${m.filesVsTrack.toFixed(2)}:1`);
      assert.ok(m.otherVsTrack >= 3, `${name}: other in use vs track ${m.otherVsTrack.toFixed(2)}:1`);
      assert.ok(m.filesVsCard >= 3, `${name}: model files swatch vs card ${m.filesVsCard.toFixed(2)}:1`);
      assert.ok(m.otherVsCard >= 3, `${name}: other in use swatch vs card ${m.otherVsCard.toFixed(2)}:1`);
      checked += 1;
    }
  }
  assert.equal(checked, ids.length * 3, 'every palette in all three themes was measured');
});

test('the legend and row text (text-fg-muted) stays 4.5:1 on the card and on the field wash in every palette', () => {
  for (const [mode, oled] of THEMES) {
    for (const preset of presetIds()) {
      const m = measure(mode, oled, preset);
      assert.ok(m.mutedVsCard >= 4.5, `${NAME(mode, oled, preset)}: muted text on the card ${m.mutedVsCard.toFixed(2)}:1`);
      assert.ok(m.mutedVsTrack >= 4.5, `${NAME(mode, oled, preset)}: muted text on the field wash ${m.mutedVsTrack.toFixed(2)}:1`);
    }
  }
});

test('the evaluator agrees with the old tokens: the two old segments really were about 1.1:1 apart (the finding the new tones fix)', () => {
  const vars = rootVars({ mode: 'dark', preset: 'burgundy' });
  vars['--old-a'] = 'color-mix(in oklab, var(--accent) 100%, var(--surface))';
  vars['--old-b'] = 'color-mix(in oklab, var(--accent) 92%, var(--surface))';
  const apart = contrastOf(resolve('var(--old-a)', vars), resolve('var(--old-b)', vars));
  assert.ok(apart < 1.3, `old tones ${apart.toFixed(2)}:1`);
  assert.ok(measure('dark', false, 'burgundy').filesVsOther >= 3, 'and the new ones are at least 3:1 apart');
});

test('tokens.css keeps exactly the two segment tokens, tone only (no outline, no blur), and Tailwind exposes both', () => {
  const css = fs.readFileSync(path.join(V2, 'tokens.css'), 'utf8');
  assert.equal([...css.matchAll(/^\s*--seg-[a-z]+:/gm)].length, 4, 'two tokens in the dark block, two in the light block');
  assert.match(css, /--color-seg-model: var\(--seg-model\);/);
  assert.match(css, /--color-seg-kv: var\(--seg-kv\);/);
  assert.doesNotMatch(css, /--seg-(compute|spill)/, 'no unused segment tokens');
});

// R3 of the review of #202: the memory bar of a stale device reading is drawn muted. A faded tone fell to about 2.1:1 against the track (dark/burgundy), under the
// 3:1 of WCAG 1.4.11, so it is muted by SHAPE (a thin line instead of the full-height bar) and keeps the full tone: the fill must carry no opacity class, and the
// stale words (text-fg on the card) stay 4.5:1 in every palette, dark / light / true black.
test('a muted (stale) device bar is thinner, not faded: it keeps the full tone (3:1 above) and the stale note keeps 4.5:1', () => {
  const src = fs.readFileSync(path.join(V2, 'surfaces', 'EngineDevices.tsx'), 'utf8');
  assert.match(src, /FILL_STALE = 'h-1'/, 'the stale fill is a thin line');
  assert.doesNotMatch(src.slice(src.indexOf('FILL_FULL')), /opacity-/, 'no faded tone on the bar');
  for (const [mode, oled] of THEMES) {
    for (const preset of presetIds()) {
      const vars = rootVars({ mode, oled, preset });
      const card = resolve('var(--surface)', vars);
      const text = contrastOf(resolve('var(--text)', vars), card);
      assert.ok(text >= 4.5, `${NAME(mode, oled, preset)}: stale note text on the card ${text.toFixed(2)}:1`);
    }
  }
});

// ---------- the legend does not rely on colour alone ----------

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

test('the legend swatches differ in shape as well as tone, and each bar segment uses its own token', async () => {
  const handler = (rel) => {
    const p = rel.split('?')[0];
    if (p === '/api/stats') return { up: true, tokensPerSecond: 10, timeToFirstToken: 0.3, requestCount: 1, vramGb: 21.6 };
    if (p === '/api/models/installed') return [{ name: 'synth-chat-big', sizeGB: 17.1, loaded: true, labels: [], maxContext: 8192, suggested: false }];
    if (p === '/api/models/machines') return { machines: [{ id: 'local', builtIn: true, name: null, address: null, services: [] }], services: [], health: { services: {}, machines: { local: 'up' } } };
    if (p === '/api/models/inference-budget') return { budgetGib: 24, source: 'deployment', defaultGib: 24, minGib: 4, maxGib: 96 };
    if (p === '/api/auto-roles') return { configured: true, roles: {} };
    if (p === '/api/models/assignments') return { admin: true, services: [] };
    return undefined;
  };
  await withDom(server, { role: 'admin', hash: '#/engine/live', handler }, async (d) => {
    const { clearRequestCache } = await d.ssr('/src/shared/request-cache.ts');
    clearRequestCache();
    const { EngineLive } = await d.ssr('/src/v2/surfaces/EngineLive.tsx');
    await d.mount(d.React.createElement(EngineLive, { isAdmin: true, models: JSON.parse(JSON.stringify([{ name: 'synth-chat-big', sizeGB: 17.1, loaded: true, labels: [], maxContext: 8192, suggested: false }])), intervals: { stats: 600_000, machines: 600_000, slow: 600_000 } }));
    await d.settle(150);
    const files = d.q('[data-swatch="files"]');
    const other = d.q('[data-swatch="other"]');
    assert.ok(files && other, 'both swatches are in the legend');
    assert.ok(files.className.includes('rounded-none') && other.className.includes('rounded-full'), 'one swatch is square and the other round');
    assert.ok(files.className.includes('bg-seg-model') && other.className.includes('bg-seg-kv'), 'each swatch carries its own segment tone');
    assert.equal(files.getAttribute('aria-hidden'), 'true');
    assert.ok(d.q('[data-seg="files"]').className.includes('bg-seg-model'));
    assert.ok(d.q('[data-seg="other"]').className.includes('bg-seg-kv'));
  });
});
