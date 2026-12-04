'use strict';
// Models & connections (2026-12-01 redesign of the Engine page): the model list grouped by state, the paste reader the AI pane's Available search
// uses for a pasted model link (the screen itself: v2-ai-models-paste.test.cjs), and Connections (one card per cloud account, other services and engine addresses).
// The pure paste reader is loaded through Vite SSR; the screens are rendered in jsdom with a fetch stub that keeps the server's state
// between requests (v2-dom-harness.cjs; not a real browser: no layout, no real focus handling).
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, withDom, json } = require('./v2-dom-harness.cjs');

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

// ---------- The paste reader ----------

test('paste reader: Hugging Face links, ids, tags and file paths; bad input is named, never guessed', async () => {
  const { parseModelPaste } = await server.ssrLoadModule('/src/v2/data/hf-paste.ts');
  const hf = (repo, file = null, quant = null) => ({ kind: 'hf', repo, file, quant });
  assert.deepEqual(parseModelPaste('https://huggingface.co/owner/model-8B-GGUF'), hf('owner/model-8B-GGUF'));
  assert.deepEqual(parseModelPaste('  huggingface.co/owner/model-8B-GGUF/tree/main  '), hf('owner/model-8B-GGUF'));
  assert.deepEqual(parseModelPaste('https://hf.co/owner/model-8B-GGUF?library=gguf'), hf('owner/model-8B-GGUF'));
  assert.deepEqual(parseModelPaste('https://huggingface.co/owner/model-8B-GGUF/blob/main/model-8B-Q4_K_M.gguf'), hf('owner/model-8B-GGUF', 'model-8B-Q4_K_M.gguf'));
  assert.deepEqual(parseModelPaste('https://huggingface.co/a/b/resolve/main/sub%20dir/x-Q8_0.gguf?download=true'), hf('a/b', 'sub dir/x-Q8_0.gguf'));
  assert.deepEqual(parseModelPaste('owner/model-8B-GGUF'), hf('owner/model-8B-GGUF'));
  assert.deepEqual(parseModelPaste('owner/model-8B-GGUF:Q4_K_M'), hf('owner/model-8B-GGUF', null, 'Q4_K_M'));
  assert.deepEqual(parseModelPaste('owner/model-8B-GGUF:model-8B-Q6_K.gguf'), hf('owner/model-8B-GGUF', 'model-8B-Q6_K.gguf'));
  assert.deepEqual(parseModelPaste('owner/model-8B-GGUF/UD/model-8B-UD-Q4_K_XL.gguf'), hf('owner/model-8B-GGUF', 'UD/model-8B-UD-Q4_K_XL.gguf'));
  assert.deepEqual(parseModelPaste('https://example.org/models/tiny-Q4_0.gguf'), { kind: 'url', url: 'https://example.org/models/tiny-Q4_0.gguf', filename: 'tiny-Q4_0.gguf', host: 'example.org' });
  const reason = (v) => parseModelPaste(v).reason;
  assert.equal(reason(''), 'empty');
  assert.equal(reason('   '), 'empty');
  assert.equal(reason('synth'), 'badRepo');
  assert.equal(reason('owner/../etc'), 'badRepo');
  assert.equal(reason('owner/name:bad tag'), 'notModel');
  assert.equal(reason('https://huggingface.co/models?search=synth'), 'notModel');
  assert.equal(reason('https://huggingface.co/datasets/a/b'), 'notModel');
  assert.equal(reason('https://huggingface.co/a/b/blob/main/README.md'), 'notGguf');
  assert.equal(reason('http://example.org/x.gguf'), 'insecure');
  assert.equal(reason('ftp://example.org/x.gguf'), 'notModel');
  assert.equal(reason('https://example.org/page.html'), 'notGguf');
  assert.equal(reason('owner/name/../../x.gguf'), 'badRepo');
});

// ---------- A world: models, the model service and providers ----------

const MODELS = () => [
  { name: 'synth-27b', sizeGB: 17.1, loaded: true, labels: ['vision'], maxContext: 131072, suggested: false, source: 'cache' },
  { name: 'flash-9b', sizeGB: 9.4, loaded: false, labels: [], maxContext: 65536, suggested: false, source: 'cache' },
  { name: 'nap-4b', sizeGB: 2.5, loaded: true, status: 'sleeping', labels: [], maxContext: 32768, suggested: false, source: 'cache' },
  ...['lib-a', 'lib-b', 'lib-c'].map((name) => ({ name, sizeGB: null, loaded: false, failed: true, missingFile: true, labels: [], maxContext: null, suggested: false })),
];
function world(over = {}) {
  const st = {
    models: MODELS(), roles: { fast: 'flash-9b', smart: 'synth-27b' }, providers: [], nextId: 1, routing: { enabled: true, mode: 'hybrid', cloud: { providerId: '', fast: '', smart: '', code: '' } },
    testRefuses: false, ...over,
  };
  st.handler = (rel, method, body) => {
    if (rel === '/api/models/installed') return st.models;
    if (rel === '/api/stats') return { up: true };
    if (rel === '/api/auto-roles' && method === 'GET') return { configured: true, roles: st.roles };
    if (rel === '/api/auto-roles' && method === 'PUT') { st.roles = body; return { configured: true }; }
    if (rel.startsWith('/api/models/autotune?model=')) return { job: null, history: [] };
    if (rel === '/api/providers' && method === 'GET') return { providers: st.providers };
    if (rel === '/api/providers/test' && method === 'POST') return st.testRefuses ? json({ error: 'Error: 401 at /srv/x', code: 'providerAuth' }, 400) : { ok: true, models: ['m1'] };
    if (rel === '/api/providers' && method === 'POST') {
      const p = { id: `p${st.nextId++}`, label: body.label, baseUrl: body.baseUrl.replace(/\/+$/, ''), apiKeyMasked: body.apiKey ? `••••${body.apiKey.slice(-4)}` : null, defaultModel: body.defaultModel, shared: !!body.shared };
      st.providers.push(p); return p;
    }
    let m;
    if ((m = /^\/api\/providers\/(p\d+)$/.exec(rel)) && method === 'DELETE') { st.providers = st.providers.filter((p) => p.id !== m[1]); return { ok: true }; }
    if ((m = /^\/api\/providers\/(p\d+)$/.exec(rel)) && method === 'PUT') {
      st.providers = st.providers.map((p) => (p.id === m[1] ? { ...p, defaultModel: body.defaultModel, contextTokens: body.contextTokens ?? undefined, ...(body.apiKey ? { apiKeyMasked: `••••${body.apiKey.slice(-4)}` } : {}) } : p));
      return st.providers.find((p) => p.id === m[1]);
    }
    if (rel === '/api/routing-mode') return st.routing;
    if (rel.startsWith('/api/models/machines')) return { machines: [{ id: 'local', builtIn: true, name: null, address: null, services: ['chatFast', 'chatSmart', 'embedding'] }, { id: 'm2', name: 'MS02', address: '10.0.0.2', services: [] }], services: [{ id: 'chatFast', mode: 'chat', machine: 'local' }, { id: 'chatSmart', mode: 'chat', machine: 'local' }, { id: 'embedding', mode: 'reindex', machine: 'm2', model: 'embed-small' }], health: { services: {}, machines: { local: 'up', m2: 'up' } } };
    return undefined;
  };
  return st;
}

