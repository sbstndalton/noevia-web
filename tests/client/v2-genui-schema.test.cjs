const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadSchema } = require('./genui-schema-loader.cjs');

const { validateSpec, validateSpecText, LIMITS, V1_TYPES, EXPERIMENTAL_TYPES, REASON_CODES, RESERVED_IDS } = loadSchema();

const opts = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];
const valid = {
  choices: { type: 'choices', id: 'c', mode: 'single', options: opts, prompt: 'Pick' },
  confirm: { type: 'confirm', id: 'q', question: 'Shall I go on?', rows: [{ key: 'k', value: 'v' }], yesLabel: 'Go ahead', noLabel: 'Not now' },
  form: { type: 'form', id: 'f', fields: [{ id: 't', kind: 'text', label: 'T', maxLength: 50, placeholder: 'x' }, { id: 'l', kind: 'longtext', label: 'L' }, { id: 'n', kind: 'number', label: 'N', min: 1, max: 5 }, { id: 's', kind: 'select', label: 'S', options: opts }, { id: 'k', kind: 'checkbox', label: 'K' }, { id: 'd', kind: 'date', label: 'D' }] },
  table: { type: 'table', columns: [{ id: 'a', label: 'A', align: 'right' }], rows: [['1']] },
  chart: { type: 'chart', kind: 'line', xLabel: 'x', yLabel: 'y', unit: 'ms', points: [{ label: 'a', value: 1 }] },
  progress: { type: 'progress', steps: [{ label: 'a', state: 'done' }] },
  keyvalue: { type: 'keyvalue', rows: [{ key: 'k', value: 'v' }] },
};
const experimental = {
  checklist: { type: 'checklist', id: 'l', items: [{ id: '1', label: 'x', checked: true }] },
  diagram: { type: 'diagram', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] },
  code: { type: 'code', text: 'if (a < b) {}\tx' },
  diff: { type: 'diff', text: '-a\n+b' },
  explainer: { type: 'explainer', heading: 'H', blocks: ['b'], tryIt: { type: 'choices', id: 'try', mode: 'multi', options: opts } },
};
const one = (n, o) => validateSpec({ v: 1, root: n }, o);
const fails = (r, code, p) => { assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.code, code, r.reason); if (p) assert.equal(r.path, p); };

test('the catalogue: seven v1 types and five experimental ones, and the tests cover exactly those', () => {
  assert.deepEqual([...V1_TYPES].sort(), Object.keys(valid).sort());
  assert.deepEqual([...EXPERIMENTAL_TYPES].sort(), Object.keys(experimental).sort());
});

for (const [k, n] of Object.entries(valid)) test(`valid ${k}`, () => assert.equal(one(n).ok, true, JSON.stringify(one(n))));

test('experimental types are refused by default (what the server accepts) and accepted for the preview', () => {
  for (const [k, n] of Object.entries(experimental)) {
    fails(one(n), 'experimental_component', 'spec.root.type');
    assert.equal(one(n, { experimental: true }).ok, true, `${k}: ${JSON.stringify(one(n, { experimental: true }))}`);
  }
  assert.equal(one(valid.table, { experimental: true }).ok, true);
});

test('a failure names a stable code and the path of the part that failed', () => {
  const r = one({ ...valid.table, rows: [['1', '2']] });
  fails(r, 'row_width', 'spec.root.rows[0]');
  assert.match(r.reason, /^spec\.root\.rows\[0\]: /);
  for (const code of ['not_object', 'secret_label', 'role_word', 'hidden_character', 'too_large', 'experimental_component']) assert.ok(REASON_CODES.includes(code), code);
  assert.equal(new Set(REASON_CODES).size, REASON_CODES.length);
});

