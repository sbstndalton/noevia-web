// The v2 QA stub (QA_SLOTS=1) answers /api/providers/slots in the §1 contract shape (plan 2026-12-03-9slot-autorouter), so the Playwright walk
// (qa/v2-ai-slots.cjs) drives the same CAS, reset and member redaction the real routes will.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const call = (port, method, p, obj, cookie) => new Promise((resolve, reject) => {
  const data = obj === undefined ? '' : JSON.stringify(obj);
  const headers = { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(cookie ? { cookie } : {}) };
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (res) => {
    let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d ? JSON.parse(d) : null, headers: res.headers }));
  });
  r.on('error', reject); r.end(data);
});

test('stub serves the slots routes: nine rows, CAS 409, single-slot PUT and DELETE, status with device labels, member redaction', async (t) => {
  const port = 31600 + Math.floor(Math.random() * 300);
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-stub-dist-'));
  const realCreate = http.createServer;
  let server;
  http.createServer = (...a) => { server = realCreate.apply(http, a); return server; };
  const savedArgv = process.argv[2];
  process.argv[2] = String(port);
  process.env.QA_DIST = dist;
  process.env.QA_SLOTS = '1';
  const log = console.log; console.log = () => {};
  try { require('../../qa/v2-stub-server.cjs'); } finally { http.createServer = realCreate; console.log = log; process.argv[2] = savedArgv; }
  t.after(() => { server.close(); server.closeAllConnections?.(); fs.rmSync(dist, { recursive: true, force: true }); });
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));

  const login = async (username) => {
    const r = await call(port, 'POST', '/api/auth/login/password', { username, password: 'qa-v2-password' });
    return (r.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
  };
  const admin = await login('qa-v2');

  const features = await call(port, 'GET', '/api/features', undefined, admin);
  assert.equal(features.body.flags.aiProviders, true);
  assert.equal(features.body.flags.aiSlots, false);

  const first = await call(port, 'GET', '/api/providers/slots', undefined, admin);
  assert.equal(first.status, 200);
  assert.equal(first.body.routingActive, false);
  assert.deepEqual(first.body.slots.map((s) => s.slot), ['system_one', 'retrieval', 'fast_worker', 'code_rag', 'creative', 'sota_local', 'image_gen', 'design_3d', 'cloud_frontier']);
  assert.deepEqual(first.body.slots.find((s) => s.slot === 'sota_local').problems, ['device_unavailable']);
  const gen = first.body.generation;

  assert.equal((await call(port, 'PUT', '/api/providers/slots/code_rag', { modelId: 'model-b' }, admin)).body.code, 'generation_required');
  const saved = await call(port, 'PUT', '/api/providers/slots/code_rag', { generation: gen, modelId: 'model-b' }, admin);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.generation, gen + 1);
  const row = saved.body.slots.find((s) => s.slot === 'code_rag');
  assert.equal(row.source, 'stored');
  assert.equal(row.modelId, 'model-b');

  const stale = await call(port, 'PUT', '/api/providers/slots/code_rag', { generation: gen, modelId: 'model-a' }, admin);
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, { error: 'slots changed', code: 'stale_generation', generation: gen + 1 });

  const refused = await call(port, 'PUT', '/api/providers/slots/code_rag', { generation: gen + 1, policy: { devicePin: 'npu' } }, admin);
  assert.equal(refused.status, 400);
  assert.equal(refused.body.code, 'device_not_allowed');

  const reset = await call(port, 'DELETE', `/api/providers/slots/code_rag?generation=${gen + 1}`, undefined, admin);
  assert.equal(reset.status, 200);
  assert.equal(reset.body.slots.find((s) => s.slot === 'code_rag').source, 'seeded');
  assert.equal((await call(port, 'DELETE', `/api/providers/slots?generation=${gen + 2}`, undefined, admin)).body.code, 'confirm_required');

  const status = await call(port, 'GET', '/api/providers/slots/status', undefined, admin);
  assert.deepEqual(status.body.devices.map((d) => d.label), ['GPU0 · PCIe 5 x8', 'GPU1 · PCIe 4 x4', 'NPU', 'CPU']);

  const member = await login('qa-member');
  const redacted = await call(port, 'GET', '/api/providers/slots', undefined, member);
  assert.equal(redacted.body.generation, undefined);
  assert.deepEqual(Object.keys(redacted.body.slots[0]).sort(), ['answeredBy', 'enabled', 'modelId', 'residency', 'slot']);
  assert.equal((await call(port, 'PUT', '/api/providers/slots/code_rag', { generation: 99 }, member)).status, 403);
  const memberStatus = await call(port, 'GET', '/api/providers/slots/status', undefined, member);
  assert.deepEqual(Object.keys(memberStatus.body), ['slots']);
  assert.deepEqual(Object.keys(memberStatus.body.slots[0]).sort(), ['slot', 'state']);
});