async function page(d) {
  const { invalidateModelReads } = await d.ssr('/src/shared/model-reads.ts');
  invalidateModelReads();
  const { EngineSurface } = await d.ssr('/src/v2/surfaces/Engine.tsx');
  await d.mount(d.React.createElement(EngineSurface));
  await d.settle(120);
}
const button = (d, text) => d.qa('button').find((b) => b.textContent.trim() === text);
/** A button that is off the accessible way: aria-disabled, never the disabled attribute (a disabled button that has focus drops it). */
const off = (b) => { assert.ok(b, 'the button exists'); assert.equal(b.hasAttribute('disabled'), false, 'not the disabled attribute'); return b.getAttribute('aria-disabled') === 'true'; };
const dialogButton = (d, label) => d.qa('[role="alertdialog"] button').find((b) => b.textContent.trim() === label);

// ---------- Grouping ----------

test('the model list is grouped: Loaded now, Ready, and the not-found entries folded behind a count; a sleeping model reads as ready', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    const names = (id) => d.qa(`[aria-labelledby="v2-models-${id}"] [data-model]`).map((li) => li.getAttribute('data-model'));
    assert.deepEqual(names('loaded'), ['synth-27b']);
    assert.deepEqual(names('ready'), ['flash-9b', 'nap-4b']);
    assert.deepEqual(names('notFound'), [], 'folded');
    assert.match(d.q('#v2-models-loaded').textContent, /Loaded now\s*1/);
    assert.match(d.q('#v2-models-ready').textContent, /Ready\s*2/);
    assert.match(d.q('#v2-models-notFound').textContent, /Not found by the app\s*3/);
    assert.match(d.text(), /1 loaded now · 3 on this server/);
    // The row says size, context and the chat roles it holds at a glance.
    const row = d.q('[data-model="synth-27b"]').textContent;
    assert.match(row, /17\.1 GB/);
    assert.match(row, /128K context/);
    assert.match(row, /Smart/);
    await d.click(d.q('button[aria-controls="v2-models-notFound-list"]'));
    assert.deepEqual(names('notFound'), ['lib-a', 'lib-b', 'lib-c']);
    assert.doesNotMatch(d.text(), /file missing|gone from the disk/);
  });
});

test('an opened row offers one set of actions: Unload or Load, Use it for a role, Delete; setting a role saves the whole set', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await d.click(d.q('[data-model="flash-9b"] > button'));
    assert.equal(d.q('[data-model="flash-9b"] > button').getAttribute('aria-expanded'), 'true');
    assert.ok(d.q('button[aria-label="Load flash-9b"]'));
    assert.ok(d.q('button[aria-label="Delete flash-9b"]'));
    const select = d.q('[data-model="flash-9b"] select');
    await d.act(async () => {
      Object.getOwnPropertyDescriptor(d.w.HTMLSelectElement.prototype, 'value').set.call(select, 'code');
      select.dispatchEvent(new d.w.Event('change', { bubbles: true }));
    });
    await d.click(button(d, 'Set role'));
    await d.settle(120);
    assert.deepEqual(d.requests.find((r) => r.url === '/api/auto-roles' && r.method === 'PUT').body, { fast: 'flash-9b', smart: 'synth-27b', code: 'flash-9b', creative: '', vision: '' }, 'the same whole body Settings sends');
    assert.match(d.text(), /flash-9b now answers as Code/);
  });
});

async function useItFor(d, model, role) {
  await d.click(d.q(`[data-model="${model}"] > button`));
  const select = d.q(`[data-model="${model}"] select`);
  await d.act(async () => {
    Object.getOwnPropertyDescriptor(d.w.HTMLSelectElement.prototype, 'value').set.call(select, role);
    select.dispatchEvent(new d.w.Event('change', { bubbles: true }));
  });
  await d.click(button(d, 'Set role'));
  await d.settle(120);
}

test('R5: "Use it for" with a gone optional role elsewhere sends a valid body (the gone role is cleared) instead of failing the whole save, and says so', async () => {
  const st = world();
  st.roles = { fast: 'flash-9b', smart: 'synth-27b', vision: 'lib-a' }; // lib-a's file is missing
  // Like the server: one name this engine does not list refuses the whole save.
  const listed = () => st.models.filter((m) => !m.missingFile).map((m) => m.name);
  const inner = st.handler;
  st.handler = (rel, method, body, requests) => (rel === '/api/auto-roles' && method === 'PUT' && Object.values(body).filter(Boolean).some((n) => !listed().includes(n)) ? json({ error: 'unknown model(s): lib-a' }, 400) : inner(rel, method, body, requests));
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await useItFor(d, 'flash-9b', 'code');
    const puts = d.requests.filter((r) => r.url === '/api/auto-roles' && r.method === 'PUT');
    assert.equal(puts.length, 1);
    assert.deepEqual(puts[0].body, { fast: 'flash-9b', smart: 'synth-27b', code: 'flash-9b', creative: '', vision: '' }, 'the gone Vision role is sent empty, not as it was');
    assert.match(d.text(), /flash-9b now answers as Code\. These roles named a model that is gone and were reset: Vision\./);
    assert.equal(d.q('[role="alert"]'), null);
    assert.deepEqual(st.roles, puts[0].body, 'the server accepted it');
  });
});

