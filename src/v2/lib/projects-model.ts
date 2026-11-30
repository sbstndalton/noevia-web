// Pure rules for the v2 Projects screen (parity group "Projects", docs/qa/v2-parity-matrix-2026-11-29.md D1, D3 to D7).
// Plain TypeScript with no React, so tests/client/v2-projects.test.cjs loads it directly. Limits and wording of the
// server's answers come from the same modules classic uses (sources.ts, project-files.ts, source-status.ts,
// folder-import.ts); this file only turns them into plain words for a person who is not an expert.
import type { Project, ProjectFile } from '../../shared/types';
import type { UploadProgress } from '../../shared/api';
import { uploadLimit } from '../../shared/sources';
import { formatBytes } from '../../shared/number-format';
import { attachmentReason, isUnreadableSource, sourceCounts, storageCodeText, uploadUnreadableReason, uploadWaitingReason } from '../../shared/source-status';
import { FOLDER_IMPORT_DEFAULTS, sourceDisplayPath, type SkippedItem } from '../../shared/folder-import';
import { plainError } from './errors';

export const sizeText = (bytes: number): string => formatBytes(bytes, 'en');

// ── Instructions and memory ────────────────────────────────────────────────────────────────────

/** True when the text box holds something other than what is saved (line endings and a trailing newline do not count). */
export function isDirty(saved: string | undefined, draft: string): boolean {
  const norm = (s: string | undefined) => (s ?? '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  return norm(saved) !== norm(draft);
}

/** One remembered fact per line, the way classic edits them; blank lines and padding are dropped. */
export function parseMemory(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}
export const memoryText = (memories: readonly string[] | undefined): string => (memories ?? []).join('\n');
export const memoryWithout = (memories: readonly string[] | undefined, index: number): string[] => (memories ?? []).filter((_, i) => i !== index);

// ── Library: yours and archived ────────────────────────────────────────────────────────────────

export interface Library { active: Project[]; archived: Project[] }

/** Pinned first, then newest. A search matches the name and the description. */
export function splitProjects(projects: readonly Project[], query = ''): Library {
  const q = query.trim().toLowerCase();
  const match = (p: Project) => !q || p.name.toLowerCase().includes(q) || (p.goal || '').toLowerCase().includes(q);
  const order = (a: Project, b: Project) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt || 0) - (a.updatedAt || 0) || a.name.localeCompare(b.name);
  const mine = projects.filter(match);
  return { active: mine.filter((p) => !p.archived).sort(order), archived: mine.filter((p) => !!p.archived).sort(order) };
}

export const archivePatch = (archived: boolean): { archived: boolean } => ({ archived });

// ── Files ──────────────────────────────────────────────────────────────────────────────────────

/** Why one chosen file cannot be added, or null when it can. The size limit is classic's (25 MB, PDFs 60 MB). */
export function fileProblem(file: { name: string; size: number }): string | null {
  const limit = uploadLimit(file.name);
  if (file.size > limit) return `${file.name} is ${sizeText(file.size)}, over the ${sizeText(limit)} limit for this kind of file.`;
  return null;
}

/** The plain words for a failed upload: a storage code, else a server sentence written for people, else the fallback. */
export function uploadFailureMessage(err: unknown, fallback = 'This file could not be added. Try again.'): string {
  const coded = storageCodeText((err as { code?: unknown } | null)?.code);
  if (coded) return coded;
  return plainError(err, fallback);
}

/** What the progress line says for each stage of an upload. */
export function stageText(value: UploadProgress): string {
  switch (value.stageKey) {
    case 'sending': return 'Sending';
    case 'busy': return 'Waiting for another file to finish';
    case 'received': return 'Received, now reading it';
    case 'queued': return 'Waiting to be read';
    case 'saved': return 'Saved';
    default: return value.stage || 'Working';
  }
}

type UploadResult = Parameters<typeof uploadUnreadableReason>[0] & { attachment?: { reduction?: { note: string } } };

/** The line shown once a file is stored: saved, saved under another name, or kept but not readable. */
export function uploadOutcome(result: UploadResult, savedAs: string, original: string): { text: string; failed: boolean } {
  const unreadable = uploadUnreadableReason(result);
  if (unreadable) return { text: unreadable.replace(/^Not readable/, 'Kept, but could not be read'), failed: true };
  const parts = [
    savedAs !== original ? `Saved as ${savedAs}, because a file called ${original} is already here` : 'Saved',
    result?.attachment?.reduction?.note,
    uploadWaitingReason(result) && 'It will be read when the reading service is back',
  ].filter(Boolean);
  return { text: parts.join(' · '), failed: false };
}

export type FileAction = 'delete' | 'remove' | 'none';
export interface FileRow {
  key: string;
  /** Path the file has inside its folder, or its bare name. */
  name: string;
  /** What to call it when asking about it. */
  label: string;
  status: string;
  bytes?: number;
  unreadable: boolean;
  /** delete: removes the file from storage. remove: only takes it out of this project. none: comes from a linked folder. */
  action: FileAction;
  /** Server path for delete/remove; for an earlier image upload the picture's id. */
  path: string;
  kind: 'file' | 'image';
  originalHref?: string;
}

/** The short reading status of a file, in plain words. */
export function fileStatus(f: ProjectFile): string {
  if (f.textMissing) return 'Its text is missing. Add the file again.';
  if (isUnreadableSource(f)) return attachmentReason(f.attachment) || 'Kept, but no text could be read from it';
  const d = f.document;
  if (d?.state === 'queued') return 'Waiting to be read';
  if (d?.state === 'failed') return 'Could not be read';
  if (d?.state === 'partial') return 'Partly read';
  if (f.attachment?.state === 'vision') return 'A picture the assistant can look at';
  if (f.attachment?.state === 'partial') return attachmentReason(f.attachment) || 'Partly read';
  if (f.attachment?.state === 'stored') return attachmentReason(f.attachment) || 'Kept as an original';
  return 'Ready';
}

