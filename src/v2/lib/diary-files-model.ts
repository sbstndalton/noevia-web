// Pure rules for the Diary's Markdown files (parity row E6). No React and no network; no file text is ever logged here.
// The file routes and the rules for a path are classic's (src/diary-workspace.ts, src/components/DiaryMarkdownWorkspace.tsx):
// a file is saved with the version it was read at, a stale version is a 409 and nothing is replaced.
import { wikiLinkCandidates } from '../../shared/diary-markdown';
import { localGraph } from '../../shared/diary-local-graph';
import type { SaveFailure } from './diary-model';

export interface FileRow { path: string; name: string; isDir: boolean }

/** Folders first, then names, ignoring case: how a folder listing reads. */
export function sortRows(rows: readonly FileRow[]): FileRow[] {
  return [...rows].sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** The folder a path sits in: `Notes/Ideas.md` → `Notes`, `Ideas.md` → ``. */
export const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/');
export const nameOf = (path: string): string => path.split('/').pop() || path;
export const titleOf = (path: string): string => nameOf(path).replace(/\.md$/i, '');

export type PathCheck = { ok: true; path: string } | { ok: false; message: string };

/**
 * A typed name becomes a path inside `folder`. A name that ends without `.md` gets it. The rules are the ones the Diary's own
 * file routes and classic's save apply: no empty parts, nothing that starts with a dot, no backslash or control character,
 * at most 500 characters, Markdown files only. The message says what to change, in plain words.
 */
export function checkNewPath(folder: string, typed: string): PathCheck {
  let name = typed.trim().replace(/^\/+/, '');
  if (!name) return { ok: false, message: 'Type a name for the file.' };
  if (!/\.md$/i.test(name)) name += '.md';
  const path = folder && !typed.trim().startsWith('/') ? `${folder}/${name}` : name;
  if (path.length > 500) return { ok: false, message: 'That name is too long. Use a shorter one.' };
  if (/[\u0000-\u001f]/.test(path) || path.includes('\\')) return { ok: false, message: 'Use letters, numbers and spaces; slashes separate folders, and backslashes are not allowed.' };
  const parts = path.split('/');
  if (parts.some((p) => !p || p.replace(/\.md$/i, '') === '')) return { ok: false, message: 'Every folder and file needs a name.' };
  if (parts.some((p) => p.startsWith('.'))) return { ok: false, message: 'A name cannot start with a dot.' };
  return { ok: true, path };
}

/** What a brand-new file starts with: its title, so the file is never a blank page of nothing. */
export const newFileText = (path: string): string => `# ${titleOf(path)}\n\n`;

/** True when the box differs from what was saved (trailing space and line endings do not count). */
export function isFileDirty(saved: string | null, current: string): boolean {
  const tidy = (s: string) => s.replace(/\r\n/g, '\n').replace(/\s+$/, '');
  return tidy(saved ?? '') !== tidy(current) || (saved === null && current.trim() !== '');
}

/** The day editor's failure words, said about a file instead of a day (the rules and the three kinds are the same). */
export function fileSaveFailure(f: SaveFailure): SaveFailure {
  return { kind: f.kind, message: f.message.replace(/\b([Tt])his day\b/g, (_m, t: string) => `${t}his file`).replace(/\b([Tt])his entry\b/g, (_m, t: string) => `${t}his file`) };
}

// ── What a move or rename does ────────────────────────────────────────────────────────────────

/**
 * The Diary's file routes have no "rename", only write and (in Noevia's own storage) Trash. So a rename is two steps in a safe
 * order: write the file at the new path, then move the old one to Trash. If the second step fails, nothing is lost: the copy
 * exists and so does the original. This is the sentence the confirm shows before anything happens.
 */
export function moveConsequence(from: string, to: string): string {
  return `“${from}” is copied to “${to}”, and the old file goes to Trash, where you can restore it. Notes that link to the old name keep pointing at it and are not changed.`;
}

export const MOVE_HALF_DONE = 'The file was copied to its new place, but the old one could not be moved to Trash. Both exist now. Open the Trash section or delete the old file yourself.';

// ── Unsaved text kept in this tab ─────────────────────────────────────────────────────────────

export interface FileDraft { text: string; version: string | null }
export const fileDraftKey = (userId: string, path: string): string => `noevia.v2.diary.filedraft:${userId}:${path}`;

export function readFileDraft(store: Pick<Storage, 'getItem'>, userId: string, path: string): FileDraft | null {
  try {
    const raw = store.getItem(fileDraftKey(userId, path));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<FileDraft>;
    if (typeof v.text !== 'string') return null;
    return { text: v.text, version: typeof v.version === 'string' ? v.version : null };
  } catch { return null; }
}

/** Never throws: a browser with storage turned off keeps no draft and the text stays in the box. */
export function writeFileDraft(store: Pick<Storage, 'setItem' | 'removeItem'>, userId: string, path: string, draft: FileDraft | null): void {
  try {
    if (draft) store.setItem(fileDraftKey(userId, path), JSON.stringify(draft));
    else store.removeItem(fileDraftKey(userId, path));
  } catch { /* storage full or off */ }
}

/** The paths with unsaved text kept in this tab for this account. */
export function listFileDraftPaths(store: Pick<Storage, 'getItem' | 'key' | 'length'>, userId: string): string[] {
  const prefix = fileDraftKey(userId, '');
  const out: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(prefix)) { const p = k.slice(prefix.length); if (readFileDraft(store, userId, p)) out.push(p); }
    }
  } catch { return []; }
  return out.sort();
}

// ── Links between notes ───────────────────────────────────────────────────────────────────────

export interface LinkedNotes { both: string[]; out: string[]; in: string[]; hidden: number }

/**
 * The notes one hop from the open one, as lists (classic draws these as a small picture; v2 keeps just the lists, which read
 * the same on a phone). Links out come from the text on screen, links in from the bounded backlink scan. It reuses classic's pure
 * `localGraph`, so both agree on which notes count.
 */
export function linkedNotes(opts: { path: string; text: string; backlinks: string[] }): LinkedNotes {
  const g = localGraph({ path: opts.path, text: opts.text, root: '', backlinks: opts.backlinks });
  const pick = (r: string) => g.nodes.filter((n) => n.relation === r).map((n) => n.id);
  return { both: pick('both'), out: pick('out'), in: pick('in'), hidden: g.hidden };
}

/** The file a `[[link]]` opens: the first placement that is among the files already known, else (while still listing) the first guess. */
export function resolveWikiLink(opts: { from: string; target: string; known: ReadonlySet<string>; listing: boolean }): string | undefined {
  if (!opts.target) return undefined;
  const candidates = wikiLinkCandidates(opts.from, '', opts.target);
  return candidates.find((c) => opts.known.has(c)) ?? (opts.listing ? candidates[0] : undefined);
}
