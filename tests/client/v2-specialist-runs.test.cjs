'use strict';
// Native AG-UI runs on the Assistants page, behind the `specialistRuns` feature flag.
// jsdom through Vite SSR with a stub fetch returning a ReadableStream of SSE frames.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, withDom, json } = require('./v2-dom-harness.cjs');
const { makeWorld } = require('./v2-spaces-world.cjs');

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

const sseResponse = (chunks) => {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for (const c of chunks) {
        await new Promise((r) => setTimeout(r, 5));
        controller.enqueue(typeof c === 'string' ? enc.encode(c) : c);
      }
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
};

const frame = (id, ev) => `id: ${id}\ndata: ${JSON.stringify(ev)}\n\n`;

async function mountAssistant(d) {
  (await d.ssr('/src/shared/request-cache.ts')).clearRequestCache();
  (await d.ssr('/src/v2/data/chat-draft.ts')).resetDraftClaim();
  const { AssistantsSurface } = await d.ssr('/src/v2/surfaces/Assistants.tsx');
  const { WorkspaceProvider } = await d.ssr('/src/v2/data/workspace.tsx');
  await d.mount(d.React.createElement(WorkspaceProvider, null, d.React.createElement(AssistantsSurface)));
  await d.settle(200);
}

const sendMsg = async (d, text) => {
  await d.setValue(d.q('textarea[aria-label="Message"]'), text);
  await d.click(d.q('button[aria-label="Send"]'));
};

test('SSE parser handles split frames, split UTF-8 chunks, comments and CRLF', async () => {
  const { createSseParser, parseAguiEvent } = await server.ssrLoadModule('/src/shared/agui-sse.ts');
  const parser = createSseParser();
  const enc = new TextEncoder();
  const full = ': ping\r\n\r\nid: r1:0\r\ndata: {"type":"TEXT_MESSAGE_CONTENT",\r\ndata: "messageId":"m1","delta":"café"}\r\n\r\nid: r1:1\ndata: {"type":"RUN_FINISHED","threadId":"cw1","runId":"r1"}\n\n';
  const bytes = enc.encode(full);
  // Split at arbitrary byte boundaries, including inside the multi-byte 'é' (0xc3 0xa9)
  const caféIdx = bytes.indexOf(0xc3);
  const parts = [
    bytes.slice(0, caféIdx + 1),
    bytes.slice(caféIdx + 1, caféIdx + 15),
    bytes.slice(caféIdx + 15, bytes.length - 1),
    bytes.slice(bytes.length - 1),
  ];
  const frames = [];
  for (const p of parts) frames.push(...parser.push(p));
  frames.push(...parser.finish());
  assert.equal(frames.length, 2);
  assert.equal(frames[0].id, 'r1:0');
  assert.equal(parseAguiEvent(frames[0]).delta, 'café');
  assert.equal(frames[1].id, 'r1:1');
  assert.equal(parseAguiEvent(frames[1]).type, 'RUN_FINISHED');
});

test('specialistRuns feature flag is in FeatureName and all 9 settings locales', () => {
  const root = path.join(__dirname, '..', '..');
  const apiSrc = fs.readFileSync(path.join(root, 'src', 'shared', 'features', 'api.ts'), 'utf8');
  assert.match(apiSrc, /'specialistRuns'/);
  for (const locale of ['en-GB', 'de-DE', 'es-ES', 'fr-FR', 'it-IT', 'nb-NO', 'nl-NL', 'pt-BR', 'sv-SE']) {
    const src = fs.readFileSync(path.join(root, 'src', 'shared', 'i18n', 'settings', `${locale}.ts`), 'utf8');
    for (const id of ['label', 'description']) {
      const m = new RegExp(`'features\\.item\\.specialistRuns\\.${id}':\\s*"([^"]+)"`).exec(src);
      assert.ok(m && m[1].trim(), `${locale}: features.item.specialistRuns.${id}`);
    }
  }
});