test('R5: "Use it for" with a gone Fast or Smart elsewhere sends nothing, says which role needs fixing first, and links to the Engine settings', async () => {
  const st = world();
  st.roles = { fast: 'flash-9b', smart: 'retired-model' };
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await useItFor(d, 'flash-9b', 'code');
    assert.equal(d.requests.filter((r) => r.url === '/api/auto-roles' && r.method === 'PUT').length, 0, 'nothing that the server would refuse is sent');
    assert.equal(d.q('[role="alert"]').textContent, 'Another role needs fixing first: Smart. Its model is gone or runs on another machine, and Fast and Smart cannot be empty. Choose a model for it in Settings > Engine > Automatic roles, then try again.');
    assert.ok(button(d, 'Open Engine settings'), 'a way to the page that fixes it');
  });
});

// "Use it for" warns BEFORE Set role (#3505): the same checks as Settings, shown under the picker, and nothing is ever reset silently.
const openRole = async (d, model, role) => {
  if (d.q(`[data-model="${model}"] > button`).getAttribute('aria-expanded') !== 'true') await d.click(d.q(`[data-model="${model}"] > button`));
  const sel = d.q(`[data-model="${model}"] select`);
  await d.act(async () => {
    Object.getOwnPropertyDescriptor(d.w.HTMLSelectElement.prototype, 'value').set.call(sel, role);
    sel.dispatchEvent(new d.w.Event('change', { bubbles: true }));
  });
  await d.settle(120);
};
const puts = (d) => d.requests.filter((r) => r.url === '/api/auto-roles' && r.method === 'PUT');
/** The editor's route as the server answers it when another machine serves a role's model (that model is not in this engine's list). */
const withMachineVision = (st, model) => {
  const inner = st.handler;
  st.handler = (rel, method, body, requests) => {
    if (rel === '/api/auto-roles' && method === 'GET') return { configured: true, roles: st.roles, machineModels: [{ model, machine: { id: 'm9', name: 'Garage box' }, roles: ['vision'] }] };
    if (rel === '/api/auto-roles' && method === 'PUT' && Object.values(body).includes(model)) return json({ error: `unknown model(s): ${model}` }, 400);
    return inner(rel, method, body, requests);
  };
};

test('item 2: an untouched Vision that another machine serves is NOT silently reset: the warning shows before Set role, Set role is off, and the fix-first path is offered', async () => {
  const st = world();
  st.roles = { fast: 'flash-9b', smart: 'synth-27b', vision: 'remote-70b' };
  withMachineVision(st, 'remote-70b');
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await openRole(d, 'flash-9b', 'code');
    // Before anything is pressed:
    assert.equal(puts(d).length, 0);
    assert.equal(d.q('[role="alert"]').textContent, 'Another machine serves a role that this save would clear: Vision. Only models installed here can be saved, so choose a model for it in Settings > Engine > Automatic roles first, then try again.');
    assert.ok(!/is gone|were reset/.test(d.q('[data-model="flash-9b"]').textContent), 'it is not called gone, and nothing was reset');
    assert.ok(off(button(d, 'Set role')), 'blocked until the person fixes it');
    assert.ok(button(d, 'Open Engine settings'), 'a plain way to the page that fixes it');
    await d.click(button(d, 'Set role'));
    assert.equal(puts(d).length, 0, 'nothing is sent, so nothing is reset');
    assert.deepEqual(st.roles, { fast: 'flash-9b', smart: 'synth-27b', vision: 'remote-70b' }, 'the saved roles are untouched');
    // Choosing Vision itself for this model replaces the machine-served model, so there is nothing left to warn about.
    await openRole(d, 'flash-9b', 'vision');
    assert.equal(d.q('[data-model="flash-9b"] [role="alert"]'), null);
    assert.ok(!off(button(d, 'Set role')));
  });
});

test('item 2: a gone optional role is warned about BEFORE Set role, then reset to Automatic and said so; a reset the person has not seen yet is shown first, not applied', async () => {
  const st = world();
  st.roles = { fast: 'flash-9b', smart: 'synth-27b', vision: 'lib-a' }; // lib-a's file is missing
  const listed = () => st.models.filter((m) => !m.missingFile).map((m) => m.name);
  const inner = st.handler;
  st.handler = (rel, method, body, requests) => (rel === '/api/auto-roles' && method === 'PUT' && Object.values(body).filter(Boolean).some((n) => !listed().includes(n)) ? json({ error: 'unknown model(s): lib-a' }, 400) : inner(rel, method, body, requests));
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await openRole(d, 'flash-9b', 'code');
    assert.equal(puts(d).length, 0, 'nothing is saved yet');
    assert.equal(d.q('[data-model="flash-9b"] [role="status"]').textContent, 'Setting this role also resets Vision to Automatic, because its model is gone.', 'said before the press');
    assert.ok(!off(button(d, 'Set role')), 'a gone optional role does not block it');
    await d.click(button(d, 'Set role'));
    await d.settle(120);
    assert.equal(puts(d).length, 1);
    assert.deepEqual(puts(d)[0].body, { fast: 'flash-9b', smart: 'synth-27b', code: 'flash-9b', creative: '', vision: '' });
    assert.match(d.text(), /flash-9b now answers as Code\. These roles named a model that is gone and were reset: Vision\./);
  });
  // The role goes bad only AFTER the person opened the row: the first press shows the new warning and sends nothing; the second press saves.
  const late = world();
  late.roles = { fast: 'flash-9b', smart: 'synth-27b', vision: 'nap-4b' };
  await withDom(server, { role: 'admin', hash: '#/engine', handler: late.handler }, async (d) => {
    await page(d);
    await openRole(d, 'flash-9b', 'code');
    assert.equal(d.q('[data-model="flash-9b"] [role="status"]'), null, 'nothing wrong yet');
    late.models = late.models.map((m) => (m.name === 'nap-4b' ? { ...m, missingFile: true, failed: true } : m));
    await d.click(button(d, 'Set role'));
    await d.settle(120);
    assert.equal(puts(d).length, 0, 'a reset the person has not been shown is not applied');
    assert.equal(d.q('[data-model="flash-9b"] [role="status"]').textContent, 'Setting this role also resets Vision to Automatic, because its model is gone.');
    await d.click(button(d, 'Set role'));
    await d.settle(120);
    assert.equal(puts(d).length, 1);
    assert.equal(puts(d)[0].body.vision, '');
  });
});

