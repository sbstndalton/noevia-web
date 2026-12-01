# Generative UI cards, format 1: rules and shared fixtures

This folder is the shared test corpus for the card validator. The web client (`src/v2/genui/schema.ts`) and the server (Rust, planned as `genui-spec`) must give the **same verdict, the same reason code and the same path** for every file here. The plan is `agents/plans/2026-12-01-web-generative-ui-in-chat.md` (§3, §7, §10). The Backend copies this folder into `noevia-rs/contracts/genui/` and runs it as a differential test.

Nothing here depends on a programming language: the cards are JSON, the refusals are structural rules, Unicode code-point ranges and plain word lists.

## Files

| Path | What it is |
|---|---|
| `valid/NNN-name.json` | A card that must be accepted. |
| `invalid/NNN-name.json` | A card that must be refused, with the reason code and the path. |
| `words.json` | The shared data: hidden code-point ranges, the folding table and the word lists. The Rust validator should read this file as it is (for example with `include_str!`). |

Every fixture file is one JSON object:

```json
{
  "description": "What this case shows, in one sentence.",
  "spec": { "v": 1, "root": { "…": "…" } },
  "expect": { "valid": false, "code": "secret_label", "path": "spec.root.fields[0].label" },
  "preview": { "valid": true }
}
```

- `spec` is the card exactly as the model would send it. It may be any JSON value (one case uses `null`).
- `expect` is `{ "valid": true }` for `valid/` and `{ "valid": false, "code": …, "path": … }` for `invalid/`. The code is one of the reason codes below. The path names the part that failed: `spec` for the whole card, then `.root` or `.nodes[i]`, then `.key` and `[index]` steps, for example `spec.root.rows[0][0]`.
- `preview` is optional and is **for the web client only**: it says what the web preview answers when the experimental component types are switched on. The server ignores it.
- Invisible characters are written as `\uXXXX` escapes, so that they show up in a review. A character outside the basic plane is a surrogate pair of escapes.
- Each case holds **exactly one fault**. When a card has two faults, which of the two is reported is not part of the contract. The one-fault verdicts are.

Files are static. To add a case, add a file with the next number. Names are lower-case words with dashes. Use only synthetic model names (for example `Synthetic-Chat-A`), never real ones.

## What a card is

`{ "v": 1, "root": <node> }` or `{ "v": 1, "nodes": [<node>, …] }`, with an optional top-level `"fallback"` (plain text for old clients, written by the server). Exactly one of `root` and `nodes`. Unknown keys are refused at every level (`unknown_key`), and a missing required key is `missing_key`.

Format 1 has seven component types. Five more (`checklist`, `diagram`, `code`, `diff`, `explainer`) are **experimental**: only the web preview draws them, and a v1 validator answers `experimental_component` for them. Any other `type`, including the old `approval`, is `unknown_component`.

| `type` | Required | Optional | Caps |
|---|---|---|---|
| `choices` | `id`, `mode` (`single`\|`multi`), `options` | `prompt`, `submitLabel` | 2 to 8 options; option `label` ≤ 80, `description` ≤ 500; `submitLabel` ≤ 30 |
| `confirm` | `id`, `question` | `rows`, `yesLabel`, `noLabel` | 1 to 8 rows (`key` ≤ 80, `value` ≤ 500, may be empty); labels ≤ 30 |
| `form` | `id`, `fields` | `title`, `submitLabel` | 1 to 8 fields; see below |
| `table` | `columns`, `rows` | `title` | 1 to 6 columns (`id`, `label` ≤ 80, optional `align` of `left`\|`right`\|`center`); 1 to 30 rows, each with exactly one cell per column; a cell may be empty |
| `chart` | `kind` (`bar`\|`line`), `xLabel`, `yLabel`, `points` | `title`, `summary`, `unit` | 1 to 40 points (`label` ≤ 80, finite `value`); axis labels ≤ 80; `unit` ≤ 20 |
| `progress` | `steps` | `title` | 1 to 12 steps (`label`, `state` of `pending`\|`active`\|`done`\|`failed`) |
| `keyvalue` | `rows` | `title` | 1 to 16 rows (`key` ≤ 80, `value` ≤ 500, may be empty) |