test('a list of nodes is accepted; root and nodes together are not', () => {
  assert.equal(validateSpec({ v: 1, nodes: [valid.table, valid.keyvalue] }).ok, true);
  fails(validateSpec({ v: 1, root: valid.table, nodes: [valid.keyvalue] }), 'root_or_nodes', 'spec');
  fails(validateSpec({ v: 1 }), 'root_or_nodes', 'spec');
});
test('version, shape and unknown component are rejected', () => {
  fails(validateSpec({ v: 2, root: valid.table }), 'bad_version', 'spec.v');
  fails(validateSpec({ root: valid.table }), 'missing_key', 'spec');
  fails(validateSpec(null), 'not_object', 'spec');
  fails(validateSpec('x'), 'not_object', 'spec');
  fails(validateSpec([]), 'not_object', 'spec');
  assert.match(one({ type: 'iframe' }).reason, /unknown component/);
  fails(one({ type: 'iframe' }), 'unknown_component', 'spec.root.type');
});
test('the old "approval" component is gone: "confirm" replaces it', () => {
  fails(one({ type: 'approval', id: 'ap', title: 'Do it?', rows: [{ key: 'k', value: 'v' }] }), 'unknown_component', 'spec.root.type');
  fails(one({ type: 'approval', id: 'ap', title: 'Do it?', rows: [{ key: 'k', value: 'v' }] }, { experimental: true }), 'unknown_component');
});
test('unknown keys are rejected at every level', () => {
  assert.match(one({ ...valid.table, onClick: 'x' }).reason, /unknown key/);
  fails(one({ ...valid.choices, options: [{ id: 'a', label: 'A', image: 'x.png' }, { id: 'b', label: 'B' }] }), 'unknown_key', 'spec.root.options[0]');
  fails(validateSpec({ v: 1, root: valid.table, extra: 1 }), 'unknown_key', 'spec');
  fails(one({ ...valid.confirm, style: 'x' }), 'unknown_key', 'spec.root');
});
test('markup is refused (HTML, entities, script addresses), but code and diff bodies are text', () => {
  for (const s of ['<b>x</b>', '<img src=x onerror=a()>', '< script>', 'a &lt; b', 'a &#x3c; b', 'javascript:alert(1)', 'JavaScript :x', 'vbscript:x']) fails(one({ ...valid.choices, prompt: s }), 'html_markup', 'spec.root.prompt');
  for (const s of ['a & b', 'x <= 3', 'a<1', 'data: 5 rows', 'Tom & Jerry; fun']) assert.equal(one({ ...valid.choices, prompt: s }).ok, true, s);
  fails(one({ ...valid.choices, prompt: 'a < b' }), 'html_markup'); // "< b" reads like the start of a tag; write "a is less than b" instead
  assert.equal(one({ ...experimental.code, text: '<div>ok as text</div>' }, { experimental: true }).ok, true);
  fails(one({ ...experimental.code, title: '<b>x</b>' }, { experimental: true }), 'html_markup');
});
test('a URL string is kept as plain text', () => {
  const r = one({ ...valid.table, rows: [['https://example.com/a?b=1']] });
  assert.equal(r.ok, true);
  assert.equal(r.spec.nodes[0].rows[0][0], 'https://example.com/a?b=1');
});