test('item 2: a Smart that cannot be sent is shown (with Set role off and the way to Settings) as soon as the row opens, not only after pressing', async () => {
  const st = world();
  st.roles = { fast: 'flash-9b', smart: 'retired-model' };
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await openRole(d, 'flash-9b', 'code');
    assert.match(d.q('[data-model="flash-9b"] [role="alert"]').textContent, /^Another role needs fixing first: Smart\./);
    assert.ok(off(button(d, 'Set role')));
    assert.ok(button(d, 'Open Engine settings'));
    await openRole(d, 'flash-9b', 'smart'); // making this model Smart is itself the fix
    assert.equal(d.q('[data-model="flash-9b"] [role="alert"]'), null);
    assert.ok(!off(button(d, 'Set role')));
  });
});

test('item 3: "Use it for" with a system model in an optional role says it will be reset before Set role, resets it, and a system model itself gets no "Use it for"', async () => {
  const st = world();
  st.models.push({ name: 'sys-1b', sizeGB: 1.1, loaded: true, labels: [], maxContext: 8192, suggested: false, system: true, source: 'cache' });
  st.roles = { fast: 'flash-9b', smart: 'synth-27b', creative: 'sys-1b' };
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    const helpersBtn = d.q('button[aria-controls="v2-models-helpers-list"]');
    if (helpersBtn && helpersBtn.getAttribute('aria-expanded') === 'false') await d.click(helpersBtn);
    await d.click(d.q('[data-model="sys-1b"] > button'));
    assert.equal(d.q('[data-model="sys-1b"] select'), null, 'the server refuses a system model for every role, so it is not offered one');
    await d.click(d.q('[data-model="sys-1b"] > button'));
    await openRole(d, 'flash-9b', 'code');
    assert.equal(puts(d).length, 0);
    assert.equal(d.q('[data-model="flash-9b"] [role="status"]').textContent, 'Setting this role also resets Creative to Automatic, because its model is not a chat model.');
    await d.click(button(d, 'Set role'));
    await d.settle(120);
    assert.deepEqual(puts(d)[0].body, { fast: 'flash-9b', smart: 'synth-27b', code: 'flash-9b', creative: '', vision: '' });
    assert.match(d.text(), /flash-9b now answers as Code\. These roles named a model that is not a chat model and were reset: Creative\./);
  });
  // A Smart that holds one cannot be cleared: fix-first, with its own wording.
  const req = world();
  req.models.push({ name: 'sys-1b', sizeGB: 1.1, loaded: true, labels: [], maxContext: 8192, suggested: false, system: true, source: 'cache' });
  req.roles = { fast: 'flash-9b', smart: 'sys-1b' };
  await withDom(server, { role: 'admin', hash: '#/engine', handler: req.handler }, async (d) => {
    await page(d);
    await openRole(d, 'flash-9b', 'code');
    assert.match(d.q('[data-model="flash-9b"] [role="alert"]').textContent, /^Another role needs fixing first: Smart\. Its model is not a chat model/);
    assert.ok(off(button(d, 'Set role')));
    assert.ok(button(d, 'Open Engine settings'));
  });
});

// R2 (#3505, third follow-up): "Set role" goes off with aria-disabled, never the disabled attribute, so keyboard focus stays on it; its reason is linked.
test('R2: a blocked Set role is aria-disabled (not disabled), keeps focus, is linked to the reason with aria-describedby and sends nothing when pressed', async () => {
  const st = world();
  st.roles = { fast: 'flash-9b', smart: 'retired-model' };
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await openRole(d, 'flash-9b', 'code');
    const btn = button(d, 'Set role');
    const reason = d.q('[data-model="flash-9b"] [role="alert"]');
    assert.equal(btn.getAttribute('aria-disabled'), 'true');
    assert.equal(btn.hasAttribute('disabled'), false, 'not the disabled attribute: a disabled button drops focus to the page');
    assert.ok(reason.id, 'the reason has an id');
    assert.equal(btn.getAttribute('aria-describedby'), reason.id, 'the button is described by the reason');
    assert.match(d.w.document.getElementById(btn.getAttribute('aria-describedby')).textContent, /^Another role needs fixing first: Smart\./);
    await d.act(async () => { btn.focus(); });
    assert.equal(d.w.document.activeElement, btn, 'it can hold focus');
    await d.click(btn);
    assert.equal(puts(d).length, 0, 'pressing it sends nothing');
    assert.equal(d.w.document.activeElement, btn, 'and focus is still on it');
    // The block goes away when the person makes this model Smart: the button is plainly enabled again, with no leftover state.
    await openRole(d, 'flash-9b', 'smart');
    assert.equal(button(d, 'Set role').hasAttribute('aria-disabled'), false);
    assert.equal(button(d, 'Set role').hasAttribute('aria-describedby'), false, 'no message, nothing to describe it');
  });
});

