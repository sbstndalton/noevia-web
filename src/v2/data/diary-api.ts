import { apiFetch, fetchStorage } from '../../api';
import { readPreview, readStatus, type ImportPreview, type StorageStatus } from '../lib/diary-storage-model';

// The Diary's own requests for v2 (parity rows E4 to E7), on the same routes with the same bodies as classic's DiaryStorageStatus,
// DiaryWorkspaceTrash, DiaryWorkspaceImport, DiaryMarkdownWorkspace, DiaryConnectors and DiaryView (extras). A failed call keeps
// the server's own sentence on the Error; the screen words it with plainError and a fixed fallback, so a code, a route or a
// status line never reaches a person. Nothing here logs file text.

/** Throws an Error carrying the server's own sentence when it sent one (plainError decides whether it reads like one). */
export async function fail(r: Response, label: string): Promise<never> {
  const body = (await r.json().catch(() => ({}))) as { error?: unknown; code?: unknown };
  const e = new Error(typeof body.error === 'string' && body.error ? body.error : `${label} (${r.status})`) as Error & { status?: number; code?: string };
  e.status = r.status;
  if (typeof body.code === 'string') e.code = body.code;
  throw e;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// ── E5 storage health and the old-Diary copy ───────────────────────────────────────────────────

/** GET /api/diary/storage-status. Anything that is not a status is a failed read. */
export async function fetchStorageStatus(): Promise<StorageStatus> {
  const r = await apiFetch('/api/diary/storage-status');
  if (!r.ok) return fail(r, 'storage status');
  const s = readStatus(await r.json().catch(() => null));
  if (!s) throw new Error('storage status unreadable');
  return s;
}

/** Where the Diary's files are kept (GET /api/integrations/storage), or null when it cannot be read. Only its kind decides the copy offer. */
export async function fetchStorageKind(): Promise<string | null> {
  try { return (await fetchStorage()).kind; } catch { return null; }
}

/** POST /api/diary/storage-import with no body: looks at the old files and answers what would be copied. Nothing is changed. */
export async function previewStorageImport(): Promise<ImportPreview> {
  const r = await apiFetch('/api/diary/storage-import', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({}) });
  if (!r.ok) return fail(r, 'import preview');
  const p = readPreview(await r.json().catch(() => null));
  if (!p) throw new Error('import preview unreadable');
  return p;
}

/** POST /api/diary/storage-import with the fingerprint of the preview that was looked at: copies and switches. */
export async function commitStorageImport(fingerprint: string): Promise<void> {
  const r = await apiFetch('/api/diary/storage-import', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ fingerprint }) });
  if (!r.ok) await fail(r, 'import');
}
