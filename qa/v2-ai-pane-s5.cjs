#!/usr/bin/env node
// Playwright verification + screenshots for the S5 AI pane "Get a model with fit" (plan 2026-12-02-single-pane-models-providers §2.3, §5 S5, A1, A3, A4, A5, A7):
// the Models tab inside #/ai, a hub search through the server, a repository's quants with size, what is left and a Fits / Tight / Too big / unknown badge with
// the reason for MS02, the approve dialog, the global downloads tray (real bytes, Cancel, kept across a reload, an indeterminate bar for an unknown size), the
// auto-tune a finished download queues (the model card's values and a Start button; it does not start by itself), and the member's read-only view, in light and
// dark at 1280, 768 and 390 px. Runs against the stub with QA_AI_PANE=1 QA_ENGINE_VIEW=1 QA_CATALOG=1. Every wait targets an element that only appears after
// the state change it checks; a wait whose absence is the failure is caught and checked.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.resolve(process.env.QA_DIST || path.join(ROOT, 'dist'));
const PORT = Number(process.env.QA_PORT || 31805);
const SHOTS = process.env.QA_SHOTS || process.env.QA_SCREENSHOTS || '';
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

let failed = 0;
const pass = (m) => console.log(`PASS: ${m}`);
const fail = (m) => { failed++; console.log(`FAIL: ${m}`); };
const check = (ok, m) => (ok ? pass(m) : fail(m));
const shot = async (p, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
};
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
const came = (pr) => pr.then(() => true, () => false);

function startStub(port) {
  return spawn(process.execPath, [path.join(__dirname, 'v2-stub-server.cjs'), String(port)], {
    env: { ...process.env, QA_DIST: DIST, QA_AI_PANE: '1', QA_ENGINE_VIEW: '1', QA_CATALOG: '1', QA_CATALOG_DL_MS: '40000' }, stdio: 'ignore' });
}
async function waitUp(base) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/ready`)).status < 500) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('stub server did not start');
}
async function signIn(p, base, user) {
  await p.goto(`${base}/ui-v2.html#/chat`);
  const form = p.locator('input[autocomplete^="username"], button:has-text("Use a password instead")');
  try { await form.first().waitFor({ timeout: 4000 }); } catch { return; }
  const use = p.getByRole('button', { name: 'Use a password instead' });
  if (await use.count()) await use.click();
  await p.locator('input[autocomplete^="username"]').fill(user);
  await p.locator('input[autocomplete="current-password"]').fill('qa-v2-password');
  await p.locator('button[type=submit]').click();
  await p.waitForSelector('[data-rail], nav, main', { timeout: 15000 });
  const later = p.getByRole('button', { name: 'Set up later' });
  if (await later.count()) await later.click();
}
/** Opens #/ai and the Models tab by its button. On main the button leaves for #/engine, so the tab never shows: returns whether it came. */
async function openModels(p, base) {
  await p.goto(`${base}/ui-v2.html#/ai`);
  await p.waitForSelector('[data-ai-tab="models"]', { timeout: 15000 });
  await p.click('[data-ai-tab="models"]');
  return came(p.waitForSelector('[data-ai-models]', { timeout: 8000 }));
}
async function search(p) {
  await p.click('[data-models-view="available"]');
  await p.fill('[data-hub-search]', 'synthetic');
  await p.getByRole('button', { name: 'Search', exact: true }).click();
  return came(p.waitForSelector('[data-hub-result="synthetic/Big-GGUF"]', { timeout: 10000 }));
}
const row = (p, repo, quant) => p.locator(`[data-hub-result="${repo}"] [data-quant-row="${quant}"]`);
async function expand(p, repo, quant) {
  await p.click(`[data-hub-result="${repo}"] button[aria-expanded]`);
  return came(p.waitForSelector(`[data-hub-result="${repo}"] [data-quant-row="${quant}"] [data-fit]`, { timeout: 10000 }));
}
const fitOf = async (p, repo, quant) => [await row(p, repo, quant).locator('[data-fit]').getAttribute('data-fit').catch(() => null), norm(await row(p, repo, quant).locator('[data-fit-why]').innerText().catch(() => ''))];
const tuneStarts = (p) => p.evaluate(() => fetch('/api/qa-catalog').then((r) => r.json()).then((v) => v.tuneStarts));
async function approve(p, repo, quant) {
  await row(p, repo, quant).locator('[data-quant-download]').click();
  return came(p.waitForSelector('[data-approve-download] [data-approve-where]', { timeout: 8000 }));
}