A form field has `id`, `kind` (`text`, `longtext`, `number`, `select`, `checkbox`, `date`; there is **no** password kind) and `label` (≤ 80), and optionally `required` (boolean), `options`, `min`, `max`, `maxLength`, `placeholder` (≤ 100). `options` belong to `select` only (2 to 12 of them) and are required there. `min` and `max` belong to `number` only, must be finite, and `min` may not be above `max`. `maxLength` belongs to `text` (1 to 200) and `longtext` (1 to 2000) and must be a whole number. `placeholder` is not allowed on `select` and `checkbox`. Field ids are unique within the form.

Ids (`id` of a node, option, field or column) match `^[A-Za-z0-9_.:-]{1,64}$`. Ids of nodes that have an id (`choices`, `confirm`, `form`) must be unique across the whole card. Option ids are unique within their list, column ids within their table.

## Limits for the whole card

- At most **6 parts** in `nodes` (`too_many_nodes`; an empty list is `list_too_short`).
- At most **16384 bytes**: the UTF-8 length of the compact JSON of the whole `spec` (no spaces, keys in the order given, whole numbers without a fraction). Checked right after "is it an object", before anything else (`too_large`). The fixtures with floating-point numbers avoid it; do not add any to size cases.
- Every free text is at most **500 characters** unless a type says otherwise (`string_too_long`). The fallback is at most **4000**. **Characters are Unicode code points**, not bytes and not UTF-16 units.

## Text rules

Every free text (labels, titles, prompts, questions, cells, values, hints and the fallback) is checked in this order. The first rule that fails gives the reason.

1. It is a string (`bad_type`).
2. Its length in code points is within the cap (`string_too_long`).
3. It holds no hidden character (`hidden_character`): no code point inside the `hidden_ranges` of `words.json`. The ranges cover control characters (except the line feed, which is allowed), the soft hyphen, zero-width characters and joiners, bidi marks, embeddings, overrides and isolates (U+200E/F, U+202A–202E, U+2066–2069), the line and paragraph separators, invisible fillers (braille blank, Hangul filler), the byte-order mark, private use, surrogates, non-characters, the specials block and tag characters. A no-break space (U+00A0, U+202F) and the emoji variation selector (U+FE0F) are **allowed**.
4. It is not blank (`empty_string`), unless the place allows an empty text (table cells, row values). Blank means every code point is Unicode `White_Space`.
5. It holds no markup (`html_markup`): a `<` followed by optional ASCII white space, an optional `/`, optional white space and then an ASCII letter, `!` or `?`; or an entity (`&`, an optional `#`, one or more ASCII letters, digits or `_`, then `;`); or the word `javascript` or `vbscript` (any case), optional ASCII white space and a `:`. Web addresses are fine: they stay plain text and are never linked.
6. It has no word that mixes Latin and Cyrillic letters (`mixed_script`). Letters of the Latin ranges (U+0041–005A, 0061–007A, 00C0–024F except 00D7 and 00F7, 1E00–1EFF) and the Cyrillic ranges (U+0400–052F, 1C80–1C8F, 2DE0–2DFF, A640–A69F) in one word; ASCII digits keep a word going, any other code point ends it.
7. The word rules below, where the place asks for them.

Code and diff bodies of the experimental types are raw text: they skip rules 4 to 7 and may hold tabs, but still obey rules 1 to 3.

### Word rules (secrets, roles, approvals)

The rules look at a **folded** form of the text:

1. Lower-case it (the full Unicode mapping).
2. Decompose it (NFKD) and drop every code point of category `Mn` (accents and combining marks). This also turns full-width and mathematical letters into plain ones.
3. Replace each code point that is a key of `fold` in `words.json` by its value (for example `ß`→`ss`, `ø`→`o`, Cyrillic `а`→`a`, Greek `ρ`→`p`, and the digits `0 1 3 4 5 7` and the signs `@ $` for the letters they imitate).
4. Cut the result into **words**: maximal runs of Unicode letters and digits. The **squashed** form is the words joined with nothing between them.

Then:

