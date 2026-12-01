'use strict';
// #158: a tab left open over a release asks for a screen chunk that no longer exists; it reloads once instead of crashing.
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

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('a failed chunk load reloads once, then lets the error through within the minute', async () => {
  const { reloadOnceForNewBuild } = await server.ssrLoadModule('/src/v2/shell/lazy.tsx');
  const store = memStore();
  let reloads = 0;
  const err = new TypeError('Failed to fetch dynamically imported module: /v2-assets/Coworkers-old.js');
  const first = reloadOnceForNewBuild(err, store, () => { reloads += 1; }, 1_000_000);
  assert.equal(reloads, 1, 'the first failure reloads the page');
  const settled = await Promise.race([first.then(() => 'resolved', () => 'rejected'), new Promise((r) => setTimeout(() => r('pending'), 20))]);
  assert.equal(settled, 'pending', 'the screen waits for the reload instead of showing the error');
  await assert.rejects(reloadOnceForNewBuild(err, store, () => { reloads += 1; }, 1_030_000), /dynamically imported/);
  assert.equal(reloads, 1, 'a second failure within a minute does not loop');
  const later = reloadOnceForNewBuild(err, store, () => { reloads += 1; }, 1_100_000);
  assert.equal(reloads, 2, 'after a minute a new release can reload again');
  void later;
});

test('without storage the error shows (no reload loop possible)', async () => {
  const { reloadOnceForNewBuild } = await server.ssrLoadModule('/src/v2/shell/lazy.tsx');
  let reloads = 0;
  await assert.rejects(reloadOnceForNewBuild(new Error('x'), null, () => { reloads += 1; }), /x/);
  assert.equal(reloads, 0);
});