test('R2: Set role keeps keyboard focus when it turns off after the press (the model now holds the role), and when a reason appears while it has focus', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    await openRole(d, 'flash-9b', 'code');
    const btn = button(d, 'Set role');
    await d.act(async () => { btn.focus(); });
    assert.equal(d.w.document.activeElement, btn);
    await d.click(btn);
    await d.settle(120);
    assert.equal(puts(d).length, 1);
    const after = button(d, 'Set role');
    assert.equal(after.getAttribute('aria-disabled'), 'true', 'this model now holds Code, so the button is off');
    assert.equal(after.hasAttribute('disabled'), false);
    assert.equal(d.w.document.activeElement, after, 'focus did not fall to the page');
    assert.equal(after, btn, 'the same element, so nothing re-mounted under the person’s focus');
    await d.click(after);
    assert.equal(puts(d).length, 1, 'pressing the off button again sends nothing');
  });
});

// R1 in the Engine page: the picker follows the server's chat-model rule. A sidecar-protected chat model gets "Use it for"; a model served elsewhere or
// without its file does not; embedding, reranking and system models do not.
test('R1: the Engine row offers "Use it for" by the server’s chat-model rule: sidecar-protected yes; served elsewhere, no file, system, embedding label or embed name no', async () => {
  const st = world();
  const base = { sizeGB: 1.1, loaded: false, maxContext: 8192, suggested: false, source: 'cache', labels: [] };
  st.models.push(
    { ...base, name: 'sidecar-chat', sidecarProtected: true },
    { ...base, name: 'elsewhere-chat', servedElsewhere: true },
    { ...base, name: 'vec-labelled', labels: ['embedding'] },
    { ...base, name: 'my-embed-thing' },
    { ...base, name: 'sys-flagged', system: true },
  );
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    const helpersBtn = d.q('button[aria-controls="v2-models-helpers-list"]');
    if (helpersBtn && helpersBtn.getAttribute('aria-expanded') === 'false') await d.click(helpersBtn);
    const offered = async (name) => { await d.click(d.q(`[data-model="${name}"] > button`)); const yes = !!d.q(`[data-model="${name}"] select`); await d.click(d.q(`[data-model="${name}"] > button`)); return yes; };
    assert.equal(await offered('flash-9b'), true);
    assert.equal(await offered('sidecar-chat'), true, 'sidecar protection only stops it being unloaded');
    for (const name of ['elsewhere-chat', 'vec-labelled', 'my-embed-thing', 'sys-flagged']) assert.equal(await offered(name), false, name);
  });
});

// ---------- Connections: cloud accounts ----------

const card = (d, id) => d.q(`[data-account="${id}"]`);

test('Connections: one card per cloud account; not connected shows Connect with API key and a link to get a key', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    await page(d);
    assert.deepEqual(d.qa('[data-account]').map((c) => c.getAttribute('data-account')), ['anthropic', 'openai', 'google', 'openrouter']);
    const a = card(d, 'anthropic');
    assert.match(a.textContent, /Anthropic[\s\S]*Not connected/);
    assert.ok(a.querySelector('button[aria-label="Connect Anthropic with an API key"]'));
    assert.equal(a.querySelector('a').getAttribute('href'), 'https://console.anthropic.com/settings/keys');
    assert.equal(a.querySelector('a').getAttribute('rel'), 'noopener noreferrer');
    assert.equal(a.querySelector('button[aria-label="Disconnect Anthropic"]'), null);
  });
});

// #167: where `-webkit-text-security` is not drawn (older Firefox) the CSS mask does nothing, so the box becomes a real password box.
const openKeyBox = async (d, supports) => {
  global.CSS = { ...global.CSS, supports };
  await page(d);
  await d.click(card(d, 'anthropic').querySelector('button[aria-label="Connect Anthropic with an API key"]'));
  return card(d, 'anthropic').querySelector('input[name="provider-key"]');
};
const noValueInAria = (el, value) => {
  for (const a of el.getAttributeNames()) if (/^aria-/.test(a)) assert.ok(!el.getAttribute(a).includes(value), `${a} must not hold the key`);
  assert.ok(!el.hasAttribute('aria-valuetext'));
};

test('Secret key box: where text-security is supported it stays a masked text box, and the key never reaches aria attributes', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    const key = await openKeyBox(d, (p, v) => p === '-webkit-text-security' && v === 'disc');
    assert.equal(key.getAttribute('type'), 'text');
    assert.equal(key.getAttribute('autocomplete'), 'off');
    assert.match(key.getAttribute('style'), /text-security:\s*disc/);
    assert.equal(key.getAttribute('data-mask'), 'css');
    await d.setValue(key, 'sk-ant-secret-WXYZ');
    const now = card(d, 'anthropic').querySelector('input[name="provider-key"]');
    noValueInAria(now, 'sk-ant-secret-WXYZ');
    assert.equal(now.getAttribute('aria-description'), 'Secret key, hidden on screen.', 'the hint does not claim screen readers stay silent');
    assert.ok(!now.hasAttribute('aria-label'));
    await d.click(card(d, 'anthropic').querySelector('button[aria-label="Show key"]'));
    const shown = card(d, 'anthropic').querySelector('input[name="provider-key"]');
    assert.equal(shown.getAttribute('type'), 'text');
    assert.equal(shown.getAttribute('style') || '', '', 'Show key drops the CSS mask');
    assert.equal(shown.getAttribute('data-masked'), 'false');
    await d.click(card(d, 'anthropic').querySelector('button[aria-label="Hide key"]'));
    const hidden = card(d, 'anthropic').querySelector('input[name="provider-key"]');
    assert.equal(hidden.getAttribute('type'), 'text', 'still never a password box where the mask works');
    assert.match(hidden.getAttribute('style'), /text-security:\s*disc/, 'masked again');
  });
});