async function adminFlow(browser, base) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'light' });
  const p = await ctx.newPage();
  await signIn(p, base, 'qa-v2');
  const tab = await openModels(p, base);
  check(tab, 'the Models tab opens inside the AI pane');
  if (!tab) { await shot(p, 's5-missing-models-tab'); await ctx.close(); return; }
  check(new URL(p.url()).hash === '#/ai/models', `the address stays in the AI pane (${new URL(p.url()).hash})`);
  check(/^On MS02 \(\d+\)$/.test(norm(await p.locator('[data-models-view="installed"]').innerText())), 'the installed view is named for MS02 with its count');

  // Search, then expand a quant.
  check(await search(p), 'the search finds repositories through the server');
  check(await p.locator('[data-hub-result="synthetic/Huge-GGUF"]').count() === 0, 'a repository too big for MS02 is hidden while "only fits" is on');
  check(await expand(p, 'synthetic/Big-GGUF', 'Q4_K_M'), 'a repository expands into its quants');
  const q4 = await fitOf(p, 'synthetic/Big-GGUF', 'Q4_K_M');
  check(q4[0] === 'fits' && q4[1] === 'Fits on 2 cards', `Q4_K_M fits on 2 cards (${q4})`);
  check(/^20\.0 GB · 20\.0 GB left to download$/.test(norm(await row(p, 'synthetic/Big-GGUF', 'Q4_K_M').locator('[data-quant-size]').innerText())), 'Q4_K_M shows its size and what is left');
  const q8 = await fitOf(p, 'synthetic/Big-GGUF', 'Q8_0');
  check(q8[0] === 'tight' && q8[1] === 'Needs RAM spill', `Q8_0 is tight with a RAM spill (${q8})`);
  check(await row(p, 'synthetic/Big-GGUF', 'F16').count() === 0, 'F16 is hidden by the fit switch');
  await p.click('[data-fit-only]');
  const f16Came = await came(p.waitForSelector('[data-hub-result="synthetic/Big-GGUF"] [data-quant-row="F16"] [data-fit="tooBig"]', { timeout: 5000 }));
  check(f16Came, 'with the switch off F16 shows as too big');
  if (f16Came) check(/^Needs 82\.5 GB; MS02 has /.test((await fitOf(p, 'synthetic/Big-GGUF', 'F16'))[1]), 'too big says what it needs and what MS02 has');
  check(await came(p.waitForSelector('[data-hub-result="synthetic/Huge-GGUF"]', { timeout: 5000 })), 'the too-big repository shows with the switch off');
  check(await expand(p, 'synthetic/Nosize-GGUF', 'Q4_K_M'), 'the repository without sizes expands');
  const ns = await fitOf(p, 'synthetic/Nosize-GGUF', 'Q4_K_M');
  check(ns[0] === 'unknown' && ns[1] === 'Fit unknown: the model card has no size', `an unknown fit says why (${ns})`);
  check(await row(p, 'synthetic/Nosize-GGUF', 'Q4_K_M').locator('[data-quant-download]').isDisabled(), 'no download without a size');
  await shot(p, 's5-available-1280-light');

  // Approve, then the tray shows progress, then a reload keeps it, then cancel.
  check(await approve(p, 'synthetic/Big-GGUF', 'Q4_K_M'), 'the approve dialog opens');
  const dlg = norm(await p.locator('[data-approve-download]').innerText());
  check(/Size: 20\.0 GB/.test(dlg) && /Fits on 2 cards/.test(dlg) && /Goes to \/models on MS02/.test(dlg), `the dialog names size, fit and where (${dlg})`);
  // Wait for the dialog's open animation to finish so the shot shows it fully drawn, not mid fade-in.
  await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 5000 }).catch(() => fail('the approve dialog finishes opening'));
  await shot(p, 's5-approve-1280-light');
  await p.click('[data-approve-confirm]');
  const job = await came(p.waitForSelector('[data-downloads-tray] [data-tray-job][data-job-status="downloading"]', { timeout: 8000 }));
  check(job, 'the tray shows the download');
  if (job) {
    const first = norm(await p.locator('[data-tray-job] [data-tray-bytes]').first().innerText());
    const moved = await came(p.waitForFunction((t) => { const e = document.querySelector('[data-tray-job] [data-tray-bytes]'); return e && e.textContent.trim() !== t; }, first, { timeout: 10000 }));
    const now = norm(await p.locator('[data-tray-job] [data-tray-bytes]').first().innerText());
    check(moved && /^\d+\.\d GB of 20\.0 GB$/.test(now), `the tray counts real bytes (${first} → ${now})`);
    check(!/%|min|sec/.test(norm(await p.locator('[data-downloads-tray]').innerText())), 'no percent and no time left in the tray');
    await shot(p, 's5-tray-1280-light');
    await p.reload();
    check(await came(p.waitForSelector('[data-downloads-tray] [data-tray-job][data-job-status="downloading"]', { timeout: 10000 })), 'a reload keeps the tray (read from the server)');
    await p.click('[data-downloads-tray] [data-tray-cancel]');
    check(await came(p.waitForSelector('[data-downloads-tray] [data-tray-job][data-job-status="canceled"]', { timeout: 8000 })), 'Cancel stops the download');
  }

  // A small download finishes: the card values and the queued auto-tune with a Start button that did not start by itself.
  await openModels(p, base);
  await search(p);
  await expand(p, 'synthetic/Tiny-GGUF', 'Q4_K_M');
  await approve(p, 'synthetic/Tiny-GGUF', 'Q4_K_M');
  await p.click('[data-approve-confirm]');
  const tune = await came(p.waitForSelector('[data-downloads-tray] [data-tray-tune][data-tune-state="waiting"] [data-tune-start]', { timeout: 20000 }));
  check(tune, 'a finished download queues its auto-tune with a Start button');
  if (tune) {
    const card = norm(await p.locator('[data-tray-tune] [data-tune-card]').first().innerText());
    check(/temperature 0\.7/.test(card) && /top_p 0\.95/.test(card) && /kind chat/.test(card), `the model card values show (${card})`);
    check(/Auto-tune queued: waiting for your OK/.test(norm(await p.locator('[data-tray-tune]').first().innerText())), 'the queue item says it waits for the OK');
    await p.waitForTimeout(2500);
    check(await tuneStarts(p) === 0, 'the auto-tune did not start on its own');
    await shot(p, 's5-tune-queued-1280-light');
    await p.click('[data-tray-tune] [data-tune-start]');
    check(await came(p.waitForSelector('[data-tray-tune][data-tune-state="running"]', { timeout: 8000 })), 'Start starts it');
    check(await tuneStarts(p) === 1, 'exactly one start, from the click');
  }

  // A download whose size is unknown: an indeterminate bar.
  await p.evaluate(() => fetch('/api/qa-catalog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unknownJob: true }) }));
  await p.reload();
  check(await came(p.waitForSelector('[data-downloads-tray] [data-indeterminate]', { timeout: 10000 })), 'an unknown size gets an indeterminate bar');
  check(/so far, size unknown/.test(norm(await p.locator('[data-downloads-tray]').innerText())), 'and says the size is unknown');
  await ctx.close();
}

async function looks(browser, base) {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: scheme });
    const p = await ctx.newPage();
    await signIn(p, base, 'qa-v2');
    if (!(await openModels(p, base)) || !(await search(p)) || !(await expand(p, 'synthetic/Big-GGUF', 'Q4_K_M'))) { fail(`${scheme}: models tab for screenshots`); await ctx.close(); continue; }
    for (const [w, h] of [[1280, 860], [768, 1000], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      await p.waitForSelector('[data-quant-row="Q4_K_M"] [data-fit]');
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(overflow <= 0, `${scheme} ${w}: no horizontal page scroll (${overflow})`);
      const tray = await p.locator('[data-downloads-tray]').boundingBox();
      check(!!tray && tray.x >= 0 && tray.x + tray.width <= w, `${scheme} ${w}: the tray stays on screen (${tray && Math.round(tray.x)}+${tray && Math.round(tray.width)})`);
      await p.locator('[data-quant-row="Q4_K_M"]').scrollIntoViewIfNeeded();
      await shot(p, `s5-models-${w}-${scheme}`);
    }
    // On a phone the tray starts folded, so it does not cover the page; its header unfolds it.
    await p.reload();
    const folded = await came(p.waitForSelector('[data-downloads-tray] [data-tray-toggle][aria-expanded="false"]', { timeout: 10000 }));
    check(folded, `${scheme} 390: the tray starts folded on a phone`);
    await shot(p, `s5-tray-folded-390-${scheme}`);
    if (folded) {
      await p.click('[data-tray-toggle]');
      check(await came(p.waitForSelector('[data-downloads-tray] [data-tray-job]', { timeout: 5000 })), `${scheme} 390: the header unfolds it`);
      await shot(p, `s5-tray-open-390-${scheme}`);
    }
    await ctx.close();
  }
}