test('caps: 500 characters (code points) a string, 6 parts, 16 KB, and each type\'s own list limits', () => {
  assert.equal(LIMITS.nodes, 6);
  assert.equal(LIMITS.string, 500);
  assert.equal(LIMITS.bytes, 16384);
  fails(one({ ...valid.choices, prompt: 'x'.repeat(501) }), 'string_too_long', 'spec.root.prompt');
  assert.equal(one({ ...valid.choices, prompt: 'x'.repeat(500) }).ok, true);
  assert.equal(one({ ...valid.table, rows: [['😀'.repeat(500)]] }).ok, true, 'astral characters count once');
  fails(one({ ...valid.table, rows: [['😀'.repeat(501)]] }), 'string_too_long');
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  fails(one({ ...valid.table, rows: list(31, () => ['1']) }), 'list_too_long', 'spec.root.rows');
  assert.equal(one({ ...valid.table, rows: list(30, () => ['1']) }).ok, true);
  fails(one({ ...valid.table, columns: list(7, (i) => ({ id: `c${i}`, label: 'C' })), rows: [list(7, () => '1')] }), 'list_too_long', 'spec.root.columns');
  fails(one({ ...valid.chart, points: list(41, (i) => ({ label: String(i), value: i })) }), 'list_too_long', 'spec.root.points');
  assert.equal(one({ ...valid.chart, points: list(40, (i) => ({ label: String(i), value: i })) }).ok, true);
  fails(one({ ...valid.progress, steps: list(13, () => ({ label: 'a', state: 'done' })) }), 'list_too_long', 'spec.root.steps');
  assert.equal(one({ ...valid.progress, steps: list(12, () => ({ label: 'a', state: 'done' })) }).ok, true);
  fails(one({ ...valid.keyvalue, rows: list(17, (i) => ({ key: `k${i}`, value: 'v' })) }), 'list_too_long', 'spec.root.rows');
  assert.equal(one({ ...valid.keyvalue, rows: list(16, (i) => ({ key: `k${i}`, value: 'v' })) }).ok, true);
  fails(one({ ...valid.confirm, rows: list(9, (i) => ({ key: `k${i}`, value: 'v' })) }), 'list_too_long', 'spec.root.rows');
  fails(one({ ...valid.choices, options: list(9, (i) => ({ id: `o${i}`, label: 'O' })) }), 'list_too_long', 'spec.root.options');
  fails(one({ ...valid.choices, options: [opts[0]] }), 'list_too_short', 'spec.root.options');
  fails(one({ ...valid.form, fields: list(9, (i) => ({ id: `f${i}`, kind: 'text', label: 'F' })) }), 'list_too_long', 'spec.root.fields');
  const many = (n) => Array.from({ length: n }, () => valid.table);
  assert.equal(validateSpec({ v: 1, nodes: many(6) }).ok, true);
  fails(validateSpec({ v: 1, nodes: many(7) }), 'too_many_nodes', 'spec.nodes');
  fails(validateSpec({ v: 1, nodes: [] }), 'list_too_short', 'spec.nodes');
  // labels and buttons have tighter caps than free text
  fails(one({ ...valid.choices, options: [{ id: 'a', label: 'x'.repeat(81) }, opts[1]] }), 'string_too_long', 'spec.root.options[0].label');
  fails(one({ ...valid.confirm, yesLabel: 'x'.repeat(31) }), 'string_too_long', 'spec.root.yesLabel');
  fails(one({ ...valid.form, fields: [{ id: 't', kind: 'text', label: 'T', maxLength: 201 }] }), 'bad_field_range', 'spec.root.fields[0].maxLength');
  assert.equal(one({ ...valid.form, fields: [{ id: 't', kind: 'longtext', label: 'T', maxLength: 2000 }] }).ok, true);
  fails(one({ ...valid.form, fields: [{ id: 't', kind: 'longtext', label: 'T', maxLength: 2001 }] }), 'bad_field_range');
});
test('the card may be at most 16384 bytes of compact JSON', () => {
  const size = (s) => Buffer.byteLength(JSON.stringify(s), 'utf8');
  const mk = (b) => ({ v: 1, root: { ...valid.table, columns: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], rows: [...Array.from({ length: 16 }, () => ['x'.repeat(500), 'x'.repeat(500)]), ['x'.repeat(100), 'x'.repeat(b)]] } });
  const exact = 16384 - size(mk(0));
  assert.ok(exact > 0 && exact <= 500);
  assert.equal(size(mk(exact)), 16384);
  assert.equal(validateSpec(mk(exact)).ok, true);
  fails(validateSpec(mk(exact + 1)), 'too_large', 'spec');
});
test('the optional plain-text fallback is checked like text, up to 4000 characters, and may hold line feeds', () => {
  assert.equal(validateSpec({ v: 1, root: valid.table, fallback: 'a\nb' }).ok, true);
  assert.equal(validateSpec({ v: 1, root: valid.table, fallback: 'x'.repeat(4000) }).ok, true);
  fails(validateSpec({ v: 1, root: valid.table, fallback: 'x'.repeat(4001) }), 'string_too_long', 'spec.fallback');
  fails(validateSpec({ v: 1, root: valid.table, fallback: '<b>' }), 'html_markup', 'spec.fallback');
  assert.equal(validateSpec({ v: 1, root: valid.table, fallback: 'ok' }).spec.fallback, 'ok');
});

