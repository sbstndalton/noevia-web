// A chat whose history failed to load cannot take a message. Composer clears its text on every send path, so the
// composer is made inert (nothing can be typed or sent) and the error above the composer says why.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '../../', p), 'utf8');
const chat = read('src/v2/surfaces/Chat.tsx');
const hook = read('src/v2/data/use-chat.ts');

test('a failed history load makes the bottom composer inert, so a typed message cannot be lost', () => {
  assert.match(chat, /<div inert=\{chat\.historyFailed\}[^>]*>\s*<Composer onSend=\{send\} streaming=\{chat\.streaming\} onStop=\{chat\.stop\} project=\{project\} \/>\s*<\/div>/);
});

test('the error that says why stays above the composer while the history has failed', () => {
  assert.match(chat, /\{chat\.saveError && <p role="status"[^>]*>\{chat\.saveError\}<\/p>\}\s*\n\s*<Column width="composer"/);
});

test('a send refused for a failed history load is not silent: the hook sets the error', () => {
  assert.match(hook, /if \(historyFailedRef\.current\) \{ setSaveError\('This chat could not be loaded\.'\); return; \}/);
});