async function memberRun(browser, base) {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: scheme });
    const p = await ctx.newPage();
    const asked = [];
    p.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await signIn(p, base, 'qa-member');
    const tab = await openModels(p, base);
    check(tab, `${scheme}: member: the Models tab opens inside the AI pane`);
    if (tab) {
      check(await came(p.waitForSelector('[data-ai-models] [data-models-view="installed"]', { timeout: 5000 })), `${scheme}: member: the installed view shows`);
      check(await p.locator('[data-models-view="available"], [data-hub-search]').count() === 0, `${scheme}: member: no Available tab and no search`);
      check(/Only an administrator can get new models\./.test(await p.locator('[data-ai-models]').innerText()), `${scheme}: member: says why`);
      check(await p.locator('[data-downloads-tray]').count() === 0, `${scheme}: member: no downloads tray`);
      check(!asked.some((u) => u.startsWith('/api/model-manager/') || u.startsWith('/api/models/autotune/queue')), `${scheme}: member asks the model service nothing`);
    }
    await shot(p, `s5-member-1280-${scheme}`);
    await p.setViewportSize({ width: 390, height: 844 });
    await shot(p, `s5-member-390-${scheme}`);
    await ctx.close();
  }
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { fail(`${DIST} has no index.html: run npm run build first`); process.exit(1); }
  const stubs = [];
  let browser;
  try {
    browser = await chromium.launch(process.env.QA_CHROME_PATH ? { executablePath: process.env.QA_CHROME_PATH } : { channel: 'chrome' });
    // A fresh stub per account: the stub keeps one signed-in user, its downloads and its queue.
    for (const [port, run] of [[PORT, async (b, base) => { await adminFlow(b, base); await looks(b, base); }], [PORT + 1, memberRun]]) {
      const base = `http://127.0.0.1:${port}`;
      stubs.push(startStub(port));
      await waitUp(base);
      await run(browser, base);
    }
  } catch (e) {
    fail(`run threw: ${e && e.stack ? e.stack : e}`);
  } finally {
    if (browser) await browser.close();
    for (const s of stubs) s.kill();
  }
  console.log(failed ? `FAILED ${failed}` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
})();
