import { useRef, useState, type DragEvent, type RefObject } from 'react';
import { Download, FileText, FolderUp, Image as ImageIcon, Upload } from 'lucide-react';
import { cn } from '../lib/utils';
import { plainError } from '../lib/errors';
import { UPLOAD_LIMITS_NOTE, deleteCopy, fileRows, folderLimitsNote, skipText, type FileRow } from '../lib/projects-model';
import { realUploadApi, useProjectUploads, type UploadApi, type UploadRow } from '../data/project-uploads';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardHeader, CardTitle } from '../components/ui/card';
import { Progress } from '../components/ui/progress';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { useWorkspace } from '../data/workspace';
import { deleteProjectFile, deleteProjectImage, saveProjectConfig } from '../../shared/api';
import { filesAfterRemoval } from '../../shared/project-files';
import { dragHasFiles, fromDrop, fromInput } from '../../shared/folder-import';
import type { Project } from '../../shared/types';

/** One line per file being added: its name, what is happening, and a bar while it is sent. */
export function UploadList({ rows, onClear }: { rows: UploadRow[]; onClear?: () => void }) {
  if (!rows.length) return null;
  const finished = rows.every((r) => r.done);
  return (
    <div className="flex flex-col gap-1.5" aria-label="Adding files" role="group">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-sm">
          <span className="flex items-center justify-between gap-2"><span className="truncate">{r.name}</span></span>
          <span className={cn('text-xs', r.failed ? 'text-danger' : 'text-fg-subtle')} role={r.failed ? 'alert' : undefined}>{r.stage}</span>
          {!r.done && r.percent !== undefined && <Progress value={r.percent} aria-label={`${r.name} progress`} />}
        </div>
      ))}
      {finished && onClear && <Button size="sm" variant="ghost" className="self-end" onClick={onClear}>Dismiss</Button>}
    </div>
  );
}

function FileLine({ row, onAsk, busy, skill }: { row: FileRow; onAsk: (r: FileRow) => void; busy: boolean; skill?: boolean }) {
  const Icon = row.kind === 'image' ? ImageIcon : FileText;
  return (
    <li className="flex items-center gap-2 border-t border-border py-2 text-sm first:border-t-0">
      <Icon className="size-4 shrink-0 text-fg-subtle" strokeWidth={1.75} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate" title={row.name}>{row.name}</span>
        <span className="truncate text-xs text-fg-subtle">{skill && !row.unreadable ? 'Instruction skill (see Skills)' : row.status}</span>
      </span>
      {row.originalHref && <Button asChild variant="ghost" size="icon-sm"><a href={row.originalHref} download aria-label={`Download ${row.label}`}><Download /></a></Button>}
      {row.action !== 'none'
        ? <Button variant="ghost" size="sm" disabled={busy} aria-label={`${row.action === 'delete' ? 'Delete' : 'Remove'} ${row.label}`} onClick={() => onAsk(row)}>{row.action === 'delete' ? 'Delete' : 'Remove'}</Button>
        : <span className="text-xs text-fg-subtle">From a linked folder</span>}
    </li>
  );
}

