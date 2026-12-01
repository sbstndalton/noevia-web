'use strict';
// Settings > Models & routing > Automatic roles (#3505). jsdom through Vite SSR with stub routes for GET/PUT /api/auto-roles and the
// installed-model list. The stub PUT checks like the server: Fast and Smart are required, and ONE model the engine does not serve
// refuses the WHOLE save. Model names are synthetic. jsdom has no layout: the pictures are checked in a real browser (see the PR).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { startServer, withDom, json } = require('./v2-dom-harness.cjs');

const ROOT = path.join(__dirname, '..', '..');
let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

const A = 'Synthetic-Chat-A';
const B = 'Synthetic-Chat-B';
const V = 'Synthetic-Vision-C';
const row = (name, extra = {}) => ({ name, sizeGB: 8, loaded: false, labels: [], maxContext: 32768, suggested: false, ...extra });
const MODELS = [
  row(A, { loaded: true }), row(B), row(V, { labels: ['vision'] }),
  row('Synthetic-Embed', { labels: ['embedding'], sidecarProtected: true }),
  row('Synthetic-Gone-3B', { missingFile: true, failed: true, sizeGB: null }),
];
const SERVED = [A, B, V];
const FIVE = ['fast', 'smart', 'code', 'creative', 'vision'];

/** A stub of the two routes, with the server's save rules. `fail` makes the PUT answer 409 with the server's own English sentence. */
function stub({ roles, machineModels = [], fail = false, status = 409 }) {
  const st = { roles: { ...roles }, puts: [] };
  const handler = (rel, method, body) => {
    if (rel === '/api/models/installed') return MODELS;
    if (rel === '/api/auto-roles' && method === 'GET') {
      const missing = FIVE.filter((r) => st.roles[r] && !SERVED.includes(st.roles[r]) && !machineModels.some((m) => m.model === st.roles[r])).map((r) => ({ role: r, model: st.roles[r] }));
      return { configured: true, roles: st.roles, missing, machineModels, somethingNew: { ignored: true } };
    }
    if (rel === '/api/auto-roles' && method === 'PUT') {
      st.puts.push(body);
      if (fail) return json({ error: 'unknown model(s): Secret-Server-Text' }, status);
      if (!body.fast || !body.smart) return json({ error: 'both fast and smart model names are required' }, 400);
      const names = FIVE.map((r) => body[r]).filter(Boolean);
      const unknown = names.filter((n) => !SERVED.includes(n) && !machineModels.some((m) => m.model === n));
      if (unknown.length) return json({ error: `unknown model(s): ${unknown.join(', ')}` }, 409);
      st.roles = Object.fromEntries(FIVE.filter((r) => body[r]).map((r) => [r, body[r]]));
      return { configured: true, roles: st.roles };
    }
    return undefined;
  };
  return { st, handler };
}

async function open(h, options = {}) {
  const { invalidateModelReads } = await h.ssr('/src/shared/model-reads.ts');
  invalidateModelReads();
  const { AutoRolesEditor } = await h.ssr('/src/v2/shell/AutoRolesEditor.tsx');
  await h.mount(h.React.createElement(AutoRolesEditor));
  await h.settle();
}

const select = (h, role) => h.q(`[data-role="${role}"] select`);
const values = (h) => Object.fromEntries(FIVE.map((r) => [r, select(h, r).value]));
const optionTexts = (el) => [...el.options].map((o) => o.textContent);
const optionValues = (el) => [...el.options].map((o) => o.value);
const pick = (h, el, value) => h.act(async () => { el.value = value; el.dispatchEvent(new h.w.Event('change', { bubbles: true })); });
const button = (h, text) => h.byText('button', text);
const useBtn = (h, model, role) => h.q(`button[aria-label="Use ${model} for ${role}"]`);
const byId = (h, id) => h.w.document.getElementById(id);

