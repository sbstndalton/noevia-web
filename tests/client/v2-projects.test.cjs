'use strict';
// Parity group "Projects" (docs/qa/v2-parity-matrix-2026-11-29.md D1, D3 to D7): edit instructions, memory, archive and
// restore, files (add, drag and drop, delete) and folder import, all inside v2. Pure rules live in
// src/v2/lib/projects-model.ts; the cards are rendered in jsdom through Vite's SSR pipeline against a small in-memory
// server (fetch stub) so what is saved is what the next read returns.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

let server;
test.before(async () => {
  const { createServer } = require('./vite-ssr-server.cjs');
  server = await createServer({ configFile: false, root: ROOT, server: { middlewareMode: true }, appType: 'custom', plugins: [(await import('@vitejs/plugin-react')).default()] });
});
test.after(async () => { await server.close(); });
const loaded = new Map();
const ssr = (p) => { if (!loaded.has(p)) loaded.set(p, server.ssrLoadModule(p)); return loaded.get(p); };
const model = () => ssr('/src/v2/lib/projects-model.ts');

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const project = (over = {}) => ({ id: 'p1', name: 'Kitchen', goal: 'Meal plans', instructions: '', memories: [], files: [], chats: [], createdAt: 1, updatedAt: 1, ...over });

// ── DOM harness: jsdom globals, a fetch stub backed by one in-memory workspace ─────────────────────

async function withDom(fn, { projects = [project()], onRequest } = {}) {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/ui-v2.html', pretendToBeVisual: true });
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const saved = {};
  const domNames = Object.getOwnPropertyNames(w).filter((k) => /^(HTML|SVG)\w*Element$|^(Element|Node|Event|MouseEvent|KeyboardEvent|MutationObserver|DocumentFragment|CustomEvent|FocusEvent|DragEvent|File|FileReader|Blob|FileList|DataTransfer)$/.test(k));
  const names = ['window', 'document', 'localStorage', 'fetch', 'Headers', 'ResizeObserver', 'IS_REACT_ACT_ENVIRONMENT', ...domNames];
  for (const k of names) saved[k] = Object.getOwnPropertyDescriptor(global, k);
  Object.assign(global, { window: w, document: w.document, localStorage: w.localStorage, Headers: w.Headers, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IS_REACT_ACT_ENVIRONMENT: true });
  for (const k of domNames) Object.defineProperty(global, k, { value: w[k], configurable: true, writable: true });
  const world = { projects: projects.map((p) => ({ ...p })), requests: [], failNext: new Set() };
  global.fetch = async (input, init = {}) => {
    const u = String(input);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    world.requests.push({ url: u, method, body });
    const custom = onRequest && onRequest(u, method, body, world);
    if (custom) return custom;
    const key = `${method} ${u.replace(/^https?:\/\/[^/]+/, '')}`;
    for (const f of world.failNext) if (key.includes(f)) { world.failNext.delete(f); return json({ error: 'Could not do that right now.' }, 500); }
    const rel = u.replace(/^https?:\/\/[^/]+/, '');
    let m;
    if (rel === '/api/workspace') return json({ projects: world.projects, freeChats: [] });
    if ((m = /^\/api\/projects\/([^/]+)\/config$/.exec(rel))) { Object.assign(world.projects.find((p) => p.id === m[1]), body); return json({ ok: true }); }
    if ((m = /^\/api\/projects\/([^/]+)\/files$/.exec(rel)) && method === 'DELETE') {
      const p = world.projects.find((x) => x.id === m[1]); p.files = p.files.filter((f) => f.name !== body.path); return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  };
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;
  const root = createRoot(w.document.getElementById('root'));
  const mount = async (el) => { await act(async () => { root.render(el); }); };
  const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const setValue = async (el, value) => {
    await act(async () => {
      const proto = el instanceof w.HTMLTextAreaElement ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new w.Event('input', { bubbles: true }));
    });
  };
  const click = (el) => act(async () => { el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); });
  const q = (sel) => w.document.querySelector(sel);
  const qa = (sel) => [...w.document.querySelectorAll(sel)];
  const byText = (tag, text) => qa(tag).find((n) => n.textContent.includes(text));
  const ws = await ssr('/src/v2/data/workspace.tsx');
  const wrap = (el) => React.createElement(ws.WorkspaceProvider, null, el);
  // A card shown the way the screen shows it: from the workspace list, so a save is visible only once it is read back.
  const live = (Card, id = 'p1', extra = {}) => function Live() { const { projects } = ws.useWorkspace(); const p = projects.find((x) => x.id === id); return p ? React.createElement(Card, { project: p, ...extra }) : null; };
  try {
    return await fn({ React, load: ssr, mount: (el) => mount(wrap(el)), live, settle, setValue, click, q, qa, byText, w, world, act });
  } finally {
    await act(async () => { root.unmount(); });
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(global, k, d); else delete global[k]; }
    dom.window.close();
  }
}

