'use strict';
// G3 Memory (account): what the assistant remembers about the signed-in person, for every member. jsdom through Vite
// SSR with a fetch stub that records every request (not a real browser: no layout, no focus rings, no real timing).
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, withDom, json } = require('./v2-dom-harness.cjs');

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

function world(over = {}) {
  const st = { memories: ['I live in Oslo', 'I prefer metric units'], useProjectMemories: true, failRead: false, failWrite: false, ...over };
  const handler = (rel, method, body) => {
    if (rel !== '/api/account/memory') return undefined;
    if (method === 'GET') return st.failRead ? json({ error: 'GET /api/account/memory failed: 500' }, 500) : { memories: st.memories, useProjectMemories: st.useProjectMemories, updatedAt: 1, maxItems: 4, maxItemChars: 300 };
    if (st.failWrite) return json({ error: 'PUT /api/account/memory failed: 500' }, 500);
    st.memories = body.memories; st.useProjectMemories = body.useProjectMemories;
    return { memories: st.memories, useProjectMemories: st.useProjectMemories, updatedAt: 2, maxItems: 4, maxItemChars: 300 };
  };
  return { st, handler };
}

const writes = (requests) => requests.filter((r) => r.method === 'PUT');
const buttonIn = (d, root, label) => d.qa(`${root} button`).find((b) => b.textContent.trim() === label);
const mountPane = async (d) => { const m = await d.ssr('/src/v2/shell/MemoryPane.tsx'); await d.mount(d.React.createElement(m.MemoryPane)); await d.settle(); };

test('a member sees what the assistant remembers, and no administrator request is sent', async () => {
  const { handler } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    const t = d.text();
    assert.match(t, /I live in Oslo/); assert.match(t, /I prefer metric units/);
    assert.match(t, /2 of 4 lines used/);
    assert.match(t, /nothing is added automatically/i);
    assert.deepEqual(d.requests.filter((r) => r.url.startsWith('/api/admin/')), []);
    assert.deepEqual(d.requests.map((r) => `${r.method} ${r.url}`), ['GET /api/account/memory']);
  });
});

test('an empty memory says so in plain words and still lets the person add a line', async () => {
  const { handler, st } = world({ memories: [] });
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    assert.match(d.text(), /Nothing is remembered yet/);
    assert.equal(d.byText('button', 'Forget everything'), undefined, 'nothing to clear');
    await d.setValue(d.q('input[placeholder="I prefer metric units"]'), '  I   like tea ');
    await d.click(d.byText('button', 'Remember this'));
    await d.settle();
    assert.deepEqual(writes(d.requests).map((r) => r.body), [{ memories: ['I like tea'], useProjectMemories: true }]);
    assert.deepEqual(st.memories, ['I like tea']);
    assert.match(d.text(), /Remembered/);
  });
});

test('editing a line saves it and the screen shows what the server kept', async () => {
  const { handler, st } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    await d.click(d.q('button[aria-label="Edit: I live in Oslo"]'));
    const input = d.q('input[aria-label="Edit this line"]');
    assert.equal(input.value, 'I live in Oslo');
    await d.setValue(input, 'I live in Bergen');
    await d.click(d.byText('button', 'Save'));
    await d.settle();
    assert.deepEqual(writes(d.requests).map((r) => r.body), [{ memories: ['I live in Bergen', 'I prefer metric units'], useProjectMemories: true }]);
    assert.deepEqual(st.memories, ['I live in Bergen', 'I prefer metric units']);
    assert.match(d.text(), /I live in Bergen/); assert.doesNotMatch(d.text(), /I live in Oslo/);
    assert.equal(d.q('input[aria-label="Edit this line"]'), null, 'edit field closed');
  });
});

test('emptying an edit asks before forgetting, and Cancel changes nothing', async () => {
  const { handler } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    await d.click(d.q('button[aria-label="Edit: I live in Oslo"]'));
    await d.setValue(d.q('input[aria-label="Edit this line"]'), '   ');
    await d.click(d.byText('button', 'Save'));
    assert.ok(d.q('[role="alertdialog"]'), 'a confirmation opened');
    assert.match(d.q('[role="alertdialog"]').textContent, /I live in Oslo/);
    assert.deepEqual(writes(d.requests), [], 'nothing was sent yet');
    await d.click(buttonIn(d, '[role="alertdialog"]', 'Cancel'));
    assert.deepEqual(writes(d.requests), []);
    assert.ok(d.q('input[aria-label="Edit this line"]'), 'the edit stays open so nothing is lost');
  });
});

