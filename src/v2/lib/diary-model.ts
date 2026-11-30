// Pure rules for writing in the Diary (parity group E: write and save, recovery). No React, no network, and no entry
// text is ever logged here. Saving uses the Diary's own file routes (POST /api/diary/file to read, PUT /api/diary/file to
// write with the version it read), the same ones classic's editor uses (src/diary-workspace.ts readFile / writeFile).
import { dateInText } from '../../shared/diary-data';

/** Where a day's entry lives in the Diary's files: the layout the Diary companion and the Markdown workspace use. */
export const entryPath = (day: string): string => `Entries/${day}.md`;

/** A day id is `YYYY-MM-DD` and a real calendar day. */
export const isDayId = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && dateInText(value) === value;

/** An entry file split into its date heading and the text a person writes. A file with no date heading keeps `heading: null`
 *  and is written back exactly as it was (nothing is added to a file the person already had). */
export interface EntryParts { heading: string | null; body: string }

/** The first line is a heading that names this day: shown by the screen as the day's title, kept out of the writing box. */
export function splitEntry(content: string | null, day: string): EntryParts {
  if (content === null) return { heading: `# ${day}`, body: '' };
  const normal = content.replace(/\r\n/g, '\n');
  const nl = normal.indexOf('\n');
  const first = nl === -1 ? normal : normal.slice(0, nl);
  if (/^#{1,2} /.test(first) && dateInText(first) === day) {
    return { heading: first, body: (nl === -1 ? '' : normal.slice(nl + 1)).replace(/^\n+/, '') };
  }
  return { heading: null, body: normal };
}

/** Puts the heading back above the text. An empty body with no heading is an empty file. */
export function composeEntry(parts: EntryParts): string {
  const body = parts.body.replace(/\r\n/g, '\n').replace(/\s+$/, '');
  if (!parts.heading) return body ? `${body}\n` : '';
  return body ? `${parts.heading}\n\n${body}\n` : `${parts.heading}\n`;
}

/** What the month reader shows for a day: the day's own heading line is its title, so it is not repeated in the text. */
export function dayBody(text: string, day: string): string {
  return splitEntry(text, day).body.replace(/\s+$/, '');
}

/** True when the writing box differs from what was loaded (trailing space and line endings do not count). */
export function isEntryDirty(saved: string, current: string): boolean {
  const tidy = (s: string) => s.replace(/\r\n/g, '\n').replace(/\s+$/, '');
  return tidy(saved) !== tidy(current);
}

// ── Errors ────────────────────────────────────────────────────────────────────────────────────

export type SaveFailure =
  | { kind: 'conflict'; message: string }
  | { kind: 'unsure'; message: string }
  | { kind: 'failed'; message: string };

interface Coded { status?: unknown; code?: unknown; retryAfter?: unknown; write?: unknown; saved?: unknown; message?: unknown }

/** Words for a failed save, in plain language. `conflict` means the day changed somewhere else since it was opened;
 *  `unsure` means the Diary could not say whether the change landed (a timeout while storage was down), so the text must
 *  not be treated as lost or as saved; `failed` means nothing was written. Mirrors src/diary-errors.ts diaryErrorText. */
export function saveFailure(e: unknown): SaveFailure {
  const c = (e && typeof e === 'object' ? e : {}) as Coded;
  if (c.status === 409) return { kind: 'conflict', message: 'This day was changed somewhere else since you opened it. Your text is still here and nothing was replaced.' };
  if (c.code === 'diaryUnavailable') {
    if (c.saved === false || c.write === false) return { kind: 'failed', message: 'The Diary could not be reached. Nothing was saved, and your text is still here. Try again in a moment.' };
    return { kind: 'unsure', message: 'The Diary is not answering, so your last change may not have been saved. Your text is still here. Reload this day to check what is saved before you save again.' };
  }
  if (c.code === 'storageLoginRejected') return { kind: 'failed', message: 'The Diary storage did not accept its saved sign-in, so nothing was saved. Your text is still here. Check the storage sign-in in Settings, then save again.' };
  if (c.code === 'storageThrottled') {
    const wait = typeof c.retryAfter === 'number' && c.retryAfter > 0 ? ` Try again in about ${c.retryAfter >= 120 ? `${Math.ceil(c.retryAfter / 60)} minutes` : `${Math.ceil(c.retryAfter)} seconds`}.` : ' Wait a little, then try again.';
    return { kind: 'failed', message: `The storage server is limiting sign-in attempts, so nothing was saved. Your text is still here.${wait}` };
  }
  const m = typeof c.message === 'string' ? c.message.trim() : '';
  const readable = m && m.length <= 160 && !/\/api\/|^stub:|^HTTP \d|^\w*Error:|\bat \S+:\d+/.test(m);
  if (readable && c.status !== undefined) return { kind: 'failed', message: `${/[.!?]$/.test(m) ? m : `${m}.`} Your text is still here.` };
  return { kind: 'failed', message: 'Could not save this entry. Your text is still here. Try again.' };
}

// ── Draft kept across a reload ─────────────────────────────────────────────────────────────────

/** An unsaved entry kept in this tab (sessionStorage), so a reload or a failed save does not lose it. It holds the text
 *  and the file version the text was based on, so a later save still notices if the day changed in between. It is removed
 *  the moment the entry is saved or discarded, and it goes when the tab closes. */
export interface Draft { text: string; version: string | null }

export const draftKey = (userId: string, day: string): string => `noevia.v2.diary.draft:${userId}:${day}`;

export function readDraft(store: Pick<Storage, 'getItem'>, userId: string, day: string): Draft | null {
  try {
    const raw = store.getItem(draftKey(userId, day));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Draft>;
    if (typeof v.text !== 'string' || !v.text.trim()) return null;
    return { text: v.text, version: typeof v.version === 'string' ? v.version : null };
  } catch { return null; }
}

/** Never throws: a browser with storage turned off simply keeps no draft. */
export function writeDraft(store: Pick<Storage, 'setItem' | 'removeItem'>, userId: string, day: string, draft: Draft | null): void {
  try {
    if (draft && draft.text.trim()) store.setItem(draftKey(userId, day), JSON.stringify(draft));
    else store.removeItem(draftKey(userId, day));
  } catch { /* storage full or off: the text is still in the box */ }
}

/** The days that have an unsaved draft kept in this tab for this account, newest first. */
export function listDraftDays(store: Pick<Storage, 'getItem' | 'key' | 'length'>, userId: string): string[] {
  const prefix = draftKey(userId, '');
  const days: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(prefix)) {
        const day = k.slice(prefix.length);
        if (isDayId(day) && readDraft(store, userId, day)) days.push(day);
      }
    }
  } catch { return []; }
  return days.sort((a, b) => b.localeCompare(a));
}

/** The title over the writing box: "Today, Saturday 29 November" or "Friday 28 November 2026". */
export function dayTitle(day: string, today: string, locale?: string): string {
  const d = new Date(`${day}T12:00:00`);
  if (Number.isNaN(d.valueOf())) return day;
  if (day === today) return `Today, ${d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}`;
  return d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
