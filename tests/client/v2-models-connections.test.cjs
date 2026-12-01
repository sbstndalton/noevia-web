'use strict';
// Models & connections (2026-12-01 redesign of the Engine page): the model list grouped by state, the "Get a model" paste field (Hugging
// Face link or id, size preview, start), and Connections (one card per cloud account, other services and engine addresses).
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
  assert.deepEqual(parseModelPaste('https://huggingface.co/unsloth/Qwen3-8B-GGUF'), hf('unsloth/Qwen3-8B-GGUF'));
  assert.deepEqual(parseModelPaste('  huggingface.co/unsloth/Qwen3-8B-GGUF/tree/main  '), hf('unsloth/Qwen3-8B-GGUF'));
  assert.deepEqual(parseModelPaste('https://hf.co/unsloth/Qwen3-8B-GGUF?library=gguf'), hf('unsloth/Qwen3-8B-GGUF'));
  assert.deepEqual(parseModelPaste('https://huggingface.co/unsloth/Qwen3-8B-GGUF/blob/main/Qwen3-8B-Q4_K_M.gguf'), hf('unsloth/Qwen3-8B-GGUF', 'Qwen3-8B-Q4_K_M.gguf'));
  assert.deepEqual(parseModelPaste('https://huggingface.co/a/b/resolve/main/sub%20dir/x-Q8_0.gguf?download=true'), hf('a/b', 'sub dir/x-Q8_0.gguf'));
  assert.deepEqual(parseModelPaste('unsloth/Qwen3-8B-GGUF'), hf('unsloth/Qwen3-8B-GGUF'));
  assert.deepEqual(parseModelPaste('unsloth/Qwen3-8B-GGUF:Q4_K_M'), hf('unsloth/Qwen3-8B-GGUF', null, 'Q4_K_M'));
  assert.deepEqual(parseModelPaste('unsloth/Qwen3-8B-GGUF:Qwen3-8B-Q6_K.gguf'), hf('unsloth/Qwen3-8B-GGUF', 'Qwen3-8B-Q6_K.gguf'));
  assert.deepEqual(parseModelPaste('unsloth/Qwen3-8B-GGUF/UD/Qwen3-8B-UD-Q4_K_XL.gguf'), hf('unsloth/Qwen3-8B-GGUF', 'UD/Qwen3-8B-UD-Q4_K_XL.gguf'));
  assert.deepEqual(parseModelPaste('https://example.org/models/tiny-Q4_0.gguf'), { kind: 'url', url: 'https://example.org/models/tiny-Q4_0.gguf', filename: 'tiny-Q4_0.gguf' });
  const reason = (v) => parseModelPaste(v).reason;
  assert.equal(reason(''), 'empty');
  assert.equal(reason('   '), 'empty');
  assert.equal(reason('qwen'), 'badRepo');
  assert.equal(reason('owner/../etc'), 'badRepo');
  assert.equal(reason('owner/name:bad tag'), 'notModel');
  assert.equal(reason('https://huggingface.co/models?search=qwen'), 'notModel');
  assert.equal(reason('https://huggingface.co/datasets/a/b'), 'notModel');
  assert.equal(reason('https://huggingface.co/a/b/blob/main/README.md'), 'notGguf');
  assert.equal(reason('http://example.org/x.gguf'), 'insecure');
  assert.equal(reason('ftp://example.org/x.gguf'), 'notModel');
  assert.equal(reason('https://example.org/page.html'), 'notGguf');
  assert.equal(reason('owner/name/../../x.gguf'), 'badRepo');
});

// ---------- A world: models, the model service and providers ----------