test('forgetting one line is confirmed first, says it cannot be undone, then removes only that line', async () => {
  const { handler, st } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    await d.click(d.q('button[aria-label="Forget: I prefer metric units"]'));
    const dialog = d.q('[role="alertdialog"]');
    assert.match(dialog.textContent, /I prefer metric units/);
    assert.match(dialog.textContent, /cannot be undone/);
    assert.deepEqual(writes(d.requests), [], 'asking sent nothing');
    await d.click(buttonIn(d, '[role="alertdialog"]', 'Cancel'));
    assert.deepEqual(writes(d.requests), []);
    await d.click(d.q('button[aria-label="Forget: I prefer metric units"]'));
    await d.click(buttonIn(d, '[role="alertdialog"]', 'Forget'));
    await d.settle();
    assert.deepEqual(writes(d.requests).map((r) => r.body), [{ memories: ['I live in Oslo'], useProjectMemories: true }]);
    assert.deepEqual(st.memories, ['I live in Oslo']);
    assert.match(d.text(), /Forgotten/);
  });
});

test('clearing everything states how many lines go, and needs a confirmation', async () => {
  const { handler, st } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    await d.click(d.byText('button', 'Forget everything'));
    const dialog = d.q('[role="alertdialog"]');
    assert.match(dialog.textContent, /all 2 lines/);
    assert.match(dialog.textContent, /cannot be undone/);
    assert.match(dialog.textContent, /projects and the Diary is not affected/);
    assert.deepEqual(writes(d.requests), []);
    await d.click(buttonIn(d, '[role="alertdialog"]', 'Forget everything'));
    await d.settle();
    assert.deepEqual(writes(d.requests).map((r) => r.body), [{ memories: [], useProjectMemories: true }]);
    assert.deepEqual(st.memories, []);
    assert.match(d.text(), /Nothing is remembered yet/);
  });
});

test('the project-memory switch keeps the lines and sends the new choice', async () => {
  const { handler, st } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    await d.click(d.q('button[role="switch"][aria-label="Also use what my projects remember"]'));
    await d.settle();
    assert.deepEqual(writes(d.requests).map((r) => r.body), [{ memories: ['I live in Oslo', 'I prefer metric units'], useProjectMemories: false }]);
    assert.equal(st.useProjectMemories, false);
  });
});

test('a failed read says so plainly, keeps the page, and Try again recovers', async () => {
  const { handler, st } = world({ failRead: true });
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    const t = d.text();
    assert.match(t, /could not be loaded/);
    assert.doesNotMatch(t, /\/api\/|500|failed:/, 'no route or status text');
    assert.ok(d.byText('button', 'Try again'));
    assert.equal(d.q('button[role="switch"]').disabled, true, 'nothing can be changed while the list is unknown');
    assert.equal(d.q('input[placeholder="I prefer metric units"]'), null, 'cannot add on top of an unread list');
    st.failRead = false;
    await d.click(d.byText('button', 'Try again'));
    await d.settle();
    assert.match(d.text(), /I live in Oslo/);
    assert.doesNotMatch(d.text(), /could not be loaded/);
  });
});

test('a failed save says so plainly and the list on screen is unchanged', async () => {
  const { handler, st } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    st.failWrite = true;
    await d.click(d.q('button[aria-label="Forget: I live in Oslo"]'));
    await d.click(buttonIn(d, '[role="alertdialog"]', 'Forget'));
    await d.settle();
    const t = d.text();
    assert.match(t, /That did not save/);
    assert.doesNotMatch(t, /\/api\/|500|failed:/);
    assert.match(t, /I live in Oslo/, 'still listed: it was not forgotten');
    assert.deepEqual(st.memories, ['I live in Oslo', 'I prefer metric units']);
  });
});

test('the list is full: adding is switched off and the page says how to make room', async () => {
  const { handler } = world({ memories: ['a', 'b', 'c', 'd'] });
  await withDom(server, { role: 'member', handler }, async (d) => {
    await mountPane(d);
    assert.match(d.text(), /4 of 4 lines used\. To add more, forget a line first/);
    assert.equal(d.byText('button', 'Remember this').disabled, true);
  });
});

test('the Settings dialog lists Memory for a member', async () => {
  const { handler } = world();
  await withDom(server, { role: 'member', handler }, async (d) => {
    const { SettingsDialog } = await d.ssr('/src/v2/shell/SettingsDialog.tsx');
    const { useTheme } = await d.ssr('/src/v2/shell/theme.ts');
    const { useLayout } = await d.ssr('/src/v2/shell/layout.ts');
    const Host = () => d.React.createElement(SettingsDialog, { open: true, category: 'Memory', onOpenChange() {}, themeState: useTheme(), layoutState: useLayout(), onResetUi() {} });
    await d.mount(d.React.createElement(Host));
    await d.settle();
    assert.ok(d.qa('button').some((b) => b.textContent.trim() === 'Memory'), 'Memory is a Settings page');
    assert.match(d.text(), /What the assistant remembers about you/);
    assert.match(d.text(), /I live in Oslo/);
    assert.deepEqual(d.requests.filter((r) => r.url.startsWith('/api/admin/')), []);
  });
});