test('it shows five pickers in order, one per role, with the saved model in each', async () => {
  const { handler } = stub({ roles: { fast: A, smart: B, code: B, creative: A, vision: V } });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    assert.deepEqual(h.qa('[data-role]').map((n) => n.getAttribute('data-role')), FIVE);
    assert.deepEqual(h.qa('[data-role] label').map((n) => n.textContent), ['Fast', 'Smart', 'Code', 'Creative', 'Vision']);
    assert.deepEqual(values(h), { fast: A, smart: B, code: B, creative: A, vision: V });
    for (const r of FIVE) assert.equal(h.q(`label[for="${select(h, r).id}"]`)?.closest('[data-role]'), h.q(`[data-role="${r}"]`), `${r} has a real label`);
    assert.equal(h.qa('[data-role] [role="alert"]').length, 0, 'nothing is wrong, so no warning');
    assert.ok(button(h, 'Save roles').disabled, 'nothing changed yet');
    assert.ok(button(h, 'Reset').disabled);
  });
});

test('only installed models that can chat are offered; Fast and Smart cannot be left empty; the unset choices read as the owner worded them', async () => {
  const { handler } = stub({ roles: { fast: A, smart: B } });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    for (const r of ['fast', 'smart']) assert.deepEqual(optionTexts(select(h, r)), [A, B, V], `${r}: no empty choice, no embedding, no missing file`);
    assert.deepEqual(optionTexts(select(h, 'code')), ['Uses the Smart model', A, B, V]);
    assert.deepEqual(optionTexts(select(h, 'creative')), ['Never picked by itself', A, B, V]);
    assert.deepEqual(optionTexts(select(h, 'vision')), ['The chat model looks at images itself', V, A, B], 'Vision lists vision models first');
    assert.deepEqual(optionValues(select(h, 'code')), ['', A, B, V], 'unset saves as the empty name');
    for (const r of FIVE) assert.ok(!optionTexts(select(h, r)).some((x) => /Embed|Gone/.test(x)), `${r}: no embedding or missing model`);
  });
});

test('a role whose model is gone shows a readable warning in its row, and "Use <model>" picks an installed one', async () => {
  const { handler } = stub({ roles: { fast: A, smart: B, code: 'Synthetic-Retired-Code' } });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    const rowEl = h.q('[data-role="code"]');
    assert.match(rowEl.textContent, /Model gone\./, 'a word, not only a colour');
    assert.match(rowEl.textContent, /Code uses Synthetic-Retired-Code, which is not installed any more\./);
    assert.match(rowEl.textContent, /Saving now sets it to “Uses the Smart model”\./, 'an optional role says what saving does');
    assert.ok(rowEl.querySelector('svg[aria-hidden="true"]'), 'with an icon');
    assert.deepEqual(optionTexts(select(h, 'code')).slice(0, 2), ['Uses the Smart model', 'Synthetic-Retired-Code (not installed)']);
    assert.ok(select(h, 'code').getAttribute('aria-describedby').split(' ').some((id) => byId(h, id)?.textContent.includes('not installed any more')), 'the warning is the select’s description');
    assert.equal(select(h, 'code').getAttribute('aria-invalid'), 'true');
    for (const r of ['fast', 'smart', 'creative', 'vision']) assert.equal(h.q(`[data-role="${r}"] svg[aria-hidden="true"]`), null, `${r} is fine, no warning`);
    const use = button(h, `Use ${B}`);
    assert.ok(use, 'the suggestion is an installed model (the nearest role that still works)');
    assert.equal(use.getAttribute('aria-label'), `Use ${B} for Code`);
    await h.click(use);
    assert.equal(select(h, 'code').value, B);
    assert.equal(h.q('[data-role="code"]').textContent.includes('Model gone.'), false, 'the warning goes once it is replaced');
    assert.equal(h.w.document.activeElement, select(h, 'code'), 'focus goes back to the picker');
    assert.equal(h.requests.filter((r) => r.method === 'PUT').length, 0, 'nothing is saved until Save');
  });
});