test('Secret key box: where text-security is unsupported it falls back to type=password, still without the key in aria attributes', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    const key = await openKeyBox(d, () => false);
    assert.equal(key.getAttribute('type'), 'password');
    assert.equal(key.getAttribute('autocomplete'), 'off');
    assert.equal(key.getAttribute('name'), 'provider-key');
    assert.ok(key.hasAttribute('data-1p-ignore'));
    assert.equal(key.getAttribute('data-lpignore'), 'true');
    assert.ok(key.hasAttribute('data-bwignore'));
    assert.equal(key.getAttribute('data-mask'), 'password');
    assert.ok(!(key.getAttribute('style') || '').includes('text-security'));
    await d.setValue(key, 'sk-ant-secret-WXYZ');
    const now = card(d, 'anthropic').querySelector('input[name="provider-key"]');
    noValueInAria(now, 'sk-ant-secret-WXYZ');
    assert.ok(now.getAttribute('aria-description'));
    await d.click(card(d, 'anthropic').querySelector('button[aria-label="Show key"]'));
    assert.equal(card(d, 'anthropic').querySelector('input[name="provider-key"]').getAttribute('type'), 'text', 'Show key reveals it');
    await d.click(card(d, 'anthropic').querySelector('button[aria-label="Hide key"]'));
    assert.equal(card(d, 'anthropic').querySelector('input[name="provider-key"]').getAttribute('type'), 'password');
  });
});

test('Connections: entering an API key tests it, then saves it; the key leaves the page and is never kept in the browser', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    await page(d);
    await d.click(card(d, 'anthropic').querySelector('button[aria-label="Connect Anthropic with an API key"]'));
    const key = card(d, 'anthropic').querySelector('input[name="provider-key"]');
    assert.ok(key, 'a box for the key');
    assert.notEqual(key.getAttribute('type'), 'password', 'iOS would offer the site login on a password box');
    assert.equal(key.getAttribute('autocomplete'), 'off');
    assert.doesNotMatch(key.getAttribute('name'), /password/i);
    assert.match(key.getAttribute('style'), /text-security:\s*disc/);
    const toggle = card(d, 'anthropic').querySelector('button[aria-label="Show key"]');
    assert.ok(!toggle.hasAttribute('aria-pressed'), 'the changing label alone says the state (no pressed "Hide key")');
    await d.click(toggle);
    assert.equal(card(d, 'anthropic').querySelector('input[name="provider-key"]').getAttribute('style') || '', '', 'unmasked');
    assert.ok(!card(d, 'anthropic').querySelector('button[aria-label="Hide key"]').hasAttribute('aria-pressed'));
    await d.click(card(d, 'anthropic').querySelector('button[aria-label="Hide key"]'));
    assert.match(card(d, 'anthropic').querySelector('input[name="provider-key"]').getAttribute('style'), /text-security:\s*disc/, 'masked again');
    await d.setValue(key, 'sk-ant-secret-WXYZ');
    await d.click(button(d, 'Check and connect'));
    await d.settle(150);
    const urls = d.requests.filter((r) => r.method === 'POST' && r.url.startsWith('/api/providers')).map((r) => r.url);
    assert.deepEqual(urls, ['/api/providers/test', '/api/providers'], 'tested first, then saved');
    assert.deepEqual(d.requests.find((r) => r.url === '/api/providers/test').body, { baseUrl: 'https://api.anthropic.com/v1/', apiKey: 'sk-ant-secret-WXYZ' });
    assert.equal(d.requests.find((r) => r.url === '/api/providers' && r.method === 'POST').body.label, 'Anthropic');
    assert.match(card(d, 'anthropic').textContent, /Connected[\s\S]*Signed in with key ••••WXYZ/);
    assert.match(d.text(), /Anthropic is connected/);
    assert.doesNotMatch(d.text(), /sk-ant-secret/);
    assert.equal(JSON.stringify({ ...d.w.localStorage }).includes('sk-ant'), false);
    assert.equal(JSON.stringify({ ...d.w.sessionStorage }).includes('sk-ant'), false);
  });
  const refused = world({ testRefuses: true });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: refused.handler }, async (d) => {
    await page(d);
    await d.click(card(d, 'openai').querySelector('button[aria-label="Connect OpenAI with an API key"]'));
    await d.setValue(card(d, 'openai').querySelector('input[name="provider-key"]'), 'sk-bad');
    await d.click(button(d, 'Check and connect'));
    await d.settle(150);
    assert.ok(card(d, 'openai').querySelector('[role="alert"]'));
    assert.doesNotMatch(d.text(), /\/srv|Error: 401/);
    assert.equal(d.requests.some((r) => r.url === '/api/providers' && r.method === 'POST'), false, 'nothing saved after a refused test');
  });
});

test('Connections: a connected account shows the roles it answers and Disconnect confirms before forgetting the key', async () => {
  const st = world({ providers: [{ id: 'p9', label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKeyMasked: '••••abcd' }], routing: { enabled: true, mode: 'hybrid', cloud: { providerId: 'p9', fast: '', smart: 'claude-x', code: 'claude-x' } } });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    await page(d);
    const a = card(d, 'anthropic');
    assert.match(a.textContent, /Connected[\s\S]*Signed in with key ••••abcd/);
    assert.match(a.textContent, /Answers: Smart \(claude-x\), Code \(claude-x\)/);
    assert.match(card(d, 'openai').textContent, /Not connected/);
    await d.click(a.querySelector('button[aria-label="Disconnect Anthropic"]'));
    assert.match(d.q('[role="alertdialog"]').textContent, /Disconnect Anthropic\?/);
    assert.equal(d.requests.some((r) => r.method === 'DELETE'), false, 'nothing sent before the confirm');
    await d.click(dialogButton(d, 'Disconnect'));
    await d.settle(150);
    assert.deepEqual(d.requests.filter((r) => r.method === 'DELETE').map((r) => r.url), ['/api/providers/p9']);
    assert.match(card(d, 'anthropic').textContent, /Not connected/);
    assert.match(d.text(), /Anthropic was disconnected and its key forgotten/);
  });
});

