'use strict';
// PB29 residual (b): /code and /p/<id>/code for an account that cannot open Code must show the app's not-found
// page (#1469), not fall back to chat or the Chats tab without a word. Source-contract checks, as in not-found-1469.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '../../src/App.tsx'), 'utf8');
const projectView = fs.readFileSync(path.join(__dirname, '../../src/components/ProjectView.tsx'), 'utf8');

test('/code with Code not offered sets the not-found page instead of a silent switch to chat', () => {
  const effect = app.match(/useEffect\(\(\) => \{ if \(!codeOffered && appMode === 'code'\) \{[^}]*\} \}, \[codeOffered, appMode\]\);/);
  assert.ok(effect, 'the codeOffered effect must exist');
  assert.match(effect[0], /setPageMissing\(true\)/);
  assert.doesNotMatch(effect[0], /markReplace\(\)/);
});

test('a project opened on /p/<id>/code that the account cannot open hands the denial up to App', () => {
  assert.match(projectView, /onRequestedTabUnavailable\?: \(tab: ProjectTab\) => void;/);
  assert.match(projectView, /onRequestedTabUnavailable,\n/);
  assert.match(projectView, /if \(wantedTab\.current === 'code' && codeAccessState === 'denied'\) \{ wantedTab\.current = null; onRequestedTabUnavailable\?\.\('code'\); \}/);
});

test('App passes the denial to the not-found page and does not render the project behind it', () => {
  assert.match(app, /onRequestedTabUnavailable=\{\(\) => setPageMissing\(true\)\}/);
  assert.match(app, /\{view\.kind === 'project' && activeProject && !pageMissing && \(/);
});