test('MIXED: two roles gone and one fine: one Save sends ONE PUT that replaces the required one, clears the optional one, and leaves the fine role alone', async () => {
  const { st, handler } = stub({ roles: { fast: A, smart: 'Synthetic-Retired-Smart', code: 'Synthetic-Retired-Code', creative: B } });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    assert.ok(button(h, 'Save roles').disabled, 'Smart is gone and required: blocked');
    assert.match(h.text(), /Choose a model for these roles before saving: Smart\./);
    await h.click(useBtn(h, B, 'Smart')); // Smart borrows from the nearest role that still works: Code is gone, so Creative (Synthetic-Chat-B)
    const smartPick = select(h, 'smart').value;
    assert.equal(smartPick, B);
    assert.ok(SERVED.includes(smartPick), 'an installed model');
    assert.ok(!button(h, 'Save roles').disabled, 'every required role has a model');
    assert.equal(h.qa('[data-role="code"] svg[aria-hidden="true"]').length, 1, 'Code is still gone: it is cleared by Save, not left to fail the save');
    await h.click(button(h, 'Save roles'));
    await h.settle();
    assert.equal(st.puts.length, 1, 'one PUT, not one per role');
    assert.deepEqual(st.puts[0], { fast: A, smart: smartPick, code: '', creative: B, vision: '' });
    assert.match(h.text(), /Roles saved\./);
    assert.deepEqual(st.roles, { fast: A, smart: smartPick, creative: B }, 'the server accepted the whole body');
    assert.equal(h.qa('[data-role] svg[aria-hidden="true"]').length, 0, 'no warning left');
    assert.deepEqual(values(h), { fast: A, smart: smartPick, code: '', creative: B, vision: '' });
    assert.ok(button(h, 'Save roles').disabled, 'saved: nothing left to save');
  });
});

test('MIXED: two optional roles gone with Fast and Smart fine: one Save clears both at once (otherwise the server refuses the whole save)', async () => {
  const { st, handler } = stub({ roles: { fast: A, smart: B, code: 'Synthetic-Retired-Code', vision: 'Synthetic-Retired-Vision' } });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    assert.ok(!button(h, 'Save roles').disabled, 'optional roles never block the save');
    assert.equal(h.qa('[data-role] svg[aria-hidden="true"]').length, 2);
    await h.click(button(h, 'Save roles'));
    await h.settle();
    assert.equal(st.puts.length, 1);
    assert.deepEqual(st.puts[0], { fast: A, smart: B, code: '', creative: '', vision: '' });
    assert.match(h.text(), /Roles saved\./);
  });
});

test('Fast and Smart that are gone cannot be cleared: no empty choice, Save is blocked with a plain message, and nothing is sent', async () => {
  const { st, handler } = stub({ roles: { fast: 'Synthetic-Retired-Fast', smart: 'Synthetic-Retired-Smart' } });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    for (const r of ['fast', 'smart']) {
      assert.ok(!optionValues(select(h, r)).includes(''), `${r}: there is no way to clear it`);
      assert.match(h.q(`[data-role="${r}"]`).textContent, /Choose another model to save\./);
    }
    assert.match(h.text(), /Choose a model for these roles before saving: Fast, Smart\./);
    const save = button(h, 'Save roles');
    assert.ok(save.disabled);
    assert.ok(save.getAttribute('aria-describedby') && byId(h, save.getAttribute('aria-describedby')), 'the reason describes the button');
    await h.click(save);
    assert.equal(st.puts.length, 0);
    await h.click(useBtn(h, A, 'Fast')); // no other role still works, so the first loaded chat model
    assert.ok(save.disabled, 'Smart is still gone');
    await h.click(useBtn(h, A, 'Smart'));
    assert.ok(!save.disabled);
  });
});