/** Same rule classic uses: a file in an attached folder may be deleted from storage; a file pasted in with no folder is
 *  only taken out of the project; one reached through a nested path of a linked folder cannot be changed here. */
export function fileAction(project: Pick<Project, 'sourceFolders'>, f: ProjectFile): FileAction {
  if (!f.source) return 'remove';
  const deletable = !!f.attachment || (project.sourceFolders || []).some((d) => f.name.startsWith(`${d}/`) && !f.name.slice(d.length + 1).includes('/'));
  return deletable ? 'delete' : 'none';
}

export function fileRows(project: Project): { rows: FileRow[]; readable: number; unreadable: number } {
  const base = (f: ProjectFile): FileRow => {
    const shown = sourceDisplayPath(f, project.projectFolder);
    return {
      key: f.name,
      name: shown,
      label: shown.split('/').pop() || shown,
      status: fileStatus(f),
      bytes: f.attachment?.bytes,
      unreadable: isUnreadableSource(f),
      action: fileAction(project, f),
      path: f.name,
      kind: 'file',
      originalHref: f.attachment || f.document?.byteHash
        ? `/api/projects/${encodeURIComponent(project.id)}/${f.attachment ? 'uploads' : 'documents'}/original?name=${encodeURIComponent(f.name)}`
        : undefined,
    };
  };
  const earlierImages: FileRow[] = (project.assets || []).filter((a) => !a.sourceName).map((a) => ({
    key: `image:${a.id}`, name: a.name, label: a.name, status: 'An earlier picture upload', bytes: a.bytes, unreadable: false, action: 'remove', path: a.id, kind: 'image',
  }));
  const rows = [...(project.files || []).map(base), ...earlierImages];
  const counts = sourceCounts(project);
  return { rows, readable: counts.counted, unreadable: counts.notReadable };
}

/** The confirm text before a file goes. */
export function deleteCopy(row: Pick<FileRow, 'label' | 'action'>): { title: string; body: string; button: string } {
  return row.action === 'delete'
    ? { title: `Delete “${row.label}”?`, body: 'This deletes the file from Noevia and from your storage. It cannot be undone.', button: 'Delete file' }
    : { title: `Remove “${row.label}”?`, body: 'The assistant will stop using this file in the project. Nothing else is deleted.', button: 'Remove file' };
}

// ── Folder import ──────────────────────────────────────────────────────────────────────────────

export interface FolderResult { added: number; updated: number; unchanged: number; failed: number; skipped: SkippedItem[]; limits: typeof FOLDER_IMPORT_DEFAULTS }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One sentence for the end of a folder import. */
export function folderSummary(r: Pick<FolderResult, 'added' | 'updated' | 'unchanged' | 'failed' | 'skipped'>): string {
  const parts = [
    r.added && `${plural(r.added, 'file')} added`,
    r.updated && `${plural(r.updated, 'file')} updated`,
    r.unchanged && `${plural(r.unchanged, 'file')} already here`,
    r.skipped.length && `${plural(r.skipped.length, 'item')} left out`,
    r.failed && `${plural(r.failed, 'file')} could not be added`,
  ].filter(Boolean);
  return parts.length ? `Folder imported: ${parts.join(', ')}.` : 'Nothing in that folder could be added.';
}

/** Why one item was left out of a folder import, in plain words. */
export function skipText(s: SkippedItem, limits: FolderResult['limits'] = FOLDER_IMPORT_DEFAULTS): string {
  switch (s.code) {
    case 'failed': return s.reason || 'This file could not be added.';
    case 'fileLimit': return `Over the limit of ${limits.maxFiles} files for one import`;
    case 'sizeLimit': return `Over the size limit of ${sizeText(limits.maxBytes)} for one import`;
    case 'projectLimit': return `This project already holds its most files (${s.max ?? limits.projectSources})`;
    case 'documentLimit': return `This project already holds its most documents (${s.max ?? limits.projectDocuments})`;
    case 'imageLimit': return `This project already holds its most pictures (${s.max ?? limits.projectImages})`;
    case 'system': return 'A system or tool folder, left out on purpose';
    case 'hidden': return 'A hidden file or folder, left out on purpose';
    case 'unsupported': return 'Noevia cannot read this kind of file';
    case 'invalidPath': return 'The name or location of this file is not allowed';
    case 'duplicate': return 'The same file appears twice';
    case 'caseCollision': return 'Another file has the same name apart from capital letters';
    case 'empty': return 'The file is empty';
    case 'tooLarge': return 'Over the size limit (25 MB, PDFs 60 MB)';
    case 'sizeMismatch': return 'The file changed while it was being read';
    default: return s.reason || 'Left out';
  }
}

/** The single line under the add buttons. Figures are the server's own limits (classic's wording, made short). */
export const UPLOAD_LIMITS_NOTE = `Up to ${sizeText(uploadLimit('x.txt'))} per file, ${sizeText(uploadLimit('x.pdf'))} for a PDF. Text, notes, PDFs, Word files and pictures work best.`;
export const folderLimitsNote = (limits: FolderResult['limits'] = FOLDER_IMPORT_DEFAULTS): string =>
  `A folder takes up to ${limits.maxFiles} files and ${sizeText(limits.maxBytes)}. Subfolders are included; tool folders such as .git and node_modules are left out.`;
