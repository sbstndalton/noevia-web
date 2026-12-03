'use strict';
// UI PR4 (plan 2026-12-03-9slot-autorouter §2.3 steps 4–5): a reply that carries `answeredBy: { kind: "cloud", label }` shows a visible
// "Answered by cloud" chip with the label, a turn that overflowed while its lane was busy shows a "Busy, using …" notice, and a reply
// without either field (or with a malformed one) shows neither. jsdom through Vite SSR with a fetch stub that streams server events.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, withDom, json } = require('./v2-dom-harness.cjs');

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

const PROJECT = { id: 'p1', name: 'Kitchen', goal: '', instructions: '', memories: [], files: [], chats: [{ id: 'c1', title: 'Dinners', updatedAt: 1, createdAt: 1 }], createdAt: 1, updatedAt: 1 };
const sse = (...evs) => new Response(evs.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });

function world(events) {
  return (rel, method) => {
    if (rel === '/api/workspace') return { projects: [PROJECT], freeChats: [] };
    if (rel === '/api/chats/c1/history' && method === 'GET') return { history: [], revision: 'r1' };
    if (rel === '/api/chats/c1/history' && method === 'POST') return { ok: true, revision: 'r2' };
    if (rel === '/api/chat') return sse(...events, { type: 'done', model: 'm' });
    if (rel.startsWith('/api/tool-approvals')) return { pending: [] };
    if (rel.includes('/context-window')) return json({ error: 'none' }, 404);
    if (rel.includes('/context')) return { project: null };
    return undefined;
  };
}
async function sendOne(d, text) {
  (await d.ssr('/src/v2/data/chat-draft.ts')).resetDraftClaim();
  (await d.ssr('/src/shared/request-cache.ts')).clearRequestCache();
  const { ChatSurface } = await d.ssr('/src/v2/surfaces/Chat.tsx');
  const { WorkspaceProvider } = await d.ssr('/src/v2/data/workspace.tsx');
  await d.mount(d.React.createElement(WorkspaceProvider, null, d.React.createElement(ChatSurface)));
  await d.settle(250);
  await d.setValue(d.qa('textarea[aria-label="Message"]')[0], text);
  await d.click(d.qa('button[aria-label="Send"]')[0]);
  await d.settle(300);
}

test('answered_by with kind cloud shows the "Answered by cloud" chip with the server label', async () => {
  const events = [{ type: 'answered_by', answeredBy: { kind: 'cloud', label: 'Cloud account A' } }, { type: 'delta', text: 'Hello.' }];
  await withDom(server, { hash: '#/chat/c1', handler: world(events) }, async (d) => {
    await sendOne(d, 'hi');
    await d.waitFor(() => d.qa('[data-testid="answered-by-cloud"]').length, { what: 'the cloud chip' });
    const chip = d.qa('[data-testid="answered-by-cloud"]')[0];
    assert.equal(chip.textContent, 'Answered by cloud · Cloud account A');
    assert.equal(chip.getAttribute('title'), 'This reply came from Cloud account A, a cloud service.');
    assert.match(d.text(), /Hello\./);
  });
});

test('answeredBy riding on the meta event shows the chip too; a local answer shows none', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: world([{ type: 'meta', model: 'm', answeredBy: { kind: 'cloud', label: 'Cloud account B' } }, { type: 'delta', text: 'B.' }]) }, async (d) => {
    await sendOne(d, 'hi');
    await d.waitFor(() => d.qa('[data-testid="answered-by-cloud"]').length, { what: 'the cloud chip' });
    assert.match(d.qa('[data-testid="answered-by-cloud"]')[0].textContent, /Cloud account B/);
  });
  await withDom(server, { hash: '#/chat/c1', handler: world([{ type: 'answered_by', answeredBy: { kind: 'local', label: 'This server' } }, { type: 'delta', text: 'C.' }]) }, async (d) => {
    await sendOne(d, 'hi');
    assert.match(d.text(), /C\./);
    assert.equal(d.qa('[data-testid="answered-by-cloud"]').length, 0);
  });
});

test('an overflow event shows the visible "Busy, using …" notice', async () => {
  const events = [{ type: 'overflow', busyWith: 'image_gen', label: 'Quick lane' }, { type: 'delta', text: 'D.' }];
  await withDom(server, { hash: '#/chat/c1', handler: world(events) }, async (d) => {
    await sendOne(d, 'hi');
    await d.waitFor(() => d.qa('[data-testid="overflow-notice"]').length, { what: 'the busy notice' });
    assert.equal(d.qa('[data-testid="overflow-notice"]')[0].textContent, 'Busy, using Quick lane');
    assert.ok(!d.text().includes('image_gen'), 'the slot code is not shown');
  });
});

test('without the fields, or with malformed ones, neither the chip nor the notice renders', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: world([{ type: 'delta', text: 'E.' }]) }, async (d) => {
    await sendOne(d, 'hi');
    assert.match(d.text(), /E\./);
    assert.equal(d.qa('[data-testid="answered-by-cloud"]').length, 0);
    assert.equal(d.qa('[data-testid="overflow-notice"]').length, 0);
  });
  const bad = [{ type: 'answered_by', answeredBy: { kind: 'moon', label: 'X' } }, { type: 'answered_by', answeredBy: { kind: 'cloud', label: '' } }, { type: 'overflow', busyWith: 'fast_worker' }, { type: 'delta', text: 'F.' }];
  await withDom(server, { hash: '#/chat/c1', handler: world(bad) }, async (d) => {
    await sendOne(d, 'hi');
    assert.match(d.text(), /F\./);
    assert.equal(d.qa('[data-testid="answered-by-cloud"]').length, 0);
    assert.equal(d.qa('[data-testid="overflow-notice"]').length, 0);
  });
});
