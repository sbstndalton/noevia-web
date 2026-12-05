'use strict';
// Generative UI in chat, W4 client (plan agents/plans/2026-12-01-web-generative-ui-in-chat.md §5, §10 "Answer path"): an answer is the next
// user turn, sent through streamChat with `uiAnswer` beside a readable line; the card shows "Sending…", then "Answered: …" with focus on that
// line; a card that is no longer the last turn is locked; the server's 409 and 403 lock it as "Not answered"; a 400 unlocks it with an error.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, withDom } = require('./v2-dom-harness.cjs');
const h = require('./v2-genui-helpers.cjs');

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

const cardReply = (kind) => h.sse({ type: 'meta', model: 'm' }, { type: 'delta', text: 'Pick one.' }, h.uiEvent(kind), { type: 'done', model: 'm' });
const thanks = () => h.sse({ type: 'meta', model: 'm' }, { type: 'delta', text: 'Thanks for the answer.' }, { type: 'done', model: 'm' });
const answerPosts = (d) => h.chatPosts(d).filter((r) => r.body && r.body.uiAnswer);
async function open(d, kind) {
  await h.mountChat(d);
  await h.sendText(d, `show ${kind}`);
  await h.until(d, () => h.card(d, kind), `the ${kind} card`);
}

test('choices: the answer is the next user turn: streamChat carries uiAnswer and the line "Picked: …"; the card shows "Answered: …" and focus moves to it', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('choices') : thanks()) }) }, async (d) => {
    await open(d, 'choices');
    await d.click(h.buttonText(d, 'choices', 'Spill to RAM'));
    await h.until(d, () => answerPosts(d).length === 1, 'the answer request');
    const body = answerPosts(d)[0].body;
    assert.deepEqual(body.uiAnswer, { uiId: 'ui_choices', nodeId: 'pick', event: 'choice', value: { selected: ['b'] } });
    assert.equal(body.message, 'Picked: Spill to RAM');
    assert.equal(body.chatId, 'c1');
    assert.ok(body.history.some((e) => e.role === 'tool' && e.name === 'render_ui' && e.content === h.FALLBACK.choices), 'the model reads the card back as its fallback text');
    assert.equal(body.history.some((e) => JSON.stringify(e).includes('"nodes"')), false, 'never the spec');
    await h.until(d, () => h.statusOf(d, 'choices') === 'Answered: Spill to RAM', 'the answered line');
    assert.equal(d.w.document.activeElement, d.qa('[data-genui="ui_choices"] [data-genui-status]')[0], 'focus on the locked status line');
    assert.equal(d.qa('[data-genui="ui_choices"] [data-genui-status]')[0].getAttribute('role'), 'status');
    assert.equal(h.buttonsOf(d, 'choices').every((b) => b.disabled), true, 'locked');
    assert.equal(h.buttonText(d, 'choices', 'Spill to RAM').getAttribute('aria-pressed'), 'true');
    const users = d.qa('[data-role="user"]').map((u) => u.textContent);
    assert.ok(users.some((u) => u.includes('Picked: Spill to RAM')), 'the user bubble shows the readable line');
    await h.until(d, () => d.text().includes('Thanks for the answer.'), 'the reply to the answer');
    assert.equal(h.approvalPosts(d).length, 0, 'an answer never touches tool approvals');
  });
});

test('form and confirm: the readable lines are "Label: value" lines and "Answered: yes"; the values go in uiAnswer', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('form') : thanks()) }) }, async (d) => {
    await open(d, 'form');
    const c = h.card(d, 'form');
    await d.setValue(c.querySelector('input[type="text"]'), 'Night run');
    const sel = c.querySelector('select');
    await d.act(async () => { sel.value = 'f'; sel.dispatchEvent(new d.w.Event('change', { bubbles: true })); });
    await d.click(c.querySelector('input[type="checkbox"]'));
    await d.click(h.buttonText(d, 'form', 'Start run'));
    await h.until(d, () => answerPosts(d).length === 1, 'the form answer');
    const body = answerPosts(d)[0].body;
    assert.deepEqual(body.uiAnswer, { uiId: 'ui_form', nodeId: 'cfg', event: 'submit', value: { name: 'Night run', model: 'f', kv: true } });
    assert.equal(body.message, 'Run name: Night run\nModel: Synthetic-Flash\nKeep KV in f16: Yes');
    await h.until(d, () => h.statusOf(d, 'form').startsWith('Answered: '), 'the answered form');
    assert.equal(c.querySelectorAll('input:not([disabled]), select:not([disabled]), textarea:not([disabled])').length, 0, 'every field locked');
  });
  await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('confirm') : thanks()) }) }, async (d) => {
    await open(d, 'confirm');
    await d.click(h.buttonText(d, 'confirm', 'Go ahead'));
    await h.until(d, () => answerPosts(d).length === 1, 'the confirm answer');
    assert.equal(answerPosts(d)[0].body.message, 'Answered: yes');
    assert.deepEqual(answerPosts(d)[0].body.uiAnswer, { uiId: 'ui_confirm', nodeId: 'ask', event: 'yes', value: {} });
    await h.until(d, () => h.statusOf(d, 'confirm') === 'Answered: Go ahead', 'the answered question');
    assert.equal(h.approvalPosts(d).length, 0);
  });
});