// ── 1. Edit instructions ─────────────────────────────────────────────────────────────────────

test('dirty check: trailing spaces and line endings do not count as a change', async () => {
  const { isDirty } = await model();
  assert.equal(isDirty('Be brief.', 'Be brief.'), false);
  assert.equal(isDirty('Be brief.', 'Be brief.\n'), false);
  assert.equal(isDirty('a\nb', 'a\r\nb'), false);
  assert.equal(isDirty(undefined, ''), false);
  assert.equal(isDirty('Be brief.', 'Be very brief.'), true);
  assert.equal(isDirty('', 'x'), true);
});

test('instructions: editable, Save is off until something changes, save sends the text and the screen reads it back', async () => {
  await withDom(async ({ React, load, mount, live, settle, setValue, click, q, byText, world }) => {
    const { InstructionsCard } = await load('/src/v2/surfaces/ProjectCards.tsx');
    await mount(React.createElement(live(InstructionsCard)));
    await settle();
    const box = q('textarea[aria-label="Project instructions"]');
    assert.ok(box, 'a text box, not read-only text');
    assert.equal(box.readOnly, false);
    assert.doesNotMatch(q('[data-slot=card]').textContent, /classic/i);
    const save = byText('button', 'Save instructions');
    assert.equal(save.disabled, true, 'nothing to save yet');
    await setValue(box, 'Answer briefly.');
    assert.match(q('[role=status]').textContent, /not saved yet/);
    assert.equal(byText('button', 'Save instructions').disabled, false);
    await click(byText('button', 'Save instructions'));
    await settle();
    const post = world.requests.find((r) => r.method === 'POST' && r.url.endsWith('/api/projects/p1/config'));
    assert.deepEqual(post.body, { instructions: 'Answer briefly.' });
    assert.equal(world.projects[0].instructions, 'Answer briefly.');
    assert.equal(q('textarea[aria-label="Project instructions"]').value, 'Answer briefly.');
    assert.equal(q('[role=status]').textContent, 'Saved.');
    assert.equal(byText('button', 'Save instructions').disabled, true, 'saved: nothing left to save');
  });
});

test('instructions: a failed save keeps the typed text, says so in plain words, and can be tried again', async () => {
  await withDom(async ({ React, load, mount, live, settle, setValue, click, q, byText, world }) => {
    const { InstructionsCard } = await load('/src/v2/surfaces/ProjectCards.tsx');
    await mount(React.createElement(live(InstructionsCard)));
    await settle();
    await setValue(q('textarea'), 'Always show commands.');
    world.failNext.add('/config');
    await click(byText('button', 'Save instructions'));
    await settle();
    assert.match(q('[role=alert]').textContent, /Could not do that right now|Could not save the instructions/);
    assert.doesNotMatch(q('[role=alert]').textContent, /\/api\/|HTTP \d|500/);
    assert.equal(q('textarea').value, 'Always show commands.', 'the text is not lost');
    assert.equal(world.projects[0].instructions, '', 'nothing was saved');
    await click(byText('button', 'Save instructions'));
    await settle();
    assert.equal(world.projects[0].instructions, 'Always show commands.');
    assert.equal(q('[role=alert]'), null);
  });
});

test('instructions: Discard puts the saved text back; an outside change shows unless there is unsaved typing', async () => {
  await withDom(async ({ React, load, mount, live, settle, setValue, click, q, byText, world, w }) => {
    const { InstructionsCard } = await load('/src/v2/surfaces/ProjectCards.tsx');
    world.projects[0].instructions = 'Saved text';
    await mount(React.createElement(live(InstructionsCard)));
    await settle();
    assert.equal(q('textarea').value, 'Saved text');
    await setValue(q('textarea'), 'Half typed');
    await click(byText('button', 'Discard'));
    assert.equal(q('textarea').value, 'Saved text');
    assert.equal(byText('button', 'Discard'), undefined, 'Discard only appears with changes');
    // Another tab changes it: with no unsaved typing the box follows.
    world.projects[0].instructions = 'Changed elsewhere';
    w.dispatchEvent(new w.Event('cowork:workspace-changed'));
    await settle();
    assert.equal(q('textarea').value, 'Changed elsewhere');
    // With unsaved typing the box is left alone.
    await setValue(q('textarea'), 'Mine');
    world.projects[0].instructions = 'Changed again';
    w.dispatchEvent(new w.Event('cowork:workspace-changed'));
    await settle();
    assert.equal(q('textarea').value, 'Mine');
  });
});