test('Connections: another engine address is added through the service form (tested, then saved) and listed apart from the account cards', async () => {
  const st = world({ providers: [{ id: 'p9', label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKeyMasked: '••••abcd' }] });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    await page(d);
    const other = d.qa('section').find((s) => /Other services and engine addresses/.test(s.querySelector('h3')?.textContent || ''));
    assert.ok(other);
    assert.doesNotMatch(other.textContent, /Anthropic/, 'an account card is not listed twice');
    await d.click(button(d, 'Add a service or engine address'));
    const input = (label) => [...d.qa('form label')].find((l) => l.textContent.startsWith(label))?.querySelector('input');
    await d.setValue(input('Name'), 'Second llama');
    await d.setValue(input('Web address of the service'), 'http://10.0.0.2:8080/v1');
    await d.click(button(d, 'Connect this service'));
    await d.settle(150);
    assert.deepEqual(d.requests.filter((r) => r.method === 'POST' && r.url.startsWith('/api/providers')).map((r) => r.url), ['/api/providers/test', '/api/providers']);
    assert.match(d.text(), /Second llama/);
    // Machines and who answers what are on the same page.
    assert.match(d.text(), /MS02/);
    assert.match(d.text(), /Who answers what/);
    assert.match(d.text(), /embed-small/);
  });
});

// ---------- Council review fixes (2026-12-01) ----------

test('paste reader: a direct link with a sign-in, or whose decoded file name is not one plain name, is refused; the host comes back', async () => {
  const { parseModelPaste } = await server.ssrLoadModule('/src/v2/data/hf-paste.ts');
  const reason = (v) => parseModelPaste(v).reason;
  assert.equal(reason('https://user:pass@example.org/x.gguf'), 'credentials');
  assert.equal(reason('https://token@example.org/x.gguf'), 'credentials');
  assert.equal(reason('https://user:pass@huggingface.co/a/b'), 'credentials');
  // The decoded name must match an allowlist; a name a second decode would change (double-encoded) is refused too.
  for (const bad of ['a%2Fb.gguf', 'a%252Fb.gguf', 'a%5Cb.gguf', 'a\uFF0Fb.gguf', 'a\u2215b.gguf', 'C:x.gguf', '.hidden.gguf', '%2E%2E.gguf', 'x..y.gguf', 'a%00b.gguf', 'a%0Ab.gguf', 'a%7Fb.gguf', 'tiny%20Q4.gguf', '-x.gguf', 'a%2525.gguf']) {
    assert.equal(reason(`https://example.org/m/${bad}`), 'badFile', bad);
  }
  assert.notEqual(parseModelPaste('https://example.org/m/x.gguf.').kind, 'url', 'a trailing dot is refused');
  assert.deepEqual(parseModelPaste('https://cdn.example.org:8443/m/Tiny-3B.Q4_K_M+v2.gguf'), { kind: 'url', url: 'https://cdn.example.org:8443/m/Tiny-3B.Q4_K_M+v2.gguf', filename: 'Tiny-3B.Q4_K_M+v2.gguf', host: 'cdn.example.org' });
});

test('Auto-tune: a picker of chat models only (never the embedding helper), Smart first; the status follows the pick', async () => {
  const st = world({ models: [
    { name: 'embed-small', sizeGB: 0.6, loaded: true, labels: ['embedding'], maxContext: 8192, suggested: false, sidecarProtected: true },
    { name: 'rerank-x', sizeGB: 0.3, loaded: true, labels: ['reranker'], maxContext: 8192, suggested: false },
    ...MODELS(),
  ] });
  await withDom(server, { role: 'admin', hash: '#/engine/autotune', handler: st.handler }, async (d) => {
    await page(d);
    const select = [...d.qa('label')].find((l) => l.textContent.startsWith('Model to tune')).querySelector('select');
    assert.deepEqual([...select.options].map((o) => o.value), ['synth-27b', 'flash-9b', 'nap-4b']);
    assert.equal(select.value, 'synth-27b', 'Smart\'s model first');
    const asked = () => d.requests.filter((r) => r.url.startsWith('/api/models/autotune?model=')).map((r) => decodeURIComponent(r.url.split('=')[1]));
    assert.deepEqual(asked(), ['synth-27b']);
    await d.act(async () => {
      Object.getOwnPropertyDescriptor(d.w.HTMLSelectElement.prototype, 'value').set.call(select, 'flash-9b');
      select.dispatchEvent(new d.w.Event('change', { bubbles: true }));
    });
    await d.settle(120);
    assert.equal(asked().at(-1), 'flash-9b');
    assert.match(d.text(), /Auto-tune · flash-9b/);
  });
});

test('page navigation is buttons with aria-current, not tabs: no tab roles and no aria-controls pointing at missing panels', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    assert.equal(d.qa('[role="tab"], [role="tablist"], [role="tabpanel"]').length, 0);
    for (const el of d.qa('nav [aria-controls]')) assert.ok(d.w.document.getElementById(el.getAttribute('aria-controls')), el.outerHTML);
    assert.deepEqual(d.qa('nav [data-section]').map((b) => [b.textContent.trim(), b.getAttribute('aria-current')]), [['Models', 'page'], ['Get a model', null], ['Connections', null]]);
    await d.click(d.q('nav [data-section="connections"]'));
    assert.equal(d.w.location.hash, '#/engine/connections');
  });
});

