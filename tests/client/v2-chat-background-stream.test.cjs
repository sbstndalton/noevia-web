'use strict';
// P0 background chat streams: streams and their history saves live in chat-streams.ts keyed by chatId,
// so unmounting Chat or switching chats never aborts the reply or drops its save; returning to a live
// stream re-attaches without refetching history; only Stop and pagehide abort; markChatStreaming stays
// accurate while streaming in the background. jsdom through Vite SSR (not a real browser).
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, withDom, json } = require('./v2-dom-harness.cjs');

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

function createWorld(initial = {}) {
  const chats = {
    'chat-a': { history: [{ role: 'user', content: 'Earlier in A' }, { role: 'assistant', content: 'Earlier reply A' }], revision: 'rev-a-1' },
    'chat-b': { history: [{ role: 'user', content: 'Hello B' }, { role: 'assistant', content: 'Reply B' }], revision: 'rev-b-1' },
    ...initial,
  };
  let seq = 10;
  const saves = [];
  const historyGets = [];
  const streams = new Map(); // chatId -> { signal, push, finish, aborted }

  const handler = (rel, method, body) => {
    if (rel === '/api/workspace') {
      return {
        projects: [],
        freeChats: Object.keys(chats).map((id, i) => ({ id, title: `Chat ${id}`, updatedAt: 100 - i, createdAt: 100 - i })),
      };
    }
    let m;
    if ((m = /^\/api\/chats\/([^/]+)\/history$/.exec(rel))) {
      const id = decodeURIComponent(m[1]);
      if (method === 'GET') {
        historyGets.push(id);
        const rec = chats[id] || { history: [], revision: null };
        return { history: rec.history, revision: rec.revision };
      }
      if (method === 'POST') {
        const rec = chats[id] || (chats[id] = { history: [], revision: null });
        if (rec.revision && body.baseRevision !== rec.revision) {
          return json({ history: rec.history, revision: rec.revision }, 409);
        }
        rec.history = body.history;
        rec.revision = `rev-${id}-${++seq}`;
        saves.push({ chatId: id, baseRevision: body.baseRevision ?? null, revision: rec.revision, history: body.history });
        return { ok: true, revision: rec.revision };
      }
    }
    if (rel.startsWith('/api/tool-approvals')) return { pending: [] };
    if (rel === '/api/freechats' && method === 'POST') return { ok: true, skipped: [] };
    return undefined;
  };

  function installStreamFetch(d) {
    const inner = global.fetch;
    global.fetch = (input, init = {}) => {
      const rel = String(input).replace(/^https?:\/\/[^/]+/, '');
      if (rel !== '/api/chat') return inner(input, init);
      const body = init.body ? JSON.parse(init.body) : {};
      const chatId = body.chatId;
      d.requests.push({ url: '/api/chat', method: 'POST', body });
      const enc = new TextEncoder();
      let ctrl;
      const entry = {
        chatId,
        signal: init.signal,
        aborted: false,
        push(ev) {
          ctrl.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`));
        },
        finish() {
          ctrl.enqueue(enc.encode(`data: ${JSON.stringify({ type: 'done', model: 'm' })}\n\n`));
          ctrl.close();
        },
      };
      streams.set(chatId, entry);
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          ctrl = controller;
          init.signal?.addEventListener('abort', () => {
            entry.aborted = true;
            try { controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })); } catch { /* already closed */ }
          });
        },
      }), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    };
  }

  return { chats, saves, historyGets, streams, handler, installStreamFetch };
}

async function setupHarness(d, world, initialView = { mounted: true, chatId: 'chat-a', existing: true }) {
  try { (await d.ssr('/src/v2/data/chat-streams.ts')).resetChatStreams(); } catch { /* not present on origin/main */ }
  (await d.ssr('/src/v2/data/streaming-state.ts')).resetStreamingState();
  (await d.ssr('/src/shared/request-cache.ts')).clearRequestCache();
  world.installStreamFetch(d);

  const { useChat } = await d.ssr('/src/v2/data/use-chat.ts');
  const { WorkspaceProvider } = await d.ssr('/src/v2/data/workspace.tsx');
  const { React } = d;
  let latestChat = null;
  let setView = null;

  function ChatProbe({ chatId, existing }) {
    const chat = useChat(chatId, null, existing, null);
    latestChat = chat;
    const last = chat.messages[chat.messages.length - 1];
    return React.createElement('div', { 'data-testid': 'probe', 'data-chat': chatId, 'data-streaming': String(chat.streaming), 'data-loading': String(chat.loading) },
      React.createElement('span', { 'data-testid': 'reply-text' }, last?.content ?? ''),
      React.createElement('span', { 'data-testid': 'reply-flags' }, JSON.stringify({
        stopped: Boolean(last?.stopped),
        interrupted: Boolean(last?.interrupted),
        senderLabel: last?.senderLabel ?? null,
      })),
    );
  }

  function Host() {
    const [view, setV] = React.useState(initialView);
    setView = setV;
    return view.mounted ? React.createElement(ChatProbe, { chatId: view.chatId, existing: view.existing }) : null;
  }

  await d.mount(React.createElement(WorkspaceProvider, null, React.createElement(Host)));
  await d.waitFor(() => latestChat && !latestChat.loading && latestChat.messages.length > 0, { what: 'initial history load' });
  return {
    get chat() { return latestChat; },
    async updateView(next) {
      await d.act(async () => { setView(next); });
      await d.settle(40);
    },
  };
}

test('(a) Unmount the chat mid-stream: fetch signal is not aborted, stream completes, and saveChatHistory saves full reply for that chatId', async () => {
  const world = createWorld();
  await withDom(server, { hash: '#/chat/chat-a', handler: world.handler }, async (d) => {
    const h = await setupHarness(d, world);
    await d.act(async () => { void h.chat.send('Question A'); });
    await d.waitFor(() => world.streams.has('chat-a'), { what: 'chat-a stream started' });
    const streamA = world.streams.get('chat-a');

    await d.act(async () => { streamA.push({ type: 'delta', text: 'Part 1 ' }); });
    await d.waitFor(() => d.q('[data-testid="reply-text"]')?.textContent === 'Part 1 ', { what: 'partial reply rendered' });

    // Unmount Chat while stream is still live.
    await h.updateView({ mounted: false, chatId: 'chat-a', existing: true });
    assert.equal(streamA.signal.aborted, false, 'unmounting Chat must NOT abort the fetch signal');
    assert.equal(streamA.aborted, false);

    // Finish stream while unmounted.
    await d.act(async () => {
      streamA.push({ type: 'delta', text: 'Part 2' });
      streamA.finish();
    });
    await d.waitFor(() => world.saves.some((s) => s.chatId === 'chat-a' && s.history.some((m) => m.role === 'assistant' && m.content === 'Part 1 Part 2')), {
      what: 'saveChatHistory called for chat-a with the full reply',
    });
    assert.equal(streamA.signal.aborted, false);
    const saved = world.saves.at(-1);
    assert.equal(saved.chatId, 'chat-a');
    assert.equal(saved.history.at(-1).content, 'Part 1 Part 2');
  });
});

test('(b) Switch chatId A -> B mid-stream: A is not aborted, A transcript saves under A, B loads its own history, and B can send concurrently', async () => {
  const world = createWorld();
  await withDom(server, { hash: '#/chat/chat-a', handler: world.handler }, async (d) => {
    const h = await setupHarness(d, world);
    await d.act(async () => { void h.chat.send('Prompt in A'); });
    await d.waitFor(() => world.streams.has('chat-a'), { what: 'stream A started' });
    const streamA = world.streams.get('chat-a');
    await d.act(async () => { streamA.push({ type: 'delta', text: 'Answer A1 ' }); });

    // Switch to chat-b while chat-a is streaming.
    await h.updateView({ mounted: true, chatId: 'chat-b', existing: true });
    await d.waitFor(() => h.chat.chatId === 'chat-b' && !h.chat.loading && h.chat.messages.some((m) => m.content === 'Reply B'), {
      what: 'chat-b loaded its own history',
    });
    assert.equal(streamA.signal.aborted, false, 'switching chats must NOT abort chat-a');
    assert.equal(h.chat.streaming, false, 'chat-b is not streaming');

    // Sending in B is allowed while A streams in the background.
    await d.act(async () => { void h.chat.send('Prompt in B'); });
    await d.waitFor(() => world.streams.has('chat-b'), { what: 'stream B started while A still open' });
    const streamB = world.streams.get('chat-b');
    await d.act(async () => { streamB.push({ type: 'delta', text: 'Answer B' }); streamB.finish(); });

    // Finish A in the background while viewing B.
    await d.act(async () => { streamA.push({ type: 'delta', text: 'Answer A2' }); streamA.finish(); });
    await d.waitFor(() => world.saves.some((s) => s.chatId === 'chat-a' && s.history.some((m) => m.content === 'Answer A1 Answer A2')), {
      what: 'chat-a saved full transcript under chat-a',
    });
    await d.waitFor(() => world.saves.some((s) => s.chatId === 'chat-b' && s.history.some((m) => m.content === 'Answer B')), {
      what: 'chat-b saved full transcript under chat-b',
    });
    // Viewing B still shows B's transcript, untouched by A.
    assert.ok(h.chat.messages.some((m) => m.content === 'Answer B'));
    assert.ok(!h.chat.messages.some((m) => String(m.content).includes('Answer A')));
  });
});

test('(c) Remount A while still streaming: live partial reply shows, further deltas appear, history is not refetched over it, and revision stays consistent', async () => {
  const world = createWorld();
  await withDom(server, { hash: '#/chat/chat-a', handler: world.handler }, async (d) => {
    const h = await setupHarness(d, world);
    const getsBeforeSend = world.historyGets.filter((id) => id === 'chat-a').length;

    await d.act(async () => { void h.chat.send('Stream while away'); });
    await d.waitFor(() => world.streams.has('chat-a'), { what: 'stream A started' });
    const streamA = world.streams.get('chat-a');
    await d.act(async () => { streamA.push({ type: 'delta', text: 'Before leave. ' }); });

    // Unmount and wait for a delta while away.
    await h.updateView({ mounted: false, chatId: 'chat-a', existing: true });
    await d.act(async () => { streamA.push({ type: 'delta', text: 'While away. ' }); });
    await d.settle(30);

    // Remount A while still streaming.
    await h.updateView({ mounted: true, chatId: 'chat-a', existing: true });
    assert.equal(h.chat.streaming, true, 'remounted A shows live streaming state');
    assert.equal(h.chat.loading, false, 'remounted A does not show loading');
    assert.equal(d.q('[data-testid="reply-text"]').textContent, 'Before leave. While away. ');
    assert.equal(world.historyGets.filter((id) => id === 'chat-a').length, getsBeforeSend, 'history must NOT be refetched over a live stream');

    // Second send to the same streaming chat stays blocked.
    const postCountBefore = d.requests.filter((r) => r.url === '/api/chat').length;
    await d.act(async () => { await h.chat.send('Blocked second send'); });
    assert.equal(d.requests.filter((r) => r.url === '/api/chat').length, postCountBefore, 'second send while streaming stays blocked');

    // Further deltas appear live.
    await d.act(async () => { streamA.push({ type: 'delta', text: 'After return.' }); });
    await d.waitFor(() => d.q('[data-testid="reply-text"]')?.textContent === 'Before leave. While away. After return.', {
      what: 'further deltas appear after remount',
    });

    await d.act(async () => { streamA.finish(); });
    await d.waitFor(() => !h.chat.streaming && world.saves.some((s) => s.chatId === 'chat-a' && s.history.at(-1).content === 'Before leave. While away. After return.'), {
      what: 'stream A settled and saved',
    });

    // Follow-up send uses the updated revision without a 409 conflict.
    await d.act(async () => { void h.chat.send('Follow-up after reattach'); });
    await d.waitFor(() => world.streams.get('chat-a')?.chatId === 'chat-a' && d.requests.filter((r) => r.url === '/api/chat').length === postCountBefore + 1, {
      what: 'follow-up stream started',
    });
    const streamA2 = world.streams.get('chat-a');
    await d.act(async () => { streamA2.push({ type: 'delta', text: 'Second reply' }); streamA2.finish(); });
    await d.waitFor(() => world.saves.some((s) => s.chatId === 'chat-a' && s.history.at(-1).content === 'Second reply'), {
      what: 'follow-up saved without revision conflict',
    });
    assert.equal(h.chat.saveError, null);
  });
});

test('(d) Stop still aborts and marks the reply stopped; pagehide still aborts and marks it interrupted', async () => {
  // Part 1: explicit Stop
  const worldStop = createWorld();
  await withDom(server, { hash: '#/chat/chat-a', handler: worldStop.handler }, async (d) => {
    const h = await setupHarness(d, worldStop);
    await d.act(async () => { void h.chat.send('Stop me'); });
    await d.waitFor(() => worldStop.streams.has('chat-a'), { what: 'stream started for stop' });
    const streamA = worldStop.streams.get('chat-a');
    await d.act(async () => { streamA.push({ type: 'delta', text: 'Partial before stop' }); });
    await d.waitFor(() => d.q('[data-testid="reply-text"]')?.textContent === 'Partial before stop');

    await d.act(async () => { h.chat.stop(); });
    await d.waitFor(() => !h.chat.streaming && h.chat.messages.at(-1)?.stopped === true, { what: 'reply marked stopped' });
    assert.equal(streamA.signal.aborted, true);
    assert.equal(h.chat.messages.at(-1).content, 'Partial before stop');
  });

  // Part 2: pagehide (including when backgrounded)
  const worldHide = createWorld();
  await withDom(server, { hash: '#/chat/chat-a', handler: worldHide.handler }, async (d) => {
    const h = await setupHarness(d, worldHide);
    await d.act(async () => { void h.chat.send('Unload me'); });
    await d.waitFor(() => worldHide.streams.has('chat-a'), { what: 'stream started for pagehide' });
    const streamA = worldHide.streams.get('chat-a');
    await d.act(async () => { streamA.push({ type: 'delta', text: 'Partial before pagehide' }); });

    // Even if unmounted, pagehide aborts the background stream and marks it interrupted.
    await h.updateView({ mounted: false, chatId: 'chat-a', existing: true });
    await d.act(async () => { d.w.dispatchEvent(new d.w.Event('pagehide')); });
    await d.waitFor(() => streamA.signal.aborted && worldHide.saves.some((s) => s.chatId === 'chat-a' && s.history.at(-1)?.interrupted === true), {
      what: 'pagehide aborted stream and persisted interrupted reply',
    });
    const saved = worldHide.saves.at(-1);
    assert.equal(saved.history.at(-1).content, 'Partial before pagehide');
    assert.equal(saved.history.at(-1).interrupted, true);
  });
});

test('(e) markChatStreaming stays true during a background stream and becomes false only after it settles', async () => {
  const world = createWorld();
  await withDom(server, { hash: '#/chat/chat-a', handler: world.handler }, async (d) => {
    const h = await setupHarness(d, world);
    const streamingState = await d.ssr('/src/v2/data/streaming-state.ts');
    assert.equal(streamingState.anyChatStreaming(), false);

    await d.act(async () => { void h.chat.send('Background check'); });
    await d.waitFor(() => world.streams.has('chat-a'), { what: 'stream started' });
    assert.equal(streamingState.anyChatStreaming(), true, 'true while mounted and streaming');

    // Switch away to chat-b and unmount altogether: anyChatStreaming must stay true.
    await h.updateView({ mounted: true, chatId: 'chat-b', existing: true });
    assert.equal(streamingState.anyChatStreaming(), true, 'true after switching to another chat');
    await h.updateView({ mounted: false, chatId: 'chat-b', existing: true });
    assert.equal(streamingState.anyChatStreaming(), true, 'true after unmounting Chat');

    // Complete the stream in the background.
    await d.act(async () => {
      const streamA = world.streams.get('chat-a');
      streamA.push({ type: 'delta', text: 'Done' });
      streamA.finish();
    });
    await d.waitFor(() => !streamingState.anyChatStreaming(), { what: 'anyChatStreaming false after stream finishes' });
    assert.equal(streamingState.anyChatStreaming(), false);
  });
});
