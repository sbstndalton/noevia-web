import { apiFetch, fetchStorage } from '../../api';
import { diaryRequest } from '../../diary-workspace';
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

// ── E6 Trash, export and ZIP import (the app-managed Diary) ────────────────────────────────────

export interface TrashRecord { id: string; path: string; version: string; state: 'trashed' | 'restored'; trashedAt: number }
export interface TrashPage { records: TrashRecord[]; next: string | null }

const validRecord = (r: unknown): r is TrashRecord => {
  const v = r as TrashRecord | null;
  return !!v && typeof v === 'object' && typeof v.id === 'string' && typeof v.path === 'string' && (v.state === 'trashed' || v.state === 'restored');
};

/** Runs a Diary request that can be slow, and says so in a fixed sentence when it is stopped after 65 seconds. */
async function slow<T>(path: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 65000);
  try { return await diaryRequest<T>(path, body, 'POST', controller.signal); }
  catch (e) { if (controller.signal.aborted) throw new Error('The answer took too long. Reload the Trash to check whether it went through.'); throw e; }
  finally { window.clearTimeout(timer); }
}

/** GET /api/diary/workspace-trash[?after=]: the Trash records, a page at a time. */
export async function listTrash(after = ''): Promise<TrashPage> {
  const page = await slow<TrashPage>(`workspace-trash${after ? `?after=${encodeURIComponent(after)}` : ''}`);
  if (!page || !Array.isArray(page.records) || !page.records.every(validRecord)) throw new Error('trash list unreadable');
  return { records: page.records, next: typeof page.next === 'string' ? page.next : null };
}

/** POST /api/diary/workspace-trash {action:'trash'}: moves the saved file at `path` (read at `version`) to Trash. `id` makes a retry safe. */
export async function trashFile(a: { id: string; path: string; version: string }): Promise<TrashRecord> {
  const r = await slow<TrashRecord>('workspace-trash', { action: 'trash', id: a.id, path: a.path, version: a.version });
  if (!validRecord(r) || r.id !== a.id || r.state !== 'trashed') throw new Error('trash answer unreadable');
  return r;
}

/** POST /api/diary/workspace-trash {action:'restore'}: puts a trashed file back at its original path, if nothing is there. */
export async function restoreFile(id: string): Promise<TrashRecord> {
  const r = await slow<TrashRecord>('workspace-trash', { action: 'restore', id });
  if (!validRecord(r) || r.id !== id || r.state !== 'restored') throw new Error('restore answer unreadable');
  return r;
}

/** GET /api/diary/workspace-export: the whole Diary as a ZIP (a Blob). Stops after five minutes. */
export async function exportWorkspace(): Promise<Blob> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 300000);
  try {
    const r = await apiFetch('/api/diary/workspace-export', { signal: controller.signal });
    if (!r.ok) return await fail(r, 'export');
    if (!r.headers.get('content-type')?.startsWith('application/zip')) throw new Error('export unreadable');
    return await r.blob();
  } catch (e) {
    if (controller.signal.aborted) throw new Error('The export took too long. Try again when storage is available.');
    throw e;
  } finally { window.clearTimeout(timer); }
}

export interface ZipPreview { alreadyApplied?: boolean; fingerprint: string; destination: string; fileCount: number; bytes: number; files: string[]; directories: string[]; conflicts: string[]; duplicates: string[] }
export interface ZipResult { fileCount: number; destination: string; alreadyApplied?: boolean }
export const MAX_ZIP_BYTES = 32 * 1024 * 1024;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** POST /api/diary/workspace-import?action=preview: uploads the ZIP and answers what it would add, into a new folder under Imports. Nothing is added. */
export async function previewZip(file: File, name: string): Promise<ZipPreview | ZipResult> {
  const v = await sendZip(file, new URLSearchParams({ action: 'preview', name }));
  if (v.alreadyApplied) return { fileCount: Number(v.fileCount) || 0, destination: String(v.destination ?? ''), alreadyApplied: true };
  if (typeof v.fingerprint !== 'string' || typeof v.destination !== 'string') throw new Error('import preview unreadable');
  return { fingerprint: v.fingerprint, destination: v.destination, fileCount: Number(v.fileCount) || 0, bytes: Number(v.bytes) || 0, files: strings(v.files), directories: strings(v.directories), conflicts: strings(v.conflicts), duplicates: strings(v.duplicates) };
}

/** POST /api/diary/workspace-import?action=apply with the fingerprint of the preview that was looked at. */
export async function applyZip(file: File, name: string, fingerprint: string): Promise<ZipResult> {
  const v = await sendZip(file, new URLSearchParams({ action: 'apply', name, fingerprint }));
  return { fileCount: Number(v.fileCount) || 0, destination: String(v.destination ?? '') };
}

async function sendZip(file: File, params: URLSearchParams): Promise<Record<string, unknown>> {
  if (file.size > MAX_ZIP_BYTES) throw new Error('Choose a ZIP up to 32 MB. Larger archives need the administrator to restore them.');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 120000);
  try {
    const r = await apiFetch(`/api/diary/workspace-import?${params}`, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file, signal: controller.signal });
    if (!r.ok) return await fail(r, 'import');
    return ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  } catch (e) {
    if (controller.signal.aborted) throw new Error('The answer took too long. Try the same file and folder name again to check whether the import finished.');
    throw e;
  } finally { window.clearTimeout(timer); }
}