const MODELS = () => [
  { name: 'qwen-27b', sizeGB: 17.1, loaded: true, labels: ['vision'], maxContext: 131072, suggested: false, source: 'cache' },
  { name: 'flash-9b', sizeGB: 9.4, loaded: false, labels: [], maxContext: 65536, suggested: false, source: 'cache' },
  { name: 'nap-4b', sizeGB: 2.5, loaded: true, status: 'sleeping', labels: [], maxContext: 32768, suggested: false, source: 'cache' },
  ...['lib-a', 'lib-b', 'lib-c'].map((name) => ({ name, sizeGB: null, loaded: false, failed: true, missingFile: true, labels: [], maxContext: null, suggested: false })),
];
const REPO = {
  repo: 'unsloth/Qwen3-8B-GGUF',
  groups: [
    { shardBase: '', shards: null, bytes: 5.03e9, quant: 'Q4_K_M', projector: false, files: [{ path: 'Qwen3-8B-Q4_K_M.gguf', bytes: 5.03e9 }], fit: [{ name: 'B50', verdict: 'fits' }] },
    { shardBase: '', shards: null, bytes: 8.71e9, quant: 'Q8_0', projector: false, files: [{ path: 'Qwen3-8B-Q8_0.gguf', bytes: 8.71e9 }], fit: [{ name: 'B50', verdict: 'tight' }] },
    { shardBase: 'BF16/Qwen3-8B-BF16', shards: 2, bytes: 16.4e9, quant: 'BF16', projector: false, files: [{ path: 'BF16/Qwen3-8B-BF16-00001-of-00002.gguf', bytes: 8.2e9 }, { path: 'BF16/Qwen3-8B-BF16-00002-of-00002.gguf', bytes: 8.2e9 }], fit: [{ name: 'B50', verdict: 'oom' }] },
    { shardBase: '', shards: null, bytes: 0.7e9, quant: null, projector: true, files: [{ path: 'mmproj-F16.gguf', bytes: 0.7e9 }], fit: [] },
  ],
};

function world(over = {}) {
  const st = {
    models: MODELS(), roles: { fast: 'flash-9b', smart: 'qwen-27b' }, free: 200e9, jobs: [], providers: [], nextId: 1, routing: { enabled: true, mode: 'hybrid', cloud: { providerId: '', fast: '', smart: '', code: '' } },
    testRefuses: false, ...over,
  };
  st.handler = (rel, method, body) => {
    if (rel === '/api/models/installed') return st.models;
    if (rel === '/api/stats') return { up: true };
    if (rel === '/api/auto-roles' && method === 'GET') return { configured: true, roles: st.roles };
    if (rel === '/api/auto-roles' && method === 'PUT') { st.roles = body; return { configured: true }; }
    if (rel.startsWith('/api/model-manager/search/repo?repo=')) {
      const repo = decodeURIComponent(rel.split('=')[1]);
      return repo === REPO.repo ? REPO : { repo, groups: [], error: '404 Client Error' };
    }
    if (rel === '/api/model-manager/overview') return { modelsDir: { path: '/models', disk: { free: st.free } } };
    if (rel === '/api/model-manager/downloads' && method === 'POST') { st.jobs.push({ id: `j${st.jobs.length + 1}`, repo: body.repo, filename: body.path || body.filename || `${body.shardBase}-00001-of-00002.gguf`, status: 'queued', pct: 0 }); return { queued: [body.path || body.shardBase || body.filename] }; }
    if (rel === '/api/model-manager/downloads' && method === 'GET') return { jobs: st.jobs };
    if (rel === '/api/providers' && method === 'GET') return { providers: st.providers };
    if (rel === '/api/providers/test' && method === 'POST') return st.testRefuses ? json({ error: 'Error: 401 at /srv/x', code: 'providerAuth' }, 400) : { ok: true, models: ['m1'] };
    if (rel === '/api/providers' && method === 'POST') {
      const p = { id: `p${st.nextId++}`, label: body.label, baseUrl: body.baseUrl.replace(/\/+$/, ''), apiKeyMasked: body.apiKey ? `••••${body.apiKey.slice(-4)}` : null, defaultModel: body.defaultModel, shared: !!body.shared };
      st.providers.push(p); return p;
    }
    let m;
    if ((m = /^\/api\/providers\/(p\d+)$/.exec(rel)) && method === 'DELETE') { st.providers = st.providers.filter((p) => p.id !== m[1]); return { ok: true }; }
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
const dialogButton = (d, label) => d.qa('[role="alertdialog"] button').find((b) => b.textContent.trim() === label);

// ---------- Grouping ----------

test('the model list is grouped: Loaded now, Ready, and the not-found entries folded behind a count; a sleeping model reads as ready', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine', handler: st.handler }, async (d) => {
    await page(d);
    const names = (id) => d.qa(`[aria-labelledby="v2-models-${id}"] [data-model]`).map((li) => li.getAttribute('data-model'));
    assert.deepEqual(names('loaded'), ['qwen-27b']);
    assert.deepEqual(names('ready'), ['flash-9b', 'nap-4b']);
    assert.deepEqual(names('notFound'), [], 'folded');
    assert.match(d.q('#v2-models-loaded').textContent, /Loaded now\s*1/);
    assert.match(d.q('#v2-models-ready').textContent, /Ready\s*2/);
    assert.match(d.q('#v2-models-notFound').textContent, /Not found by the app\s*3/);
    assert.match(d.text(), /1 loaded now · 3 on this server/);
    // The row says size, context and the chat roles it holds at a glance.
    const row = d.q('[data-model="qwen-27b"]').textContent;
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
    assert.deepEqual(d.requests.find((r) => r.url === '/api/auto-roles' && r.method === 'PUT').body, { fast: 'flash-9b', smart: 'qwen-27b', code: 'flash-9b' });
    assert.match(d.text(), /flash-9b now answers as Code/);
  });
});