/** The project's files: add (button or drop), see what was read, and delete behind a confirm. */
export function FilesCard({ project, api = realUploadApi, skillFiles = [] }: { project: Project; api?: UploadApi; skillFiles?: readonly string[] }) {
  const { refresh } = useWorkspace();
  const uploads = useProjectUploads(project, refresh, api);
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [asking, setAsking] = useState<FileRow | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { rows, readable, unreadable } = fileRows(project);
  const normal = rows.filter((r) => !r.unreadable);
  const kept = rows.filter((r) => r.unreadable);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault(); setOver(false);
    if (uploads.busy) return;
    // A dropped folder is walked (every subfolder); loose files go in as they are.
    const hasFolder = Array.from(e.dataTransfer.items || []).some((item) => (item as DataTransferItem & { webkitGetAsEntry?: () => { isDirectory: boolean } | null }).webkitGetAsEntry?.()?.isDirectory);
    if (!hasFolder) { void uploads.addFiles(Array.from(e.dataTransfer.files)); return; }
    void fromDrop(e.dataTransfer.items).then(({ files, skipped }) => uploads.addFolder(files, skipped));
  };
  const confirmRemove = async () => {
    const row = asking;
    if (!row) return;
    setRemoving(true); setError(null);
    try {
      if (row.kind === 'image') await deleteProjectImage(project.id, row.path);
      else if (row.action === 'delete') await deleteProjectFile(project.id, row.path);
      else await saveProjectConfig(project.id, { files: filesAfterRemoval(project.files, row.path) });
      await refresh();
    } catch (e) { setError(plainError(e, `Could not ${row.action === 'delete' ? 'delete' : 'remove'} ${row.label}. Try again.`)); }
    finally { setRemoving(false); setAsking(null); }
  };
  const copy = asking ? deleteCopy(asking) : null;

  return (
    <Card
      data-drop={over || undefined}
      className={cn(over && 'border-brand bg-hover')}
      onDragOver={(e) => { if (!dragHasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = uploads.busy ? 'none' : 'copy'; if (!over) setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={onDrop}
    >
      <CardHeader>
        <CardTitle>Files</CardTitle>
        <span className="flex items-center gap-2">
          {readable > 0 && <Badge variant="outline">{readable}</Badge>}
          <Button size="sm" variant="secondary" disabled={uploads.busy} onClick={() => input.current?.click()}><Upload /> {uploads.busy ? 'Adding…' : 'Add files'}</Button>
          <Button size="sm" variant="secondary" disabled={uploads.busy} onClick={() => folderInput.current?.click()}><FolderUp /> Add a folder</Button>
        </span>
      </CardHeader>
      <input ref={input} type="file" multiple hidden aria-label="Choose files to add" onChange={(e) => { const chosen = Array.from(e.target.files || []); e.target.value = ''; void uploads.addFiles(chosen); }} />
      <input ref={(el) => { folderInput.current = el; if (el) { el.setAttribute('webkitdirectory', ''); el.setAttribute('directory', ''); } }} type="file" multiple hidden aria-label="Choose a folder to add"
        onChange={(e) => { const items = fromInput(e.target.files); e.target.value = ''; void uploads.addFolder(items); }} />
      <p className="text-xs text-fg-subtle">{over ? 'Drop the files or the folder to add them to this project.' : `Drop files or a folder here, or choose them. Chats in this project can read them. ${UPLOAD_LIMITS_NOTE}`}</p>
      <p className="text-xs text-fg-subtle">{folderLimitsNote(uploads.folder?.limits)}</p>
      <UploadList rows={uploads.rows} onClear={uploads.clear} />
      {uploads.folderError && <p role="alert" className="text-sm text-danger">{uploads.folderError}</p>}
      {uploads.folder && !uploads.busy && (
        <div className="flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-sm" role="status" aria-label="Folder import result">
          <span>{uploads.folderNote}</span>
          {uploads.folder.skipped.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs text-fg-muted">See what was left out ({uploads.folder.skipped.length})</summary>
              <ul className="flex flex-col gap-1 pt-1">
                {uploads.folder.skipped.map((s, i) => (
                  <li key={`${s.path}-${i}`} className="flex flex-col text-xs">
                    <span className="break-words">{s.count ? `${s.path} (${s.count} ${s.count === 1 ? 'file' : 'files'})` : s.path}</span>
                    <span className="text-fg-subtle">{skipText(s, uploads.folder?.limits)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {rows.length === 0 && uploads.rows.length === 0 && !uploads.folder && <span className="text-sm text-fg-subtle">No files yet.</span>}
      {normal.length > 0 && <ul aria-label="Project files" className="flex flex-col">{normal.map((r) => <FileLine key={r.key} row={r} busy={removing} onAsk={setAsking} skill={skillFiles.includes(r.path)} />)}</ul>}
      {kept.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-muted">Kept but not readable ({unreadable})</span>
          <p className="text-xs text-fg-subtle">These are saved as they were, but no text could be read from them, so chats cannot use them.</p>
          <ul aria-label="Files that could not be read" className="flex flex-col">{kept.map((r) => <FileLine key={r.key} row={r} busy={removing} onAsk={setAsking} />)}</ul>
        </div>
      )}
      <AlertDialog open={!!asking} onOpenChange={(o) => { if (!o && !removing) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{copy?.title}</AlertDialogTitle><AlertDialogDescription>{copy?.body}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void confirmRemove(); }}>{copy?.button}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/** The composer's "Add files" for a chat that belongs to a project: the files go into the project, with the same
 *  progress and limits as the Files card. Renders the hidden picker and the progress lines; the menu item clicks the picker. */
export function ProjectUploadStrip({ project, inputRef, api = realUploadApi }: { project: Project; inputRef: RefObject<HTMLInputElement | null>; api?: UploadApi }) {
  const { refresh } = useWorkspace();
  const uploads = useProjectUploads(project, refresh, api);
  return (
    <>
      <input ref={inputRef} type="file" multiple hidden aria-label="Choose files to add to this project" onChange={(e) => { const chosen = Array.from(e.target.files || []); e.target.value = ''; void uploads.addFiles(chosen); }} />
      <UploadList rows={uploads.rows} onClear={uploads.clear} />
    </>
  );
}
