'use strict';
// web#326: tool cards in a reply show plain sentence-case labels in the active interface language
// (no vendor names, no snake_case ids), unknown/third-party tools fall back to a readable form of
// the id, and the raw tool id remains available in the title attribute and expanded card.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, withDom } = require('./v2-dom-harness.cjs');
const { catalogue, LOCALES } = require('./i18n-catalogue.cjs');

let server;
test.before(async () => { server = await startServer(); });
test.after(async () => { await server.close(); });

const CARDS = 'ul[aria-label="Tools used"]';

test('toolCallLabel: every known tool has a plain, vendor-free label in all 9 locales, and unknown tools fall back cleanly', async () => {
  const { TOOL_LABEL_IDS, toolCallLabel, humanizeToolId } = await server.ssrLoadModule('/src/shared/toolbox-copy.ts');
  assert.ok(TOOL_LABEL_IDS.length >= 30, 'known tools are catalogued');
  for (const loc of LOCALES) {
    const cat = catalogue(loc);
    for (const id of TOOL_LABEL_IDS) {
      const val = cat[`tool.label.${id}`];
      assert.equal(typeof val === 'string' && val.trim().length > 0, true, `${loc} translates tool.label.${id}`);
      assert.equal(/tavily|nextcloud/i.test(val), false, `${loc} tool.label.${id} avoids vendor names: ${val}`);
      assert.equal(val.includes('_'), false, `${loc} tool.label.${id} has no snake_case: ${val}`);
    }
  }

  const tFor = (loc) => {
    const cat = catalogue(loc);
    return (k) => cat[k] ?? k;
  };
  const en = tFor('en-GB');
  assert.equal(toolCallLabel(en, 'tavily_search'), 'Web search');
  assert.equal(toolCallLabel(en, 'wikipedia_search'), 'Wikipedia search');
  assert.equal(toolCallLabel(en, 'diary_read_month'), 'Read diary month');

  const de = tFor('de-DE');
  assert.equal(toolCallLabel(de, 'tavily_search'), 'Websuche');
  assert.equal(toolCallLabel(de, 'wikipedia_search'), 'Wikipedia-Suche');
  assert.equal(toolCallLabel(de, 'diary_read_month'), 'Tagebuchmonat lesen');

  assert.equal(toolCallLabel(en, 'acme_lookup_customer'), 'Acme lookup customer');
  assert.equal(humanizeToolId('fetch-release-notes'), 'Fetch release notes');
  assert.equal(humanizeToolId('parse_JSON_data'), 'Parse JSON data');
});

test('web#326: Chat tool cards render plain labels, keep raw ids in title and expanded content', async () => {
  await withDom(server, { role: 'member' }, async (d) => {
    const { ToolCalls } = await d.ssr('/src/v2/surfaces/Chat.tsx');
    await d.mount(d.React.createElement(ToolCalls, {
      calls: [
        { name: 'tavily_search', args: '{"query":"node"}', result: 'ok', status: 'done', public: true },
        { name: 'wikipedia_search', args: '{"q":"Node"}', result: 'ok', status: 'done', public: true },
        { name: 'diary_read_month', args: '{"month":"2026-12"}', result: 'ok', status: 'done' },
        { name: 'acme_lookup_customer', args: '{"id":42}', result: 'ok', status: 'done' },
      ],
    }));

    const triggers = d.qa(`${CARDS} button[aria-expanded="false"]`);
    assert.equal(triggers.length, 4);
    const headerTexts = triggers.map((b) => b.querySelector('span[title]').textContent);
    assert.deepEqual(headerTexts, ['Web search', 'Wikipedia search', 'Read diary month', 'Acme lookup customer']);
    assert.deepEqual(
      triggers.map((b) => b.querySelector('span[title]').getAttribute('title')),
      ['tavily_search', 'wikipedia_search', 'diary_read_month', 'acme_lookup_customer'],
    );
    assert.equal(d.text().includes('tavily_search'), false, 'raw vendor id is not shown while collapsed');

    for (const b of triggers) await d.click(b);
    await d.waitFor(() => d.qa(`${CARDS} [data-tool-id]`).length === 4, { what: 'expanded tool ids' });
    assert.deepEqual(
      d.qa(`${CARDS} [data-tool-id]`).map((el) => el.textContent),
      ['tavily_search', 'wikipedia_search', 'diary_read_month', 'acme_lookup_customer'],
    );
  });
});