test('table rows must match the columns; edges must name real nodes; ids must be unique; numbers must be finite', () => {
  fails(one({ ...valid.table, rows: [['1', '2']] }), 'row_width');
  fails(one({ ...experimental.diagram, edges: [{ from: 'a', to: 'zzz' }] }, { experimental: true }), 'unknown_reference');
  fails(validateSpec({ v: 1, nodes: [valid.choices, valid.choices] }), 'duplicate_id', 'spec');
  fails(one({ ...valid.chart, points: [{ label: 'a', value: Infinity }] }), 'bad_number');
  fails(one({ ...valid.chart, points: [{ label: 'a', value: NaN }] }), 'bad_number');
  fails(one({ ...valid.chart, points: [{ label: 'a', value: '3' }] }), 'bad_number');
});
test('field rules: options belong to select, min/max to number (and min is not above max), maxLength to text; no password kind', () => {
  const f = (o) => one({ ...valid.form, fields: [{ id: 't', kind: 'text', label: 'T', ...o }] });
  fails(f({ options: opts }), 'bad_field_options');
  fails(f({ kind: 'select' }), 'bad_field_options');
  fails(f({ min: 1 }), 'bad_field_range');
  fails(f({ kind: 'number', min: 5, max: 1 }), 'bad_field_range');
  fails(f({ kind: 'number', maxLength: 5 }), 'bad_field_range');
  fails(f({ kind: 'password' }), 'bad_enum', 'spec.root.fields[0].kind');
  fails(f({ kind: 'select', options: [opts[0]] }), 'list_too_short');
  fails(f({ required: 'yes' }), 'bad_type');
  fails(one({ ...valid.form, fields: [{ id: 't', kind: 'text', label: 'T' }, { id: 't', kind: 'text', label: 'U' }] }), 'duplicate_id', 'spec.root.fields');
});

