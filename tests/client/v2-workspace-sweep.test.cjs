'use strict';
// v2 workspace sweep: a failed or unfinished workspace read never overwrites the server's chat list,
// a failed load shows only its error, a later successful delete clears the old failure, a failed
// chat text search says so, and the rail's delete confirmation and search button use catalogue keys.
// Source contracts on the wiring (the v2 shell has no DOM test harness); the strings are checked in
// the en-GB source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const V2 = path.join(__dirname, '../../src/v2');
const read = (...p) => fs.readFileSync(path.join(V2, ...p), 'utf8');
const EN_GB = fs.readFileSync(path.join(__dirname, '../../src/i18n/en-GB.ts'), 'utf8');

test('a chat write waits for a successful workspace load, so an empty pre-load list is never saved over the server list', () => {
  const ws = read('data', 'workspace.tsx');
  assert.match(ws, /const listsReady = useRef\(false\);/);
  assert.match(ws, /setError\(null\);\s*\n\s*listsReady\.current = true;/, 'only a successful GET marks the lists ready');
  assert.match(ws, /const patchChat = useCallback\([\s\S]*?run\(chat\.projectId, async \(\) => \{\s*\n\s*await readyLists\(\);/, 'patch waits first');
  assert.match(ws, /const upsertChat = useCallback\([\s\S]*?run\(projectId, async \(\) => \{\s*\n\s*await readyLists\(\);/, 'the send path waits first');
});

test('a failed initial load shows the error alone: no empty-state copy beside it (Projects and the rail)', () => {
  const projects = read('surfaces', 'Projects.tsx');
  assert.match(projects, /\{loaded && !error && live\.length === 0 && !query && </);
  assert.match(projects, /\{filtered\.length === 0 && query && !error && \(/);
  const rail = read('shell', 'Rail.tsx');
  assert.match(rail, /\{visible\.length === 0 && !error && \(/, 'the rail does not say "No chats yet" beside a load error');
});

test('a later successful delete clears the earlier delete-failure message', () => {
  const projects = read('surfaces', 'Projects.tsx');
  assert.match(projects, /await deleteProject\(doomed\.id\); setDoomed\(null\); setFailure\(null\); await refresh\(\);/);
});

test('a failed chat text search is surfaced, not silently ignored, and stale hits are dropped', () => {
  const rail = read('shell', 'Rail.tsx');
  const effect = rail.slice(rail.indexOf('// #1450 parity'), rail.indexOf('const projectName = '));
  assert.doesNotMatch(effect, /\.catch\(\(\) => undefined\)/, 'the failure is not swallowed');
  assert.match(effect, /\.catch\(\(\) => \{ if \(live\) \{ setTextHits\(new Set\(\)\); setSearchFailed\(true\); \} \}\)/);
  assert.match(effect, /setSearchFailed\(false\)/, 'a new query starts clean');
  assert.match(rail, /const \[searchFailed, setSearchFailed\] = useState\(false\);/);
  assert.match(rail, /\{searchFailed && <span role="alert" className="[^"]*text-danger[^"]*">\{t\('rail\.searchChatsFailed'\)\}<\/span>\}/);
});

test('the rail delete confirmation uses catalogue keys, not English literals', () => {
  const rail = read('shell', 'Rail.tsx');
  const dialog = rail.slice(rail.indexOf('<AlertDialog open={confirmDelete'), rail.indexOf('</AlertDialog>', rail.indexOf('<AlertDialog open={confirmDelete')));
  assert.match(dialog, /<AlertDialogTitle>\{t\('sidebar\.confirmDeleteChatTitle', \{ name: confirmDelete\?\.title \?\? '' \}\)\}<\/AlertDialogTitle>/);
  assert.match(dialog, /<AlertDialogDescription>\{t\('rail\.deleteChatBody'\)\}<\/AlertDialogDescription>/);
  assert.match(dialog, /<AlertDialogCancel>\{t\('common\.cancel'\)\}<\/AlertDialogCancel>/);
  assert.match(dialog, /\}\}>\{t\('rail\.deleteChatConfirm'\)\}<\/AlertDialogAction>/);
  assert.doesNotMatch(dialog, />(Cancel|Delete|The chat and its replies)/);
  for (const key of ['rail.deleteChatBody', 'rail.deleteChatConfirm', 'rail.searchChats', 'rail.searchChatsShortcut', 'rail.searchChatsFailed', 'rail.searchChatsPlaceholder', 'rail.searchChatsByTitle']) {
    assert.match(EN_GB, new RegExp(`'${key.replace('.', '\\.')}': '[^']+',`), `${key} in en-GB`);
  }
});

test('the rail search button labels come from the catalogue, shortcut included', () => {
  const rail = read('shell', 'Rail.tsx');
  assert.match(rail, /aria-label=\{t\('rail\.searchChats'\)\} data-rail-search title=\{t\('rail\.searchChatsShortcut'\)\}/);
  assert.doesNotMatch(rail, /title="Search chats \(⌘K\)"/);
  assert.match(rail, /placeholder=\{t\('rail\.searchChatsPlaceholder'\)\}/);
  assert.match(rail, /aria-label=\{t\('rail\.searchChatsByTitle'\)\}/);
  assert.doesNotMatch(rail, /placeholder="Search chats"/);
  assert.match(EN_GB, /'rail\.searchChatsShortcut': 'Search chats \(⌘K\)',/);
});

test('a chat write waits for the first successful read, not its own, and its refusal text is translated', () => {
  const ws = read('data', 'workspace.tsx');
  const ready = ws.slice(ws.indexOf('const readyLists = async'), ws.indexOf('const patchChat = useCallback'));
  assert.match(ready, /if \(listsReady\.current\) return;/);
  assert.match(ready, /const settled = new Promise<boolean>\(\(resolve\) => readyWaiters\.current\.push\(resolve\)\);/, 'waits on a promise the successful read resolves');
  assert.doesNotMatch(ready, /await refresh\(\);\s*\n\s*if \(!listsReady/, 'a superseded own read no longer decides the write');
  assert.match(ws, /listsReady\.current = true;\s*\n\s*settleReady\(true\);/);
  assert.match(ws, /if \(mine === request\.current\) \{ setError\(.*?\); settleReady\(false\); \}/);
  assert.match(ready, /throw new Error\(t\('workspace\.changeNotSaved'\)\);/);
  assert.doesNotMatch(ws, /Your chats have not loaded/, 'no English refusal text in the module');
  assert.match(ws, /import \{ t \} from '\.\.\/\.\.\/i18n';/);
  for (const loc of ['en-GB', 'de-DE', 'es-ES', 'fr-FR', 'it-IT', 'nb-NO', 'nl-NL', 'pt-BR', 'sv-SE']) {
    assert.match(fs.readFileSync(path.join(__dirname, '../../src/i18n', `${loc}.ts`), 'utf8'), /'workspace\.changeNotSaved': /, loc);
  }
});
