'use strict';
// The v2 QA stub answers what Engine > Live reads when QA_ENGINE_VIEW=1: the switch on, a varying reply speed, one model the server flags as the system model, a
// look-alike that is not flagged, and the service assignments. Synthetic data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const get = (port, p, cookie) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: p, headers: cookie ? { cookie } : {} }, (res) => {
    let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d, headers: res.headers }));
  }).on('error', reject);
});
const post = (port, p, obj) => new Promise((resolve, reject) => {
  const data = JSON.stringify(obj);
  const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
    let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d, headers: res.headers }));
  });
  r.on('error', reject); r.end(data);
});

test('stub with QA_ENGINE_VIEW=1 serves the Live section its data', async (t) => {
  process.env.QA_ENGINE_VIEW = '1';
  const port = 31900 + Math.floor(Math.random() * 90);
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-stub-dist-'));
  const realCreate = http.createServer;
  let server;
  http.createServer = (...a) => { server = realCreate.apply(http, a); return server; };
  const savedArgv = process.argv[2];
  process.argv[2] = String(port);
  process.env.QA_DIST = dist;
  const log = console.log; console.log = () => {};
  try { require('../../qa/v2-stub-server.cjs'); } finally { http.createServer = realCreate; console.log = log; process.argv[2] = savedArgv; }
  t.after(() => { server.close(); server.closeAllConnections?.(); fs.rmSync(dist, { recursive: true, force: true }); delete process.env.QA_ENGINE_VIEW; });
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  const login = await post(port, '/api/auth/login/password', { username: 'qa-v2', password: 'qa-v2-password' });
  const cookie = (login.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

  assert.equal(JSON.parse((await get(port, '/api/features', cookie)).body).flags.engineView, true);
  const stats = JSON.parse((await get(port, '/api/stats', cookie)).body);
  assert.equal(stats.up, true);
  assert.equal(typeof stats.tokensPerSecond, 'number');
  const models = JSON.parse((await get(port, '/api/models/installed', cookie)).body);
  assert.deepEqual(models.filter((m) => m.system === true).map((m) => m.name), ['Synthetic-Router'], 'one model carries the server system flag');
  const lookalike = models.find((m) => m.name === 'Synthetic-System-One-Lookalike');
  assert.ok(lookalike && lookalike.loaded && lookalike.system === undefined, 'the look-alike is loaded and has no flag');
  const assignments = JSON.parse((await get(port, '/api/models/assignments', cookie)).body);
  assert.equal(assignments.services.find((s) => s.id === 'decision').model, 'Synthetic-Router');
  const machines = JSON.parse((await get(port, '/api/models/machines?health=1', cookie)).body);
  assert.ok(machines.machines.length >= 2 && machines.health.machines.local === 'up');
});