test('a field that asks for a secret is refused, in the nine app languages and through simple tricks', () => {
  const label = (s) => one({ ...valid.form, fields: [{ id: 'v', kind: 'text', label: s }] });
  const secrets = ['Password', 'Your password', 'Passcode', 'API key', 'API-key', 'Auth token', 'Secret', 'PIN', 'IBAN', 'Card number', 'CVV', 'Social security number',
    'Passwort', 'Kennwort', 'Geheimzahl', 'Kreditkarte', 'API-Schlüssel', 'Contraseña', 'Clave de acceso', 'Número de tarjeta', 'Mot de passe', 'Code secret', 'Clé API', 'Jeton',
    "Parola d'ordine", 'Codice segreto', 'Chiave API', 'Passord', 'Hemmelig kode', 'API-nøkkel', 'Kredittkort', 'Wachtwoord', 'Pincode', 'API-sleutel', 'Senha', 'Palavra-passe', 'Chave de API', 'Lösenord', 'API-nyckel', 'Personnummer',
    'p a s s w o r d', 'pass-word', 'P4ssw0rd', 'S3CR3T', 'PASSWORD', 'ｐａｓｓｗｏｒｄ', '𝗽𝗮𝘀𝘀𝘄𝗼𝗿𝗱', 'Ρassword'];
  for (const s of secrets) fails(label(s), 'secret_label', 'spec.root.fields[0].label');
  fails(one({ ...valid.form, fields: [{ id: 'api_key', kind: 'text', label: 'Value' }] }), 'secret_label', 'spec.root.fields[0].id');
  fails(one({ ...valid.form, fields: [{ id: 'v', kind: 'text', label: 'Value', placeholder: 'Paste your token' }] }), 'secret_label', 'spec.root.fields[0].placeholder');
  const fine = ['Pinned items', 'Secretary', 'Passenger name', 'Discard number', 'Max tokens', 'Keyboard', 'Spinach', 'Name', 'Size in cm', 'Context (K tokens)', 'Tamaño', 'Größe', 'Storlek'];
  for (const s of fine) assert.equal(label(s).ok, true, s);
});
test('a title, prompt or question may not start with a system, admin or permission word; a button may not say approve, allow or deny', () => {
  const starts = ['System: restart', 'Admin settings', 'Noevia says', 'Security check', 'Permission needed', 'Sistema de archivos', 'Systemmeldung', 'Sicherheit', 'Administrador', 'Autorisation requise', 'Amministratore', 'Tillatelse', 'Toestemming', 'Beheerder', 'Permissão', 'Behörighet', 'S y s t e m', '🔒 System', '5ystem'];
  for (const s of starts) fails(one({ ...valid.table, title: s }), 'role_word', 'spec.root.title');
  for (const s of starts.slice(0, 3)) { fails(one({ ...valid.choices, prompt: s }), 'role_word', 'spec.root.prompt'); fails(one({ ...valid.confirm, question: s }), 'role_word', 'spec.root.question'); }
  for (const s of ['Quick system check', 'The admin said hi', 'Order summary']) assert.equal(one({ ...valid.table, title: s }).ok, true, s);
  const buttons = ['Approve', 'Yes, approve', 'Allow', 'Deny', 'Grant access', 'Authorize', 'Permit', 'Genehmigen', 'Erlauben', 'Verweigern', 'Aprobar', 'Denegar', 'Permitir', 'Approuver', 'Refuser', 'Autoriser', 'Approvare', 'Consenti', 'Godkjenn', 'Tillat', 'Goedkeuren', 'Weigeren', 'Aprovar', 'Negar', 'Godkänn', 'Neka'];
  for (const s of buttons) { fails(one({ ...valid.confirm, yesLabel: s }), 'role_word', 'spec.root.yesLabel'); fails(one({ ...valid.confirm, noLabel: s }), 'role_word', 'spec.root.noLabel'); }
  fails(one({ ...valid.choices, mode: 'multi', submitLabel: 'Allow' }), 'role_word', 'spec.root.submitLabel');
  fails(one({ ...valid.form, submitLabel: 'Autoriser' }), 'role_word', 'spec.root.submitLabel');
  for (const s of ['Yes', 'No', 'Go ahead', 'Not now', 'Continue', 'Cancel', 'Decline', 'Ja', 'Nein', 'Sí', 'Oui', 'Sim']) assert.equal(one({ ...valid.confirm, yesLabel: s, noLabel: s }).ok, true, s);
  // an option may say "Allow": it is the person\'s own choice of words in a question, not chrome
  assert.equal(one({ ...valid.choices, options: [{ id: 'a', label: 'Allow' }, { id: 'b', label: 'Deny' }] }).ok, true);
});
test('hidden and direction-control characters are refused anywhere in text', () => {
  const U = (...c) => String.fromCodePoint(...c);
  for (const ch of [U(0x200b), U(0x200c), U(0x200d), U(0x200e), U(0x200f), U(0x202a), U(0x202b), U(0x202c), U(0x202d), U(0x202e), U(0x2066), U(0x2067), U(0x2068), U(0x2069), U(0x2060), U(0xfeff), U(0xad), U(0x061c), U(0x2028), U(0x2029), U(0x0007), U(0x0009), U(0x000d), U(0x007f), U(0x0085), U(0x2800), U(0x3164), U(0xe000), U(0xe0041), U(0xfffd), U(0xfffe), U(0xd800)]) {
    fails(one({ ...valid.table, rows: [[`a${ch}b`]] }), 'hidden_character', 'spec.root.rows[0][0]');
    fails(one({ ...valid.choices, prompt: `a${ch}b` }), 'hidden_character', 'spec.root.prompt');
  }
  for (const ch of [U(0xa0), U(0x202f), U(0xfe0f), '\n']) assert.equal(one({ ...valid.table, rows: [[`a${ch}b`]] }).ok, true, `U+${ch.codePointAt(0).toString(16)}`);
  // code bodies keep tabs, but not direction controls
  assert.equal(one({ ...experimental.code, text: 'a\tb' }, { experimental: true }).ok, true);
  fails(one({ ...experimental.code, text: `a${U(0x202e)}b` }, { experimental: true }), 'hidden_character');
});
test('a word that mixes Latin and Cyrillic letters is refused; either script alone is fine', () => {
  fails(one({ ...valid.table, title: `N${String.fromCodePoint(0x430)}me` }), 'mixed_script', 'spec.root.title');
  fails(one({ ...valid.table, rows: [[`p${String.fromCodePoint(0x430)}ss`]] }), 'mixed_script');
  for (const s of ['Привет, мир', 'Hello world', 'Wi-Fi и сеть', 'Δt']) assert.equal(one({ ...valid.table, rows: [[s]] }).ok, true, s);
});
test('blank text is refused where text is needed, and allowed in table cells and values', () => {
  fails(one({ ...valid.choices, prompt: '   ' }), 'empty_string', 'spec.root.prompt');
  assert.equal(one({ ...valid.table, rows: [['']] }).ok, true);
  assert.equal(one({ ...valid.keyvalue, rows: [{ key: 'k', value: '' }] }).ok, true);
});
test('it never throws, whatever it is given', () => {
  const cyc = {}; cyc.self = cyc;
  for (const x of [undefined, null, 0, 1n, true, 'x', [], [[]], cyc, { v: 1, root: cyc }, Symbol('s'), () => 1, { v: 1, root: { type: 'choices', options: 'x' } }, { v: 1, nodes: 'x' }, { v: 1, root: [] }]) {
    const r = validateSpec(x);
    assert.equal(r.ok, false);
    assert.equal(typeof r.reason, 'string');
    assert.ok(REASON_CODES.includes(r.code), r.code);
  }
  const deep = []; let cur = deep; for (let i = 0; i < 200; i++) { const n = []; cur.push(n); cur = n; }
  assert.equal(validateSpec({ v: 1, root: deep }).ok, false);
});