// ---------- Get a model ----------

const field = (d) => d.q('input[aria-label="Model link or id"]');
async function paste(d, text) { await d.setValue(field(d), text); await d.click(button(d, 'Check')); await d.settle(120); }

test('Get a model: a Hugging Face link shows the files with size, quant and fit before anything downloads; the pasted quant is preselected', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/get', handler: st.handler }, async (d) => {
    await page(d);
    assert.equal(d.q('[role="tab"][aria-selected="true"]').textContent.trim(), 'Get a model');
    await paste(d, 'https://huggingface.co/unsloth/Qwen3-8B-GGUF');
    assert.equal(d.requests.filter((r) => r.url.startsWith('/api/model-manager/search/repo?repo=unsloth%2FQwen3-8B-GGUF')).length, 1);
    const labels = d.qa('fieldset label').map((l) => l.textContent);
    assert.equal(labels.length, 3, 'the vision projector is not offered on its own');
    assert.match(labels[0], /Q4_K_M[\s\S]*5\.0 GB[\s\S]*Fits this server/);
    assert.match(labels[2], /BF16[\s\S]*2 parts[\s\S]*Too big for memory/);
    assert.ok(d.qa('fieldset input[type="radio"]')[0].checked, 'the first file that fits is chosen');
    assert.match(d.text(), /Will download Qwen3-8B-Q4_K_M\.gguf \(Q4_K_M, 5\.0 GB\)/);
    assert.match(d.text(), /Free space on the models disk: 200\.0 GB/);
    assert.equal(d.requests.some((r) => r.url === '/api/model-manager/downloads' && r.method === 'POST'), false, 'nothing downloaded yet');
    // The id form with a tag preselects that quant.
    await paste(d, 'unsloth/Qwen3-8B-GGUF:Q8_0');
    assert.ok(d.qa('fieldset input[type="radio"]')[1].checked);
    assert.match(d.text(), /Will download Qwen3-8B-Q8_0\.gguf \(Q8_0, 8\.7 GB\)/);
    // A quant the repository does not have says so instead of silently picking another.
    await paste(d, 'unsloth/Qwen3-8B-GGUF:Q2_K');
    assert.match(d.text(), /Q2_K is not in this repository/);
  });
});

