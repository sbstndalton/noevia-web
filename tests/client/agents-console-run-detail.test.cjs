'use strict';
// #150: the Operator Console showed the one sample run tree for every session (and for live runs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../../src/v2/surfaces/Agents.tsx'), 'utf8');
const start = src.indexOf('function ConsoleView');
const consoleView = src.slice(start, src.indexOf('\nfunction ', start + 1) > 0 ? src.indexOf('\nfunction ', start + 1) : undefined);

test('the sample run tree is tied to its own sample session', () => {
  assert.match(src, /const SAMPLE_RUN_TASK = 't2';/);
  assert.match(consoleView, /const hasRunDetail = !tasks && sess\?\.id === SAMPLE_RUN_TASK;/);
});

test('the run tree, tool log and gate render only when the session has run detail', () => {
  const gate = consoleView.indexOf('hasRunDetail ?');
  assert.ok(gate > 0, 'run pane is gated on hasRunDetail');
  for (const part of ['<TreeNode node={RUN_TREE}', 'TOOL_LOG.map', '<FlowGate />']) {
    assert.ok(consoleView.indexOf(part) > gate, `${part} sits inside the hasRunDetail branch`);
  }
  assert.match(consoleView, /data-testid="console-no-run-detail"/);
  assert.match(consoleView, /No run details for this session yet\./);
});

test('sample mode opens on the session that has the sample run; live mode on the first live run', () => {
  assert.match(consoleView, /useState\(focus \?\? \(tasks \? taskList\[0\]\?\.id : SAMPLE_RUN_TASK\) \?\? SAMPLE_RUN_TASK\)/);
});

test('live runs that arrive after mount still select the first live run', () => {
  assert.match(consoleView, /taskList\.find\(\(t\) => t\.id === session\) \?\? \(tasks \? taskList\.find\(\(t\) => !t\.archived\) : undefined\)/);
  assert.match(consoleView, /aria-pressed=\{sess\?\.id === t\.id\}/);
});