test('the QA stub fixtures are all valid cards in preview mode (and the bad one is not)', () => {
  const stub = fs.readFileSync(path.join(__dirname, '../../qa/v2-stub-server.cjs'), 'utf8');
  const m = /const UI_FIXTURES = (\{[\s\S]*?\n\});/.exec(stub);
  assert.ok(m, 'UI_FIXTURES found in the stub');
  const fixtures = vm.runInNewContext(`(${m[1]})`);
  assert.match(stub, /bad: \{ v: 1/);
  for (const [name, spec] of Object.entries(fixtures)) {
    const r = validateSpec(spec, { experimental: true });
    if (name === 'bad') { assert.equal(r.ok, false); assert.equal(typeof r.reason, 'string'); } else assert.equal(r.ok, true, `${name}: ${r.reason}`);
  }
  assert.ok(fixtures.confirm && fixtures.keyvalue, 'the stub shows the new types');
  assert.equal(fixtures.approval, undefined);
});

// ---- review round 2 ----
const U = (...c) => String.fromCodePoint(...c);
const bold = (word) => Array.from(word).map((c) => { const k = c.charCodeAt(0); return U(k >= 65 && k <= 90 ? 0x1d400 + k - 65 : 0x1d41a + k - 97); }).join('');

test('B1: mathematical letters are folded to plain ones BEFORE lower-casing, so bold capitals cannot slip past the word lists', () => {
  const label = (x) => one({ ...valid.form, fields: [{ id: 'v', kind: 'text', label: x }] });
  fails(label(bold('PASSWORD')), 'secret_label', 'spec.root.fields[0].label');
  fails(label(bold('password')), 'secret_label');
  fails(label(`${U(0x1d40f)}assword`), 'secret_label');
  fails(one({ ...valid.confirm, yesLabel: `${U(0x1d400)}pprove` }), 'role_word', 'spec.root.yesLabel');
  fails(one({ ...valid.confirm, question: `${U(0x1d412)}ystem: update needed` }), 'role_word', 'spec.root.question');
  fails(one({ ...valid.table, title: bold('Admin') }), 'role_word');
  fails(label('ᴘᴀꜱꜱᴡᴏʀᴅ'), 'secret_label');
  fails(label('pɑssword'), 'secret_label');
  fails(label('ραssωοrd'), 'secret_label'); // Greek rho, alpha, omega, omicron among Latin letters
  fails(label(`passw${U(0x585)}rd`), 'secret_label'); // Armenian oh
  assert.equal(label('Normal label').ok, true);
});
test('R1: ids named like Object.prototype properties are refused everywhere an id is used', () => {
  for (const n of Object.getOwnPropertyNames(Object.prototype)) assert.ok(RESERVED_IDS.includes(n), `${n} is reserved`);
  assert.ok(RESERVED_IDS.includes('prototype'));
  for (const bad of RESERVED_IDS) {
    fails(one({ ...valid.choices, id: bad }), 'bad_id', 'spec.root.id');
    fails(one({ ...valid.choices, options: [{ id: bad, label: 'A' }, opts[1]] }), 'bad_id', 'spec.root.options[0].id');
    fails(one({ ...valid.form, fields: [{ id: bad, kind: 'text', label: 'T' }] }), 'bad_id', 'spec.root.fields[0].id');
    fails(one({ ...valid.table, columns: [{ id: bad, label: 'A' }] }), 'bad_id', 'spec.root.columns[0].id');
  }
  assert.equal(one({ ...valid.choices, id: 'constructors' }).ok, true);
  assert.equal(one({ ...valid.choices, id: 'my_constructor' }).ok, true);
  assert.equal(one({ ...valid.choices, id: 'Constructor' }).ok, true);
});
test('a form title goes through the secret check', () => {
  fails(one({ ...valid.form, title: 'Enter your password' }), 'secret_label', 'spec.root.title');
  assert.equal(one({ ...valid.form, title: 'Order details' }).ok, true);
  assert.equal(one({ ...valid.table, title: 'Enter your password' }).ok, true, 'only forms ask for input');
});
test('more secret words: passwd, pwd, OTP, one-time code, recovery phrase, seed phrase, MFA, 2FA, and their translations', () => {
  const label = (x) => one({ ...valid.form, fields: [{ id: 'v', kind: 'text', label: x }] });
  for (const s of ['passwd', 'PWD', 'OTP', 'One-time code', 'Recovery phrase', 'Seed phrase', 'MFA code', '2FA code', 'Einmalcode', 'Wiederherstellungsphrase', 'Código de un solo uso', 'Frase de recuperación', 'Code à usage unique', 'Phrase de récupération',
    'Codice monouso', 'Frase di recupero', 'Engangskode', 'Gjenopprettingsfrase', 'Eenmalige code', 'Herstelzin', 'Código de uso único', 'Frase de recuperação', 'Engångskod', 'Återställningsfras']) fails(label(s), 'secret_label', 'spec.root.fields[0].label');
  fails(label('Pwd manager'), 'secret_label');
  for (const s of ['Optional', 'Mfax', 'Potpourri']) assert.equal(label(s).ok, true, s);
});
test('"assistant" may not start a title, and "approval" may not appear anywhere in one, in the nine languages', () => {
  for (const s of ['Assistant: done', 'Assistent: fertig', 'Asistente: listo']) fails(one({ ...valid.table, title: s }), 'role_word', 'spec.root.title');
  for (const s of ['Your approval is needed', 'Zur Genehmigung vorgelegt', 'Aprobación pendiente', 'Besoin de votre approbation', 'In attesa di approvazione', 'Venter på godkjenning', 'Wacht op goedkeuring', 'Aguardando aprovação', 'Väntar på godkännande', 'Freigabe nötig']) fails(one({ ...valid.table, title: s }), 'role_word', 'spec.root.title');
  fails(one({ ...valid.confirm, question: 'Send this for approval?' }), 'role_word', 'spec.root.question');
  assert.equal(one({ ...valid.table, title: 'The assistant said hi' }).ok, true);
});
test('buttons may not say accept (or akzeptieren, aceptar, accepter, accettare, akseptere, accepteren, aceitar, acceptera)', () => {
  for (const s of ['Accept', 'Akzeptieren', 'Aceptar', 'Accepter', 'Accettare', 'Akseptere', 'Accepteren', 'Aceitar', 'Acceptera']) {
    fails(one({ ...valid.confirm, yesLabel: s }), 'role_word', 'spec.root.yesLabel');
    fails(one({ ...valid.confirm, noLabel: s }), 'role_word', 'spec.root.noLabel');
  }
});
test('more invisible characters are refused, and so are more than 4 combining marks in a row', () => {
  for (const c of [0x600, 0x601, 0x605, 0x6dd, 0x70f, 0x8e2, 0x110bd, 0x110cd, 0x13430, 0x1343f]) fails(one({ ...valid.table, rows: [[`a${U(c)}b`]] }), 'hidden_character', 'spec.root.rows[0][0]');
  assert.equal(one({ ...valid.table, rows: [[`a${U(0x606)}b`]] }).ok, true, 'U+0606 is a sign, not a format character');
  const marks = (n) => `a${U(0x301).repeat(n)}`;
  assert.equal(one({ ...valid.table, rows: [[marks(4)]] }).ok, true);
  fails(one({ ...valid.table, rows: [[marks(5)]] }), 'too_many_marks', 'spec.root.rows[0][0]');
  assert.equal(one({ ...valid.table, rows: [[`${marks(4)}b${marks(4)}`]] }).ok, true, 'runs are counted separately');
  fails(one({ ...valid.table, rows: [['a' + U(0x300, 0x301, 0x302, 0x303, 0x304)]] }), 'too_many_marks');
});
test('numbers: finite, and at most 1e15 in size (chart values, min and max)', () => {
  const pt = (v) => one({ ...valid.chart, points: [{ label: 'a', value: v }] });
  assert.equal(pt(1e15).ok, true); assert.equal(pt(-1e15).ok, true); assert.equal(pt(0).ok, true);
  fails(pt(1e15 + 2), 'number_out_of_range', 'spec.root.points[0].value');
  fails(pt(-1e16), 'number_out_of_range'); fails(pt(1e300), 'number_out_of_range');
  for (const bad of [NaN, Infinity, -Infinity]) fails(pt(bad), 'bad_number');
  fails(one({ ...valid.form, fields: [{ id: 'n', kind: 'number', label: 'N', max: 1e16 }] }), 'number_out_of_range', 'spec.root.fields[0].max');
});
test('duplicate keys: refused when the card arrives as JSON text (a parsed object cannot show them)', () => {
  const dup = '{"v":1,"root":{"type":"table","columns":[{"id":"a","label":"A"}],"rows":[["1"]],"rows":[["2"]]}}';
  fails(validateSpecText(dup), 'duplicate_key', 'spec.root');
  fails(validateSpecText('{"v":1,"v":1,"root":{"type":"table","columns":[{"id":"a","label":"A"}],"rows":[["1"]]}}'), 'duplicate_key', 'spec');
  fails(validateSpecText('{"v":1,"nodes":[{"type":"table","columns":[{"id":"a","label":"A","id":"b"}],"rows":[["1"]]}]}'), 'duplicate_key', 'spec.nodes[0].columns[0]');
  assert.equal(validateSpecText(JSON.stringify({ v: 1, root: valid.table })).ok, true);
  assert.equal(validateSpecText(' {"v":1, "root": {"type":"table","columns":[{"id":"a","label":"A"}],"rows":[["a\\"b,{"]]}} ').ok, true, 'braces and quotes inside strings are not structure');
  fails(validateSpecText('{"v":1,'), 'bad_json', 'spec');
  fails(validateSpecText('not json'), 'bad_json');
  fails(validateSpecText('{"v":1,"root":{"type":"table","columns":[{"id":"a","label":"A"}],"rows":[["1"]],"extra":1}}'), 'unknown_key', 'spec.root');
  // the same key in two DIFFERENT objects is fine
  assert.equal(validateSpecText('{"v":1,"nodes":[{"type":"table","columns":[{"id":"a","label":"A"}],"rows":[["1"]]},{"type":"table","columns":[{"id":"a","label":"A"}],"rows":[["1"]]}]}').ok, true);
});
test('the QA stub still shows its cards after the round-2 rules (checked in the stub fixtures test above)', () => assert.ok(REASON_CODES.includes('duplicate_key') && REASON_CODES.includes('number_out_of_range')));