test('Connections: two providers on one host are both visible; the card shows the one this person can change, the list keeps the other removable', async () => {
  const providers = () => [
    { id: 'p1', label: 'Team OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', apiKeyMasked: '••••aaaa', shared: true },
    { id: 'p2', label: 'My OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', apiKeyMasked: '••••bbbb' },
  ];
  const other = (d) => d.qa('section').find((s) => /Other services and engine addresses/.test(s.querySelector('h3')?.textContent || ''));
  // A member: the card is their own key (changeable); the administrator's shared one is still listed (the server keeps it theirs).
  const member = world({ providers: providers() });
  await withDom(server, { role: 'member', hash: '#/engine/connections', handler: member.handler }, async (d) => {
    await page(d);
    assert.match(card(d, 'openrouter').textContent, /••••bbbb/);
    assert.ok(card(d, 'openrouter').querySelector('button[aria-label="Disconnect OpenRouter"]'));
    assert.match(other(d).textContent, /Team OpenRouter/);
    assert.doesNotMatch(other(d).textContent, /My OpenRouter/);
  });
  // An administrator can change both: the card takes the first, the list keeps the second with its Remove button.
  const admin = world({ providers: providers() });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: admin.handler }, async (d) => {
    await page(d);
    assert.match(card(d, 'openrouter').textContent, /••••aaaa/);
    assert.match(other(d).textContent, /My OpenRouter/);
    await d.click(d.q('button[aria-label="Remove My OpenRouter"]'));
    await d.click(dialogButton(d, 'Remove'));
    await d.settle(150);
    assert.deepEqual(d.requests.filter((r) => r.method === 'DELETE').map((r) => r.url), ['/api/providers/p2']);
    await d.click(card(d, 'openrouter').querySelector('button[aria-label="Disconnect OpenRouter"]'));
    await d.click(dialogButton(d, 'Disconnect'));
    await d.settle(150);
    assert.deepEqual(d.requests.filter((r) => r.method === 'DELETE').map((r) => r.url), ['/api/providers/p2', '/api/providers/p1']);
    assert.match(card(d, 'openrouter').textContent, /Not connected/);
  });
});

test('Connections: an account card changes its default model and memory size (as the old Settings editor did); an empty key box keeps the key', async () => {
  const st = world({ providers: [{ id: 'p9', label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKeyMasked: '••••abcd', defaultModel: 'claude-x', contextTokens: 100000 }] });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    await page(d);
    const a = () => card(d, 'anthropic');
    assert.match(a().textContent, /Model: claude-x · Memory: 100,000 tokens/);
    await d.click(a().querySelector('button[aria-label="Change Anthropic"]'));
    const input = (label) => [...a().querySelectorAll('label')].find((l) => l.textContent.startsWith(label))?.querySelector('input');
    const key = a().querySelector('input[name="provider-key"]');
    assert.equal(key.getAttribute('autocomplete'), 'off');
    assert.equal(key.getAttribute('data-lpignore'), 'true');
    assert.ok(key.hasAttribute('data-1p-ignore'));
    assert.equal(input('Model to use').value, 'claude-x');
    assert.equal(input('Context length').value, '100000');
    await d.setValue(input('Model to use'), 'claude-y');
    await d.setValue(input('Context length'), '12');
    await d.click(button(d, 'Save changes'));
    assert.match(a().querySelector('[role="alert"]').textContent, /2,048/, 'a size out of range is refused before sending');
    await d.setValue(input('Context length'), '200000');
    await d.click(button(d, 'Save changes'));
    await d.settle(150);
    assert.equal(d.requests.some((r) => r.url === '/api/providers/test'), false, 'no new key, so no new test');
    assert.deepEqual(d.requests.find((r) => r.method === 'PUT').body, { label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-y', contextTokens: 200000 });
    assert.match(a().textContent, /Model: claude-y · Memory: 200,000 tokens/);
    assert.match(a().textContent, /Anthropic was saved/);
    // A new key is tested first, then saved with the rest.
    await d.click(a().querySelector('button[aria-label="Change Anthropic"]'));
    await d.setValue(a().querySelector('input[name="provider-key"]'), 'sk-ant-new-WXYZ');
    await d.click(button(d, 'Save changes'));
    await d.settle(150);
    assert.deepEqual(d.requests.find((r) => r.url === '/api/providers/test').body, { baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant-new-WXYZ', providerId: 'p9' });
    assert.equal(d.requests.filter((r) => r.method === 'PUT').at(-1).body.apiKey, 'sk-ant-new-WXYZ');
    assert.match(a().textContent, /••••WXYZ/);
  });
});

test('Who answers what: a role cloud routing sends to an account says so with local fallback, and a local model that is not on this server is marked', async () => {
  const providers = [{ id: 'p9', label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKeyMasked: '••••abcd' }];
  const row = (d, id) => d.q(`tr[data-service="${id}"]`).textContent;
  const hybrid = world({ providers, roles: { fast: 'ghost-1b', smart: 'synth-27b' }, routing: { enabled: true, mode: 'hybrid', cloud: { providerId: 'p9', fast: '', smart: 'claude-x', code: '' } } });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: hybrid.handler }, async (d) => {
    await page(d);
    await d.settle(120);
    assert.match(row(d, 'chatSmart'), /claude-x[\s\S]*else: synth-27b on Primary host[\s\S]*Anthropic \(cloud\), local for private messages/);
    assert.match(row(d, 'chatFast'), /ghost-1b[\s\S]*Not on this server[\s\S]*Primary host/);
    assert.doesNotMatch(row(d, 'chatFast'), /This server/);
    assert.match(row(d, 'embedding'), /embed-small[\s\S]*MS02/);
    assert.doesNotMatch(row(d, 'embedding'), /Not on this server/, 'another machine\'s model is not checked against this list');
    assert.match(d.text(), /follow your cloud routing/);
  });
  const cloud = world({ providers, routing: { enabled: true, mode: 'cloud', cloud: { providerId: 'p9', fast: 'claude-f', smart: 'claude-x', code: '' } } });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: cloud.handler }, async (d) => {
    await page(d);
    await d.settle(120);
    assert.match(row(d, 'chatFast'), /claude-f[\s\S]*else: flash-9b on Primary host[\s\S]*Anthropic \(cloud\)/);
    assert.doesNotMatch(row(d, 'chatFast'), /private messages/);
  });
  const local = world({ providers, routing: { enabled: true, mode: 'local', cloud: { providerId: 'p9', fast: 'claude-f', smart: 'claude-x', code: '' } } });
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: local.handler }, async (d) => {
    await page(d);
    await d.settle(120);
    assert.match(row(d, 'chatSmart'), /synth-27b[\s\S]*Primary host/);
    assert.doesNotMatch(d.text(), /\(cloud\)/);
  });
});