test('a failed save shows a fixed plain sentence (never the server’s own text) and keeps the edits', async () => {
  const { st, handler } = stub({ roles: { fast: A, smart: B }, fail: true });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    await pick(h, select(h, 'fast'), V);
    await pick(h, select(h, 'code'), A);
    await h.click(button(h, 'Save roles'));
    await h.settle();
    assert.equal(st.puts.length, 1);
    const alert = h.q('[role="alert"]');
    assert.equal(alert.textContent, 'These choices were not accepted, so nothing was saved. Check each role and try again.');
    assert.ok(!/unknown model|Secret-Server-Text/.test(h.text()), 'no raw server text');
    assert.equal(select(h, 'fast').value, V, 'the edits are kept');
    assert.equal(select(h, 'code').value, A);
    assert.ok(!button(h, 'Save roles').disabled, 'and can be saved again');
  });
  for (const [status, code, expect] of [[403, undefined, 'You can’t change these roles.'], [409, 'auto_roles_stale', 'A model changed while you were editing. Check each role and save again.'], [500, undefined, 'The roles were not saved. Check your connection and try again.']]) {
    const handler2 = (rel, method) => (rel === '/api/auto-roles' && method === 'PUT' ? json({ error: 'Server English that must not show', ...(code ? { code } : {}) }, status) : stub({ roles: { fast: A, smart: B } }).handler(rel, method));
    await withDom(server, { handler: handler2 }, async (h) => {
      await open(h);
      await pick(h, select(h, 'fast'), V);
      await h.click(button(h, 'Save roles'));
      await h.settle();
      assert.equal(h.q('[role="alert"]').textContent, expect, `${status} ${code || ''}`);
      assert.ok(!h.text().includes('Server English'));
    });
  }
});

test('a member edits their own roles with the same editor', async () => {
  const { st, handler } = stub({ roles: { fast: A, smart: B } });
  await withDom(server, { role: 'member', handler }, async (h) => {
    await open(h);
    assert.match(h.text(), /These are your own choices; they don't change anyone else's\./);
    for (const r of FIVE) assert.ok(!select(h, r).disabled, `${r} can be changed`);
    await pick(h, select(h, 'creative'), V);
    await h.click(button(h, 'Save roles'));
    await h.settle();
    assert.deepEqual(st.puts, [{ fast: A, smart: B, code: '', creative: V, vision: '' }]);
    assert.match(h.text(), /Roles saved\./);
  });
});

test('Reset puts the saved values back and Save goes quiet again', async () => {
  const { st, handler } = stub({ roles: { fast: A, smart: B, code: V } });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    await pick(h, select(h, 'fast'), B);
    await pick(h, select(h, 'code'), '');
    assert.deepEqual(values(h), { fast: B, smart: B, code: '', creative: '', vision: '' });
    assert.ok(!button(h, 'Reset').disabled);
    await h.click(button(h, 'Reset'));
    assert.deepEqual(values(h), { fast: A, smart: B, code: V, creative: '', vision: '' });
    assert.ok(button(h, 'Reset').disabled && button(h, 'Save roles').disabled);
    assert.equal(st.puts.length, 0);
  });
});

test('a role another machine serves is shown read-only and sent back unchanged, never called gone', async () => {
  const remote = 'Synthetic-Remote-70B';
  const { st, handler } = stub({ roles: { fast: A, smart: remote, code: 'Synthetic-Retired-Code' }, machineModels: [{ model: remote, machine: { id: 'm1', name: 'Synthetic machine' }, roles: ['smart'] }] });
  await withDom(server, { handler }, async (h) => {
    await open(h);
    assert.ok(select(h, 'smart').disabled);
    assert.equal(select(h, 'smart').value, remote);
    assert.match(h.q('[data-role="smart"]').textContent, /Runs on Synthetic machine; kept as it is\./);
    assert.equal(h.qa('[data-role="smart"] svg[aria-hidden="true"]').length, 0);
    await h.click(button(h, 'Save roles'));
    await h.settle();
    assert.deepEqual(st.puts[0], { fast: A, smart: remote, code: '', creative: '', vision: '' });
  });
});

test('the model list failing to load never calls a role gone, and no models installed says so', async () => {
  await withDom(server, { handler: (rel, method) => (rel === '/api/models/installed' ? json({ error: 'down' }, 500) : stub({ roles: { fast: A, smart: B } }).handler(rel, method)) }, async (h) => {
    await open(h);
    assert.match(h.text(), /could not be loaded/);
    assert.equal(h.qa('[data-role]').length, 0);
  });
  await withDom(server, { handler: (rel, method) => (rel === '/api/models/installed' ? [] : stub({ roles: { fast: A, smart: B } }).handler(rel, method)) }, async (h) => {
    await open(h);
    assert.match(h.text(), /No chat model is installed yet/);
  });
});

