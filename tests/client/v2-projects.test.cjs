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
  const names = ['window', 'document', 'localStorage', 'fetch', 'Headers', 'ResizeObserver', 'IS_REACT_ACT_ENVIRONMENT', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', ...domNames];
  for (const k of names) saved[k] = Object.getOwnPropertyDescriptor(global, k);
  Object.assign(global, { window: w, document: w.document, localStorage: w.localStorage, Headers: w.Headers, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IS_REACT_ACT_ENVIRONMENT: true, getComputedStyle: w.getComputedStyle.bind(w), requestAnimationFrame: (f) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout });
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
  // Radix opens a menu on Enter and switches a tab on mouse-down; jsdom has no pointer events to send.
  const key = (el, k) => act(async () => { el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
  const press = (el) => act(async () => { el.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); el.dispatchEvent(new w.MouseEvent('mouseup', { bubbles: true, button: 0 })); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); });
  const q = (sel) => w.document.querySelector(sel);
  const qa = (sel) => [...w.document.querySelectorAll(sel)];
  const byText = (tag, text) => qa(tag).find((n) => n.textContent.includes(text));
  const ws = await ssr('/src/v2/data/workspace.tsx');
  const { ShellContext } = await ssr('/src/v2/shell/shell-context.tsx');
  const shell = { isMobile: false, isTablet: false, inspectorOpen: false, setInspectorOpen() {}, openHistory() {}, openSettings() {}, layout: {}, setLayout() {} };
  const wrap = (el) => React.createElement(ShellContext.Provider, { value: shell }, React.createElement(ws.WorkspaceProvider, null, el));
  // A card shown the way the screen shows it: from the workspace list, so a save is visible only once it is read back.
  const live = (Card, id = 'p1', extra = {}) => function Live() { const { projects } = ws.useWorkspace(); const p = projects.find((x) => x.id === id); return p ? React.createElement(Card, { project: p, ...extra }) : null; };
  try {
    return await fn({ React, load: ssr, mount: (el) => mount(wrap(el)), live, settle, setValue, click, key, press, q, qa, byText, w, world, act });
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

// ── 2. Memory ────────────────────────────────────────────────────────────────────────────────

test('memory text: one fact per line, blank lines and padding dropped, forgetting one keeps the rest in order', async () => {
  const { parseMemory, memoryText, memoryWithout } = await model();
  assert.deepEqual(parseMemory('  Likes tea \n\n\r\nNo nuts\n'), ['Likes tea', 'No nuts']);
  assert.deepEqual(parseMemory(''), []);
  assert.equal(memoryText(['a', 'b']), 'a\nb');
  assert.equal(memoryText(undefined), '');
  assert.deepEqual(memoryWithout(['a', 'b', 'c'], 1), ['a', 'c']);
  assert.deepEqual(memoryWithout(undefined, 0), []);
});

test('memory: facts are listed, editable as text, forgotten one at a time behind a confirm, or all at once', async () => {
  await withDom(async ({ React, load, mount, live, settle, setValue, click, q, qa, byText, world }) => {
    const { MemoryCard } = await load('/src/v2/surfaces/ProjectCards.tsx');
    world.projects[0].memories = ['Prefers short answers', 'Allergic to nuts', 'Cooks for four'];
    await mount(React.createElement(live(MemoryCard)));
    await settle();
    assert.match(q('[data-slot=card]').textContent, /Only you/);
    assert.match(q('[data-slot=card]').textContent, /Allergic to nuts/);
    // Forget one: a confirm first, and cancelling changes nothing.
    await click(q('button[aria-label="Forget: Allergic to nuts"]'));
    assert.match(q('[role=alertdialog]').textContent, /Allergic to nuts.*removed from the memory/);
    await click(byText('button', 'Keep it'));
    assert.equal(world.projects[0].memories.length, 3);
    await click(q('button[aria-label="Forget: Allergic to nuts"]'));
    await click(byText('[role=alertdialog] button', 'Forget'));
    await settle();
    assert.deepEqual(world.projects[0].memories, ['Prefers short answers', 'Cooks for four']);
    assert.equal(q('button[aria-label="Forget: Allergic to nuts"]'), null);
    // Edit as text: fix a fact and add one.
    await click(q('button[aria-label="Edit memory"]'));
    const box = q('textarea[aria-label^="Project memory"]');
    assert.equal(box.value, 'Prefers short answers\nCooks for four');
    assert.equal(byText('button', 'Save memory').disabled, true);
    await setValue(box, 'Prefers short answers\nCooks for five\n\nVegetarian on Fridays');
    await click(byText('button', 'Save memory'));
    await settle();
    assert.deepEqual(world.projects[0].memories, ['Prefers short answers', 'Cooks for five', 'Vegetarian on Fridays']);
    assert.equal(q('textarea'), null, 'back to the list');
    // Forget everything.
    await click(byText('button', 'Forget everything'));
    assert.match(q('[role=alertdialog]').textContent, /3 facts/);
    await click(byText('[role=alertdialog] button', 'Forget everything'));
    await settle();
    assert.deepEqual(world.projects[0].memories, []);
    assert.match(q('[data-slot=card]').textContent, /Nothing remembered yet/);
    assert.equal(qa('button[aria-label^="Forget"]').length, 0);
  });
});

test('memory: a failed save says so in plain words and keeps the edit open', async () => {
  await withDom(async ({ React, load, mount, live, settle, setValue, click, q, byText, world }) => {
    const { MemoryCard } = await load('/src/v2/surfaces/ProjectCards.tsx');
    world.projects[0].memories = ['One'];
    await mount(React.createElement(live(MemoryCard)));
    await settle();
    await click(q('button[aria-label="Edit memory"]'));
    await setValue(q('textarea'), 'One\nTwo');
    world.failNext.add('/config');
    await click(byText('button', 'Save memory'));
    await settle();
    assert.match(q('[role=alert]').textContent, /Could not/);
    assert.equal(q('textarea').value, 'One\nTwo');
    assert.deepEqual(world.projects[0].memories, ['One']);
  });
});

// ── 3. Archive and restore ───────────────────────────────────────────────────────────────────

test('library lists: pinned first then newest, search matches name and description, archived kept apart', async () => {
  const { splitProjects, archivePatch } = await model();
  const list = [
    project({ id: 'a', name: 'Alpha', updatedAt: 10 }),
    project({ id: 'b', name: 'Beta', goal: 'tomato soup', updatedAt: 30 }),
    project({ id: 'c', name: 'Gamma', pinned: true, updatedAt: 5 }),
    project({ id: 'd', name: 'Old tomato notes', archived: true, updatedAt: 99 }),
  ];
  const all = splitProjects(list);
  assert.deepEqual(all.active.map((p) => p.id), ['c', 'b', 'a']);
  assert.deepEqual(all.archived.map((p) => p.id), ['d']);
  const found = splitProjects(list, ' TOMATO ');
  assert.deepEqual(found.active.map((p) => p.id), ['b']);
  assert.deepEqual(found.archived.map((p) => p.id), ['d']);
  assert.deepEqual(archivePatch(true), { archived: true });
  assert.deepEqual(archivePatch(false), { archived: false });
});

test('archive: the menu asks first, nothing changes on Cancel, Archive hides the project and keeps it under Archived; Restore brings it back', async () => {
  await withDom(async ({ React, load, mount, settle, click, key, press, q, qa, byText, world }) => {
    const { Library } = await load('/src/v2/surfaces/Projects.tsx');
    world.projects.push(project({ id: 'p2', name: 'Garden', archived: true }));
    await mount(React.createElement(Library, { onOpen() {}, onNew() {} }));
    await settle();
    const names = () => qa('[data-slot=card-title]').map((n) => n.textContent);
    assert.deepEqual(names(), ['Kitchen'], 'archived projects are not in Yours');
    assert.match(q('[role=tablist]').textContent, /Archived \(1\)/);
    // Archive Kitchen from its menu.
    await key(q('button[aria-label="Kitchen actions"]'), 'Enter');
    await click(byText('[role=menuitem]', 'Archive project'));
    assert.match(q('[role=alertdialog]').textContent, /Archive “Kitchen”\?[\s\S]*Its chats, files and memory are kept/);
    await click(byText('[role=alertdialog] button', 'Cancel'));
    assert.equal(world.projects[0].archived, undefined, 'cancel changes nothing');
    await key(q('button[aria-label="Kitchen actions"]'), 'Enter');
    await click(byText('[role=menuitem]', 'Archive project'));
    await click(byText('[role=alertdialog] button', 'Archive project'));
    await settle();
    assert.deepEqual(world.requests.filter((r) => r.url.endsWith('/p1/config')).map((r) => r.body), [{ archived: true }]);
    assert.deepEqual(names(), [], 'gone from Yours');
    assert.match(q('[role=tablist]').textContent, /Archived \(2\)/);
    assert.match(q('body').textContent, /All your projects are archived/);
    // The Archived tab lists both, each with a Restore button.
    await press(byText('[role=tab]', 'Archived'));
    assert.deepEqual(names().sort(), ['Garden', 'Kitchen']);
    assert.equal(qa('button').filter((b) => b.textContent === 'Restore').length, 2);
    await click(qa('button').filter((b) => b.textContent === 'Restore')[0]);
    await settle();
    assert.equal(world.projects.filter((p) => p.archived).length, 1);
    assert.equal(world.requests.filter((r) => r.url.endsWith('/config')).at(-1).body.archived, false);
    await press(byText('[role=tab]', 'Yours'));
    assert.equal(names().length, 1, 'the restored project is back in Yours');
  });
});

test('archive: a failed change shows plain words and leaves the project where it was', async () => {
  await withDom(async ({ React, load, mount, settle, click, q, qa, press, byText, world }) => {
    const { Library } = await load('/src/v2/surfaces/Projects.tsx');
    world.projects[0].archived = true;
    await mount(React.createElement(Library, { onOpen() {}, onNew() {} }));
    await settle();
    await press(byText('[role=tab]', 'Archived'));
    world.failNext.add('/config');
    await click(qa('button').find((b) => b.textContent === 'Restore'));
    await settle();
    assert.match(q('[role=alert]').textContent, /Could not/);
    assert.equal(world.projects[0].archived, true);
  });
});

test('archived project page says so and offers Restore; an active one offers Archive in its menu', async () => {
  await withDom(async ({ React, load, mount, live, settle, click, q, byText, world }) => {
    const { ProjectHome } = await load('/src/v2/surfaces/Projects.tsx');
    world.projects[0].archived = true;
    const Home = live(ProjectHome);
    await mount(React.createElement(Home));
    await settle();
    assert.match(q('body').textContent, /This project is archived/);
    assert.equal(q('button[aria-label="Project actions"]'), null, 'no Archive for an archived project');
    await click(byText('button', 'Restore project'));
    await settle();
    assert.equal(world.projects[0].archived, false);
    assert.doesNotMatch(q('body').textContent, /This project is archived/);
    assert.ok(q('button[aria-label="Project actions"]'));
  });
});