for (const flag of [false, 'absent']) {
  test(`flag ${flag === 'absent' ? 'absent' : 'off'}: Assistants uses old /api/chat path and never calls /runs`, async () => {
    const w = makeWorld();
    const handler = (rel, method, body) => {
      if (rel === '/api/features') return { flags: flag === 'absent' ? {} : { specialistRuns: false } };
      return w.handler(rel, method, body);
    };
    await withDom(server, { hash: '#/assistants/cw1', handler }, async (d) => {
      await mountAssistant(d);
      await sendMsg(d, 'Hello Writer');
      await d.settle(150);
      assert.equal(d.requests.filter((r) => r.url.includes('/runs')).length, 0);
      assert.match(d.w.location.hash, /^#\/chat\//);
    });
  });
}

test('happy path: POST /runs then SSE stream renders thinking, text, and finishes', async () => {
  const w = makeWorld();
  const capturedHeaders = [];
  const handler = (rel, method, body) => {
    if (rel === '/api/features') return { flags: { specialistRuns: true } };
    if (rel === '/api/specialists/cw1/runs' && method === 'POST') {
      return json({ run: { id: 'run-1' } }, 201);
    }
    if (rel === '/api/specialists/cw1/runs/run-1/events' && method === 'GET') {
      return sseResponse([
        frame('run-1:0', { type: 'RUN_STARTED', threadId: 'cw1', runId: 'run-1' }),
        frame('run-1:1', { type: 'THINKING_START' }),
        frame('run-1:2', { type: 'THINKING_TEXT_MESSAGE_CONTENT', delta: 'Planning reply.' }),
        frame('run-1:3', { type: 'THINKING_END' }),
        frame('run-1:4', { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' }),
        frame('run-1:5', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Hello ' }),
        frame('run-1:6', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'world!' }),
        frame('run-1:7', { type: 'TEXT_MESSAGE_END', messageId: 'm1' }),
        frame('run-1:8', { type: 'RUN_FINISHED', threadId: 'cw1', runId: 'run-1' }),
      ]);
    }
    return w.handler(rel, method, body);
  };
  await withDom(server, { hash: '#/assistants/cw1', handler }, async (d) => {
    d.w.document.cookie = 'cowork_csrf=test-csrf-123';
    const origFetch = global.fetch;
    global.fetch = (input, init = {}) => {
      capturedHeaders.push({ url: String(input), method: init.method || 'GET', headers: Object.fromEntries(new Headers(init.headers).entries()) });
      return origFetch(input, init);
    };
    try {
      await mountAssistant(d);
      await sendMsg(d, 'Write a greeting');
      await d.waitFor(() => d.text().includes('Hello world!'), { what: 'streamed reply text' });
      assert.match(d.text(), /Write a greeting/);
      assert.match(d.text(), /Thought for/);
      assert.equal(d.q('[data-testid="specialist-run-error"]'), null);
      const post = capturedHeaders.find((r) => r.url.endsWith('/api/specialists/cw1/runs') && r.method === 'POST');
      assert.equal(post.headers['x-csrf-token'], 'test-csrf-123');
    } finally {
      global.fetch = origFetch;
    }
  });
});

test('tool call + result, space_page_saved link, and unknown event type ignored', async () => {
  const w = makeWorld();
  const handler = (rel, method, body) => {
    if (rel === '/api/features') return { flags: { specialistRuns: true } };
    if (rel === '/api/specialists/cw1/runs' && method === 'POST') return json({ run: { id: 'run-2' } }, 201);
    if (rel === '/api/specialists/cw1/runs/run-2/events' && method === 'GET') {
      return sseResponse([
        frame('run-2:0', { type: 'RUN_STARTED', threadId: 'cw1', runId: 'run-2' }),
        frame('run-2:1', { type: 'STATE_SNAPSHOT', snapshot: { status: 'running' } }),
        frame('run-2:2', { type: 'TOOL_CALL_START', toolCallId: 'tc1', toolCallName: 'space_page_save' }),
        frame('run-2:3', { type: 'TOOL_CALL_ARGS', toolCallId: 'tc1', delta: '{"title":"Notes"}' }),
        frame('run-2:4', { type: 'TOOL_CALL_END', toolCallId: 'tc1' }),
        frame('run-2:5', { type: 'TOOL_CALL_RESULT', messageId: 'm1-result-0', toolCallId: 'tc1', content: 'Saved', role: 'tool' }),
        frame('run-2:6', { type: 'CUSTOM', name: 'noevia.space_page_saved', value: { pageId: 'pg9', spaceId: 'sp1', title: 'Meeting notes', link: '#/spaces/sp1/pg9' } }),
        frame('run-2:7', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'All saved.' }),
        frame('run-2:8', { type: 'RUN_FINISHED', threadId: 'cw1', runId: 'run-2' }),
      ]);
    }
    return w.handler(rel, method, body);
  };
  await withDom(server, { hash: '#/assistants/cw1', handler }, async (d) => {
    await mountAssistant(d);
    await sendMsg(d, 'Save a page');
    await d.waitFor(() => d.text().includes('All saved.'), { what: 'tool + saved page reply' });
    assert.match(d.text(), /space_page_save/);
    assert.match(d.text(), /Done/);
    const link = d.q('a[href="#/spaces/sp1/pg9"]');
    assert.ok(link, 'saved page link rendered');
    assert.match(link.textContent, /Meeting notes/);
  });
});

test('INTERRUPT approval_pending renders pending card without approve or decline buttons', async () => {
  const w = makeWorld();
  const handler = (rel, method, body) => {
    if (rel === '/api/features') return { flags: { specialistRuns: true } };
    if (rel === '/api/specialists/cw1/runs' && method === 'POST') return json({ run: { id: 'run-3' } }, 201);
    if (rel === '/api/specialists/cw1/runs/run-3/events' && method === 'GET') {
      return sseResponse([
        frame('run-3:0', { type: 'RUN_STARTED', threadId: 'cw1', runId: 'run-3' }),
        frame('run-3:1', { type: 'TOOL_CALL_START', toolCallId: 'tc2', toolCallName: 'space_page_save' }),
        frame('run-3:2', { type: 'TOOL_CALL_END', toolCallId: 'tc2' }),
        frame('run-3:3', { type: 'INTERRUPT', interruptId: 'int-1', toolCallId: 'tc2', toolCallName: 'space_page_save', reason: 'approval_pending' }),
        frame('run-3:4', { type: 'RUN_FINISHED', threadId: 'cw1', runId: 'run-3', result: { paused: { reason: 'approval_pending' } } }),
      ]);
    }
    return w.handler(rel, method, body);
  };
  await withDom(server, { hash: '#/assistants/cw1', handler }, async (d) => {
    await mountAssistant(d);
    await sendMsg(d, 'Save something');
    const card = await d.waitFor(() => d.q('[data-testid="specialist-run-interrupt"]'), { what: 'interrupt pending card' });
    assert.match(card.textContent, /Waiting for approval/);
    assert.equal(d.qa('button').filter((b) => /Approve|Deny|Decline/i.test(b.textContent)).length, 0);
  });
});

test('Cancel posts /cancel and RUN_ERROR cancelled shows normal stop, not error styling', async () => {
  const w = makeWorld();
  let pushCancelled;
  const handler = (rel, method, body) => {
    if (rel === '/api/features') return { flags: { specialistRuns: true } };
    if (rel === '/api/specialists/cw1/runs' && method === 'POST') return json({ run: { id: 'run-4' } }, 201);
    if (rel === '/api/specialists/cw1/runs/run-4/cancel' && method === 'POST') {
      pushCancelled?.();
      return { ok: true, runId: 'run-4', status: 'cancelled' };
    }
    if (rel === '/api/specialists/cw1/runs/run-4/events' && method === 'GET') {
      const enc = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(enc.encode(frame('run-4:0', { type: 'RUN_STARTED', threadId: 'cw1', runId: 'run-4' })));
          controller.enqueue(enc.encode(frame('run-4:1', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Partial ' })));
          pushCancelled = () => {
            controller.enqueue(enc.encode(frame('run-4:2', { type: 'RUN_ERROR', message: 'Cancelled', code: 'cancelled' })));
            controller.close();
          };
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    return w.handler(rel, method, body);
  };
  await withDom(server, { hash: '#/assistants/cw1', handler }, async (d) => {
    await mountAssistant(d);
    await sendMsg(d, 'Long task');
    await d.waitFor(() => d.text().includes('Partial '), { what: 'partial streamed text' });
    const stopBtn = await d.waitFor(() => d.q('button[aria-label="Stop generating"]'), { what: 'Stop button' });
    await d.click(stopBtn);
    const stopped = await d.waitFor(() => d.q('[data-testid="specialist-run-stopped"]'), { what: 'stopped notice' });
    assert.match(stopped.textContent, /You stopped this reply/);
    assert.equal(d.q('[data-testid="specialist-run-error"]'), null);
    assert.equal(d.requests.filter((r) => r.url === '/api/specialists/cw1/runs/run-4/cancel' && r.method === 'POST').length, 1);
  });
});

test('drop mid-stream reconnects with Last-Event-ID and does not duplicate rendered text', async () => {
  const w = makeWorld();
  const eventRequests = [];
  let attempt = 0;
  const handler = (rel, method, body) => {
    if (rel === '/api/features') return { flags: { specialistRuns: true } };
    if (rel === '/api/specialists/cw1/runs' && method === 'POST') return json({ run: { id: 'run-5' } }, 201);
    if (rel === '/api/specialists/cw1/runs/run-5/events' && method === 'GET') {
      attempt += 1;
      if (attempt === 1) {
        return sseResponse([
          frame('run-5:0', { type: 'RUN_STARTED', threadId: 'cw1', runId: 'run-5' }),
          frame('run-5:1', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'First part. ' }),
        ]);
      }
      // Server replays run-5:1 as well as run-5:2; client must deduplicate run-5:1
      return sseResponse([
        frame('run-5:1', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'First part. ' }),
        frame('run-5:2', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Second part.' }),
        frame('run-5:3', { type: 'RUN_FINISHED', threadId: 'cw1', runId: 'run-5' }),
      ]);
    }
    return w.handler(rel, method, body);
  };
  await withDom(server, { hash: '#/assistants/cw1', handler }, async (d) => {
    const origFetch = global.fetch;
    global.fetch = (input, init = {}) => {
      if (String(input).includes('/events')) {
        eventRequests.push(Object.fromEntries(new Headers(init.headers).entries()));
      }
      return origFetch(input, init);
    };
    try {
      await mountAssistant(d);
      await sendMsg(d, 'Reconnect test');
      await d.waitFor(() => d.text().includes('Second part.'), { what: 'reconnected text' });
      assert.equal(eventRequests.length, 2);
      assert.equal(eventRequests[0]['last-event-id'], undefined);
      assert.equal(eventRequests[1]['last-event-id'], 'run-5:1');
      const runText = d.q('[data-testid="specialist-run"]').textContent;
      assert.equal(runText.split('First part.').length - 1, 1, 'First part rendered once');
    } finally {
      global.fetch = origFetch;
    }
  });
});