test('Settings > Models & routing shows the editor in place of the read-only list', async () => {
  const { handler } = stub({ roles: { fast: A, smart: B } });
  await withDom(server, { handler }, async (h) => {
    const { invalidateModelReads } = await h.ssr('/src/shared/model-reads.ts');
    invalidateModelReads();
    const { EnginePane } = await h.ssr('/src/v2/shell/SettingsPanes.tsx');
    await h.mount(h.React.createElement(EnginePane));
    await h.settle();
    assert.ok(h.byText('h3', 'Automatic roles'));
    assert.equal(h.qa('[data-role] select').length, 5);
  });
});

test('parseRolesReply ignores unknown and missing fields, and reads the ones it knows', async () => {
  const lib = await server.ssrLoadModule('/src/v2/lib/auto-roles.ts');
  const empty = { configured: false, roles: { fast: '', smart: '', code: '', creative: '', vision: '' }, missing: {}, machine: {} };
  assert.deepEqual(lib.parseRolesReply(undefined), empty);
  assert.deepEqual(lib.parseRolesReply({ roles: null, missing: 'x', machineModels: 7, fallbacks: [{ role: 'fast', was: 'a', now: 'b', why: 'model_gone' }] }), empty);
  const r = lib.parseRolesReply({
    configured: true, roles: { fast: A, smart: 5, code: B, bogus: 'x' }, suggestions: [1],
    missing: [{ role: 'code', model: B }, { role: 'nope', model: 'x' }, null, { role: 'fast' }],
    machineModels: [{ model: B, machine: { name: 'M' }, roles: ['code', 'fast', 'bogus'] }, { model: 7 }],
  });
  assert.deepEqual(r.roles, { fast: A, smart: '', code: B, creative: '', vision: '' });
  assert.deepEqual(r.missing, { code: B });
  assert.deepEqual(r.machine, { code: { model: B, machine: 'M' } }, 'only a role that names that model');
  assert.equal(r.configured, true);
});

test('the wording and every language: the three unset labels in English, and the same keys in all ten catalogues', () => {
  const load = (f) => {
    const code = ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const exp = {}; vm.runInNewContext(code, { exports: exp, require: () => ({}) });
    return Object.values(exp).find((v) => v && typeof v === 'object') || {};
  };
  const dir = path.join(ROOT, 'src', 'v2', 'i18n', 'settings');
  const en = load(path.join(dir, 'en-GB.ts'));
  assert.equal(en['settings.engine.roles.unset.code'], 'Uses the Smart model');
  assert.equal(en['settings.engine.roles.unset.creative'], 'Never picked by itself');
  assert.equal(en['settings.engine.roles.unset.vision'], 'The chat model looks at images itself');
  assert.ok(!('settings.engine.roles.unset.fast' in en) && !('settings.engine.roles.unset.smart' in en), 'Fast and Smart have no unset choice');
  const keys = Object.keys(en).filter((k) => k.startsWith('settings.engine.roles.') || k === 'settings.engine.role.creative');
  assert.ok(keys.length >= 25);
  for (const loc of ['de-DE', 'es-ES', 'fr-FR', 'it-IT', 'nb-NO', 'nl-NL', 'pt-BR', 'sv-SE']) {
    const mine = load(path.join(dir, `${loc}.ts`));
    for (const k of keys) assert.ok(mine[k] && mine[k].trim(), `${loc} has ${k}`);
  }
  for (const text of keys.map((k) => en[k])) assert.ok(!/laya|kev|gemma|qwen|llama/i.test(text), `no model or assistant name in: ${text}`);
});

test('no model or assistant name is written into the editor, its rules or its stub', () => {
  for (const f of ['src/v2/shell/AutoRolesEditor.tsx', 'src/v2/lib/auto-roles.ts']) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /laya|kev\b|gemma|qwen|llama|mistral/i, f);
  }
});