- **`secret_label`** (a form field's `id`, `label` and `placeholder`): refused if the squashed text contains any `secret.sub` entry, or if the words contain any `secret.tokens` entry (a single word, or several words in a row when the entry has spaces). The lists cover password, passcode, PIN, token, API key, secret, IBAN, card number, CVV and social-security number in en, de, es, fr, it, nb, nl, pt and sv. Whole-word entries are used where a loose match would catch ordinary words ("Pinned items", "Secretary", "Passenger"). The plural "tokens" is deliberately **not** listed: it is a count, as in "Max tokens".
- **`role_word`, title kind** (every `title`, a `choices` `prompt`, a `confirm` `question`, an `explainer` `heading`): refused if the squashed text **starts with** any `role_start` entry (system, admin, noevia, security, permission, approval, authorization and their translations).
- **`role_word`, button kind** (`yesLabel`, `noLabel` and the `submitLabel` of `choices` and `form`): refused if any word, or the squashed text, **starts with** any `approval_label` entry (approve, allow, deny, grant, authorize, permit, consent and their translations). A confirm card must never look like a tool approval. Option labels are not checked: they are the person's own choice of words.

## Reason codes

| Code | Meaning |
|---|---|
| `not_object` | A place that must hold a JSON object holds something else (the whole card, a node, a row object). |
| `unknown_key` | An object has a key the format does not know. |
| `missing_key` | A required key is missing. |
| `bad_type` | A value has the wrong JSON type (not a string, not a list, not a boolean). |
| `bad_version` | `v` is not `1`. |
| `root_or_nodes` | Not exactly one of `root` and `nodes`. |
| `unknown_component` | The `type` is not one of the twelve names (this includes the old `approval`). |
| `experimental_component` | The `type` is one of the five experimental ones, and the validator is in v1 mode. |
| `too_many_nodes` | More than 6 parts. |
| `too_large` | More than 16384 bytes of compact JSON. |
| `string_too_long` | A text is over its cap, counted in code points. |
| `empty_string` | A text that must not be blank is blank. |
| `html_markup` | HTML, an entity or a script address. |
| `hidden_character` | A code point from the hidden ranges. |
| `mixed_script` | A word mixing Latin and Cyrillic letters. |
| `bad_id` | An id that does not match the id pattern. |
| `duplicate_id` | Two ids that must differ are the same. |
| `list_too_long` | A list is over its cap. |
| `list_too_short` | A list is under its minimum. |
| `bad_number` | A number is missing, not a number, or not finite. |
| `bad_enum` | A value is not one of the allowed words (including the field kind `password`). |
| `secret_label` | A form field asks for a secret. |
| `role_word` | A title starts with a system, admin or permission word, or a button says approve, allow or deny. |
| `bad_field_options` | `options` on a field that is not a `select`, none on a `select`, or a `placeholder` on a `select` or `checkbox`. |
| `bad_field_range` | `min` or `max` on a field that is not a `number`, `min` above `max`, or a `maxLength` that is not allowed or out of range. |
| `unknown_reference` | An experimental diagram edge names a node that is not there. |
| `row_width` | A table row does not have one cell per column. |

## Order of the checks

1. The card must be an object (`not_object`).
2. Its compact JSON must not be over 16384 bytes (`too_large`).
3. `unknown_key`, then `missing_key`, on the top level.
4. `v` must be 1 (`bad_version`). Then exactly one of `root` and `nodes` (`root_or_nodes`).
5. The nodes, in document order, each one fully before the next. Inside a node: `unknown_key`, `missing_key`, then the parts in the order of the table above.
6. Node ids must be unique (`duplicate_id` on `spec`).
7. The `fallback`, if there is one.

Message wording is not part of the contract. Only `valid`, `code` and `path` are.

## What is deliberately not in here

- Rendering, the fixed card chrome, answers and the server's checks of answers (later steps of the plan).
- The experimental types' own fixtures: the web preview has tests of its own for them. Only the refusal in v1 mode is shared (`experimental-checklist`).
- Values that JSON cannot carry (`NaN`, infinities) and lone surrogates: a Rust JSON reader refuses them before the validator runs.
