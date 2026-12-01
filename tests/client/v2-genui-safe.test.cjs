// The renderer keeps its state by card id. An id such as "constructor" or "__proto__" must never reach into an object's
// prototype (it would make a card look answered, or lose a form value). And a chart must never be drawn with NaN.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule } = require('./genui-schema-loader.cjs');

const { dict, withKey, finiteOr, chartRange, scaleY, MAX_ABS } = loadModule('safe.ts');
const renderer = fs.readFileSync(path.join(__dirname, '../../src/v2/genui/Renderer.tsx'), 'utf8');

test('a dict has no prototype: looking up a property every object has finds nothing', () => {
  const d = dict();
  for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'prototype', 'isPrototypeOf']) assert.equal(d[k], undefined, k);
  assert.equal(Object.getPrototypeOf(d), null);
  const plain = {};
  assert.ok(plain['constructor'], 'the plain object this replaces would have said yes');
});
test('withKey copies without touching the original, and a "__proto__" key stays an ordinary own key', () => {
  const a = dict([['x', 1]]);
  const b = withKey(a, '__proto__', 2);
  assert.equal(Object.getPrototypeOf(b), null);
  assert.equal(b['__proto__'], 2);
  assert.deepEqual(Object.keys(b).sort(), ['__proto__', 'x']);
  assert.equal(a['__proto__'], undefined);
  assert.equal(Object.keys(a).length, 1);
  assert.equal(withKey(dict(), 'constructor', 'v')['constructor'], 'v');
});
test('finiteOr and the chart axis: nothing but finite numbers comes out, whatever goes in', () => {
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '3', {}]) assert.equal(finiteOr(bad), 0);
  assert.equal(finiteOr(NaN, 7), 7);
  assert.equal(finiteOr(1e300), MAX_ABS);
  assert.equal(finiteOr(-1e300), -MAX_ABS);
  const inputs = [[], [0], [5], [-5], [NaN], [Infinity, -Infinity], [1e300, -1e300], [3, NaN, 5], [1e15, -1e15], [0.0000001], [-0.5, -0.25]];
  for (const vals of inputs) {
    const { lo, hi } = chartRange(vals);
    assert.ok(Number.isFinite(lo) && Number.isFinite(hi) && hi > lo, JSON.stringify(vals));
    for (const v of [...vals, 0, NaN, Infinity, -Infinity, 1e300]) {
      const y = scaleY(v, lo, hi, 12, 172);
      assert.ok(Number.isFinite(y) && y >= 12 && y <= 184, `${v} -> ${y}`);
    }
  }
  assert.ok(Number.isFinite(scaleY(1, 5, 5, 0, 100)), 'a flat axis');
});
test('the renderer keeps all its by-id state in prototype-free dicts and draws charts through the safe helpers', () => {
  assert.doesNotMatch(renderer, /Object\.fromEntries/);
  assert.doesNotMatch(renderer, /\(\{ \.\.\.(d|v|p), \[/, 'no spreading into a plain object keyed by an id');
  assert.doesNotMatch(renderer, /useState<Record<string, [^>]*>>\((\{\}|\(\) => \(\{\}\))/);
  for (const needle of ['withKey(d, nodeId, value)', 'dict<string | number | boolean>()', 'const [done, setDone] = useState<Dict<', 'chartRange(vals)', 'scaleY(v, lo, hi', 'finiteOr(p.value)']) assert.ok(renderer.includes(needle), needle);
  assert.doesNotMatch(renderer, /hi - lo \|\| 1/, 'the old unguarded scale is gone');
});
