#!/usr/bin/env node
// Playwright verification + screenshots for the "Who answers what" slot editor (PR3, plan 2026-12-03-9slot-autorouter) at 1280x800 and 390x844 (touch):
// edit, save, conflict (an edit "elsewhere" via POST /api/qa-slots-bump), reset, and the member's read-only list. Runs the stub with QA_SLOTS=1.
//   npm run build && QA_SHOTS=<dir> node qa/v2-ai-slots.cjs
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.resolve(process.env.QA_DIST || path.join(ROOT, 'dist'));
const PORT = Number(process.env.QA_PORT || 31797);
const SHOTS = process.env.QA_SHOTS || process.env.QA_SCREENSHOTS || '';
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const BASE = `http://127.0.0.1:${PORT}`;

let failed = 0;
const pass = (m) => console.log(`PASS: ${m}`);
const fail = (m) => { failed++; console.log(`FAIL: ${m}`); };
const check = (ok, m) => (ok ? pass(m) : fail(m));
const shot = async (p, name, fullPage = false) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });
  console.log(`SHOT: ${name}.png`);
};
const api = (p, method = 'POST') => fetch(`${BASE}${p}`, { method, headers: { 'content-type': 'application/json' }, body: '{}' });

async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/ready`)).status < 500) return; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('stub server did not start');
}

async function signIn(p, username) {
  await p.locator('button:has-text("Use a password instead"), input[autocomplete^="username"], textarea[aria-label="Message"]').first().waitFor({ state: 'visible', timeout: 10000 });
  if (await p.locator('textarea[aria-label="Message"]').count()) return;
  const use = p.getByRole('button', { name: 'Use a password instead' });
  if (await use.count()) await use.click();
  await p.locator('input[autocomplete^="username"]').fill(username);
  await p.locator('input[autocomplete="current-password"]').fill('qa-v2-password');
  await p.locator('button[type=submit]').click();
  await p.waitForTimeout(1500);
  const later = p.getByRole('button', { name: 'Set up later' });
  if (await later.count()) { await later.click(); await p.waitForTimeout(1000); }
}

async function newPage(browser, opts, username) {
  await api('/api/auth/logout');
  const ctx = await browser.newContext(opts);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => fail(`page error: ${e.message}`));
  await p.goto(`${BASE}/ui-v2.html`);
  await signIn(p, username);
  return { ctx, p };
}

async function runViewport(browser, opts) {
  const tag = String(opts.viewport.width);
  const touch = !!opts.hasTouch;
  const tap = (loc) => (touch ? loc.tap() : loc.click());

  // ── Administrator: edit, save, conflict, reset ──
  {
    const { ctx, p } = await newPage(browser, opts, 'qa-v2');
    await p.goto(`${BASE}/ui-v2.html#/ai/who`);
    await p.locator('[data-slot-row]').nth(8).waitFor({ state: 'attached', timeout: 15000 });
    check(await p.locator('[data-slot-row]').count() === 9, `${tag}: nine slot rows`);
    check(await p.locator('[data-slots-not-routing]').isVisible(), `${tag}: "Not used for chat yet" banner`);
    await p.locator('[data-slot-row="code_rag"] [data-slot-placement]').waitFor({ timeout: 15000 });
    check((await p.locator('[data-slot-row="code_rag"] [data-slot-placement]').textContent()) === 'GPU0 · PCIe 5 x8', `${tag}: placement badge is the server's text`);
    check(await p.locator('[data-slot-row="sota_local"] [data-slot-problem="device_unavailable"]').isVisible(), `${tag}: problem shown in plain words`);
    await shot(p, `who-${tag}`);
    await shot(p, `who-full-${tag}`, true);

    // Edit + Advanced.
    await p.locator('[data-slot-model="code_rag"]').selectOption('model-b');
    check(await p.locator('[data-slot-save="code_rag"]').isVisible(), `${tag}: Save appears after an edit`);
    await tap(p.locator('[data-slot-row="creative"] [data-slot-advanced] summary'));
    await p.locator('[data-slot-row="creative"] [data-slot-ttl]').waitFor({ state: 'visible' });
    await p.locator('[data-slot-row="creative"]').scrollIntoViewIfNeeded();
    await shot(p, `advanced-${tag}`);
    await p.locator('[data-slot-row="code_rag"]').scrollIntoViewIfNeeded();
    await shot(p, `edit-${tag}`);

    // Save.
    await tap(p.locator('[data-slot-save="code_rag"]'));
    await p.locator('[data-slot-save="code_rag"]').waitFor({ state: 'detached', timeout: 10000 });
    check(await p.locator('[data-slot-row="code_rag"] [data-slot-reset]').isVisible(), `${tag}: saved slot shows Reset`);
    await shot(p, `saved-${tag}`);

    // Conflict: someone else saves first; this page's save is refused and never re-sent.
    await p.locator('[data-slot-model="code_rag"]').selectOption('model-a');
    await api('/api/qa-slots-bump');
    await tap(p.locator('[data-slot-save="code_rag"]'));
    await p.locator('[data-slots-stale]').waitFor({ state: 'visible', timeout: 10000 });
    check((await p.locator('[data-slot-model="code_rag"]').inputValue()) === 'model-a', `${tag}: the edit stays on screen after the 409`);
    check(await p.locator('[data-slot-save="code_rag"]').isDisabled(), `${tag}: Save locked until reload`);
    await p.locator('[data-slots-stale]').scrollIntoViewIfNeeded();
    await shot(p, `conflict-${tag}`);
    await tap(p.locator('[data-slots-reload]'));
    await p.locator('[data-slots-stale]').waitFor({ state: 'detached', timeout: 10000 });
    check((await p.locator('[data-slot-model="code_rag"]').inputValue()) === 'model-b', `${tag}: reload shows the saved value`);

    // Reset.
    await tap(p.locator('[data-slot-reset="code_rag"]'));
    await p.locator('[data-slot-reset="code_rag"]').waitFor({ state: 'detached', timeout: 10000 });
    check((await p.locator('[data-slot-model="code_rag"]').inputValue()) === 'model-c', `${tag}: reset returns to the seed`);
    await p.locator('[data-slot-row="code_rag"]').scrollIntoViewIfNeeded();
    await shot(p, `reset-${tag}`);

    // Touch targets on the phone: every control in the editor is at least 44 px tall. Switches keep their 24 px track and grow the hit area
    // with phone:tap (::after), which the box does not show, so they are left out here (pinned by tests/client/v2-touch-targets-230.test.cjs).
    if (touch) {
      const small = await p.locator('[data-slots-editor] button:not([role="switch"]):visible, [data-slots-editor] select:visible, [data-slots-editor] summary:visible').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 80)));
      check(small.length === 0, `${tag}: controls are 44 px tall on the phone (${small.join(' | ')})`);
    }
    await ctx.close();
  }

  // ── Member: read-only list on Engine > Connections ──
  {
    const { ctx, p } = await newPage(browser, opts, 'qa-member');
    await p.goto(`${BASE}/ui-v2.html#/engine/connections`);
    await p.locator('[data-slot-member-row]').nth(8).waitFor({ state: 'attached', timeout: 15000 });
    check(await p.locator('[data-slot-member-row]').count() === 9, `${tag}: member sees nine rows`);
    check(await p.locator('[data-slots-member] select, [data-slots-member] input, [data-slots-member] button').count() === 0, `${tag}: member list is read only`);
    await p.locator('[data-slots-member]').scrollIntoViewIfNeeded();
    await shot(p, `member-${tag}`);
    await ctx.close();
  }
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'ui-v2.html'))) {
    console.error(`no build at ${DIST}: run npm run build first`);
    process.exit(1);
  }
  const server = spawn(process.execPath, [path.join(__dirname, 'v2-stub-server.cjs'), String(PORT)], {
    env: { ...process.env, QA_DIST: DIST, QA_SLOTS: '1' },
    stdio: 'ignore',
  });
  let browser;
  try {
    await waitUp();
    browser = await chromium.launch();
    await runViewport(browser, { viewport: { width: 1280, height: 800 } });
    await runViewport(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  } catch (e) {
    fail(`run: ${e.stack || e.message}`);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `RESULT: FAIL (${failed})` : 'RESULT: PASS');
  process.exit(failed ? 1 : 0);
})();