test('Get a model: Download sends the model service\'s own body, says it is queued and shows the progress list', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/get', handler: st.handler }, async (d) => {
    await page(d);
    await paste(d, 'unsloth/Qwen3-8B-GGUF:Q8_0');
    await d.click(button(d, 'Download (8.7 GB)'));
    await d.settle(150);
    assert.deepEqual(d.requests.find((r) => r.url === '/api/model-manager/downloads' && r.method === 'POST').body, { repo: 'unsloth/Qwen3-8B-GGUF', path: 'Qwen3-8B-Q8_0.gguf', target: '' });
    assert.match(d.text(), /Qwen3-8B-Q8_0\.gguf is queued\. Its progress shows below\./);
    assert.equal(field(d).value, '', 'the field is cleared for the next one');
    assert.match(d.text(), /Qwen3-8B-Q8_0\.gguf[\s\S]*Queued|Queued[\s\S]*Qwen3-8B-Q8_0\.gguf/);
    // A split file goes by its shard base.
    await paste(d, 'unsloth/Qwen3-8B-GGUF:BF16');
    await d.click(button(d, 'Download (16.4 GB)'));
    await d.settle(150);
    assert.deepEqual(d.requests.filter((r) => r.url === '/api/model-manager/downloads' && r.method === 'POST')[1].body, { repo: 'unsloth/Qwen3-8B-GGUF', shardBase: 'BF16/Qwen3-8B-BF16', target: '' });
  });
});

test('Get a model: bad input, an unknown repository and a file too big for the disk are plain sentences; nothing is downloaded', async () => {
  const st = world({ free: 6e9 });
  await withDom(server, { role: 'admin', hash: '#/engine/get', handler: st.handler }, async (d) => {
    await page(d);
    await paste(d, 'qwen');
    assert.match(d.q('[role="alert"]').textContent, /should look like owner\/name/);
    assert.equal(field(d).getAttribute('aria-invalid'), 'true');
    assert.equal(d.requests.some((r) => r.url.startsWith('/api/model-manager/search')), false, 'no lookup for bad input');
    await paste(d, 'https://huggingface.co/a/b/blob/main/README.md');
    assert.match(d.q('[role="alert"]').textContent, /not a GGUF model file/);
    await paste(d, 'nobody/nothing');
    assert.match(d.q('[role="alert"]').textContent, /Hugging Face did not find nobody\/nothing, or it is private/);
    assert.doesNotMatch(d.text(), /404 Client Error/);
    await paste(d, 'unsloth/Qwen3-8B-GGUF:Q8_0');
    assert.match(d.text(), /Not enough room: the models disk has 6\.0 GB free/);
    assert.equal(button(d, 'Download (8.7 GB)').disabled, true);
    assert.equal(d.requests.some((r) => r.url === '/api/model-manager/downloads' && r.method === 'POST'), false);
  });
});

test('Get a model: a direct https .gguf link is offered as that file (size once it starts) and queued as a URL download', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/get', handler: st.handler }, async (d) => {
    await page(d);
    await paste(d, 'https://example.org/models/tiny-Q4_0.gguf');
    assert.match(d.text(), /Direct link to tiny-Q4_0\.gguf/);
    await d.click(button(d, 'Download this file'));
    await d.settle(120);
    assert.deepEqual(d.requests.find((r) => r.url === '/api/model-manager/downloads' && r.method === 'POST').body, { url: 'https://example.org/models/tiny-Q4_0.gguf', filename: 'tiny-Q4_0.gguf', target: '' });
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

test('Connections: entering an API key tests it, then saves it; the key leaves the page and is never kept in the browser', async () => {
  const st = world();
  await withDom(server, { role: 'admin', hash: '#/engine/connections', handler: st.handler }, async (d) => {
    await page(d);
    await d.click(card(d, 'anthropic').querySelector('button[aria-label="Connect Anthropic with an API key"]'));
    const key = card(d, 'anthropic').querySelector('input[type="password"]');
    assert.ok(key, 'a password box for the key');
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
    await d.setValue(card(d, 'openai').querySelector('input[type="password"]'), 'sk-bad');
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
