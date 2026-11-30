// Pure rules for the Diary's storage health and the "copy my old Diary into Noevia" offer (parity row E5). No React and no
// network. Classic's rules (src/components/DiaryStorageStatus.tsx, src/diary-storage-poll.ts) are followed: the status read
// is GET /api/diary/storage-status, the import is POST /api/diary/storage-import (first without a body to look, then with the
// fingerprint it returned to copy), and the offer is only for an old Diary kept on the server's own disk.

export type Backup = 'not_configured' | 'pending' | 'failed' | 'complete';
export interface StorageStatus { mode: 'managed' | 'legacy'; backup: Backup; lastBackedUp: number | null; error?: string }

/** A status read that answers slower than this is called slow. */
export const SLOW_MS = 3000;

/** The status the server sent, or null when it does not look like one (a bad answer counts as "could not check"). */
export function readStatus(value: unknown): StorageStatus | null {
  const v = (value && typeof value === 'object' ? value : null) as Record<string, unknown> | null;
  if (!v || (v.mode !== 'managed' && v.mode !== 'legacy')) return null;
  const backup: Backup = v.backup === 'pending' || v.backup === 'failed' || v.backup === 'complete' ? v.backup : 'not_configured';
  return { mode: v.mode, backup, lastBackedUp: typeof v.lastBackedUp === 'number' && v.lastBackedUp > 0 ? v.lastBackedUp : null, error: typeof v.error === 'string' ? v.error : undefined };
}

export type Health =
  | { state: 'checking' }
  | { state: 'ok'; status: StorageStatus }
  | { state: 'slow'; status: StorageStatus }
  | { state: 'down' };

/** Names the health from one read: no status means the read failed; a read that took too long is slow. */
export function healthOf(status: StorageStatus | null, ms: number): Health {
  if (!status) return { state: 'down' };
  return ms > SLOW_MS ? { state: 'slow', status } : { state: 'ok', status };
}

export interface Notice { tone: 'warn' | 'danger'; title: string; body: string; hint: string }

/** What the banner over the Diary says, or null when there is nothing to warn about. Plain words; no route names, no codes. */
export function storageNotice(h: Health): Notice | null {
  if (h.state === 'down') {
    return {
      tone: 'danger',
      title: 'Your Diary storage is not answering',
      body: 'Noevia could not check where your Diary is saved, so a save may not go through right now. Text you are writing stays in the box and is also kept in this tab.',
      hint: 'Check your saved files before you save an entry again, so nothing is saved twice. If it keeps happening, check the storage under Settings, then try again.',
    };
  }
  if (h.state === 'slow') {
    return {
      tone: 'warn',
      title: 'Your Diary storage is answering slowly',
      body: 'Saving and opening days may take longer than usual. Your writing stays in the box until it is saved.',
      hint: 'Give it a moment before you save again. If it stays slow, check the storage under Settings.',
    };
  }
  if (h.state === 'ok' && h.status.mode === 'managed' && h.status.backup === 'failed') {
    return {
      tone: 'warn',
      title: 'The backup of your Diary is not working',
      body: 'Everything you save is kept in Noevia, and it keeps trying the backup by itself. Your Diary is safe in Noevia, but the second copy is behind.',
      hint: 'If this stays for a day, check the backup storage under Settings.',
    };
  }
  return null;
}

/** One line about the backup, for the storage card. */
export function backupLine(s: StorageStatus): string {
  if (s.backup === 'pending') return 'A backup is waiting to start. It begins after a few quiet seconds.';
  if (s.backup === 'failed') return 'The last backup did not work. Your saved changes are kept in Noevia and it tries again by itself.';
  if (s.backup === 'complete') return 'Every saved change is backed up.';
  return 'No backup storage is connected.';
}

/** The old-Diary copy is offered only while the Diary still uses its original storage AND that storage is the server's own disk. A Diary
 *  that already lives on connected Nextcloud, WebDAV or S3 storage is never offered a copy (classic #1443). */
export function showsImportOffer(mode: StorageStatus['mode'] | null | undefined, kind: string | null | undefined): boolean {
  return mode === 'legacy' && kind === 'local';
}

export interface ImportPreview { fingerprint: string; fileCount: number; bytes: number; files: { path: string; bytes: number }[] }

/** The preview as the server sent it, or null when it does not look like one. */
export function readPreview(value: unknown): ImportPreview | null {
  const v = (value && typeof value === 'object' ? value : null) as Record<string, unknown> | null;
  if (!v || typeof v.fingerprint !== 'string' || !v.fingerprint || typeof v.fileCount !== 'number' || typeof v.bytes !== 'number' || !Array.isArray(v.files)) return null;
  const files = v.files.flatMap((f) => {
    const r = (f && typeof f === 'object' ? f : null) as Record<string, unknown> | null;
    return r && typeof r.path === 'string' ? [{ path: r.path, bytes: typeof r.bytes === 'number' ? r.bytes : 0 }] : [];
  });
  return { fingerprint: v.fingerprint, fileCount: v.fileCount, bytes: v.bytes, files };
}

export const plural = (n: number, one: string, other: string): string => `${n} ${n === 1 ? one : other}`;

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** What the confirm box says before anything is copied: the consequence in plain words. */
export function importConsequence(p: ImportPreview): string {
  return `${plural(p.fileCount, 'file', 'files')} (${sizeText(p.bytes)}) will be copied into Noevia, and from then on new entries are saved in Noevia’s own storage, with backups in a separate folder. Your original files are not changed or deleted. Close other Diary tabs and pause outside editing first; the files are checked again just before the switch.`;
}