test('multi choices: ticks, then the submit button sends every pick once', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('multi') : thanks()) }) }, async (d) => {
    await open(d, 'multi');
    const boxes = h.card(d, 'multi').querySelectorAll('input[type="checkbox"]');
    await d.click(boxes[0]); await d.click(boxes[2]);
    await d.click(h.buttonText(d, 'multi', 'Run these'));
    await h.until(d, () => answerPosts(d).length === 1, 'the answer');
    assert.deepEqual(answerPosts(d)[0].body.uiAnswer.value, { selected: ['speed', 'acc'] });
    assert.equal(answerPosts(d)[0].body.message, 'Picked: Speed, Accuracy');
  });
});

test('expiry: once another message follows, the card reads "Not answered" and sends nothing', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('choices') : thanks()) }) }, async (d) => {
    await open(d, 'choices');
    await h.sendText(d, 'never mind, something else');
    await h.until(d, () => h.statusOf(d, 'choices') === 'Not answered', 'the stale card');
    assert.equal(h.buttonsOf(d, 'choices').every((b) => b.disabled), true);
    assert.equal(answerPosts(d).length, 0);
  });
});

for (const [code, status] of [['uiAnswerUsed', 409], ['uiAnswerStale', 409], ['uiAnswerForbidden', 403]]) {
  test(`a ${status} ${code} locks the card as "Not answered" and leaves no user turn`, async () => {
    await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('choices') : h.json({ error: 'refused', code }, status)) }) }, async (d) => {
      await open(d, 'choices');
      await d.click(h.buttonText(d, 'choices', 'Compaction'));
      await h.until(d, () => h.statusOf(d, 'choices') === 'Not answered', 'the closed card');
      assert.equal(h.buttonsOf(d, 'choices').every((b) => b.disabled), true, 'locked');
      assert.equal(d.w.document.activeElement, d.qa('[data-genui="ui_choices"] [data-genui-status]')[0], 'focus on the status line');
      assert.equal(h.errorOf(d, 'choices'), '');
      assert.equal(d.qa('[data-role="user"]').length, 1, 'the refused answer is not in the chat');
      assert.equal(JSON.stringify(h.lastSave(d)).includes('uiAnswer'), false, 'and was never saved');
    });
  });
}

test('a 400 uiAnswerInvalid unlocks the card with an error; a later try goes through', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('choices') : n === 2 ? h.json({ error: 'no', code: 'uiAnswerInvalid' }, 400) : thanks()) }) }, async (d) => {
    await open(d, 'choices');
    await d.click(h.buttonText(d, 'choices', 'Compaction'));
    await h.until(d, () => h.errorOf(d, 'choices'), 'the error');
    assert.equal(h.errorOf(d, 'choices'), 'The assistant could not accept that answer. Check it and try again.');
    assert.equal(h.statusOf(d, 'choices'), '');
    assert.equal(h.buttonsOf(d, 'choices').filter((b) => b.disabled).length, 0, 'unlocked');
    await d.click(h.buttonText(d, 'choices', 'f16 on card 2'));
    await h.until(d, () => h.statusOf(d, 'choices') === 'Answered: f16 on card 2', 'the second answer');
    assert.equal(answerPosts(d).length, 2);
  });
});

test('the answer turn is saved with uiAnswer once the server took it, and the card with its spec (switch on)', async () => {
  await withDom(server, { hash: '#/chat/c1', handler: h.world({ chat: (b, n) => (n === 1 ? cardReply('choices') : thanks()) }) }, async (d) => {
    await open(d, 'choices');
    await d.click(h.buttonText(d, 'choices', 'Spill to RAM'));
    await h.until(d, () => d.text().includes('Thanks for the answer.'), 'the reply');
    await d.settle(200);
    const saved = h.lastSave(d);
    const card = saved.find((e) => e.role === 'assistant' && e.ui);
    assert.ok(card, 'the reply with its card is saved');
    assert.deepEqual(card.ui, h.savedUi('choices'));
    const ans = saved.find((e) => e.role === 'user' && e.uiAnswer);
    assert.ok(ans, 'the answer turn is saved');
    assert.equal(ans.content, 'Picked: Spill to RAM');
    assert.deepEqual(ans.uiAnswer, { uiId: 'ui_choices', nodeId: 'pick', event: 'choice', value: { selected: ['b'] } });
    assert.equal(JSON.stringify(saved).includes('uiAnswerPending'), false, 'session fields are never saved');
  });
});
