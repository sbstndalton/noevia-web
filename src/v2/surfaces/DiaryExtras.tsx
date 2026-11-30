import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { plainError } from '../lib/errors';
import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';
import { Confirm } from '../shell/DevicesPane';
import { UploadList } from './ProjectFiles';
import { UPLOAD_LIMITS_NOTE, deleteCopy, fileRows, type FileRow } from '../lib/projects-model';
import { realUploadApi, useProjectUploads, type UploadApi } from '../data/project-uploads';
import { fetchExtras, setUpExtras } from '../data/diary-api';
import { deleteProjectFile, deleteProjectImage, fetchToolboxes, saveProjectConfig } from '../../shared/api';
import { filesAfterRemoval } from '../../shared/project-files';
import type { Project } from '../../shared/types';

const LOAD_FAILED = 'The extra attachments could not be loaded. Try again.';
const SETUP_FAILED = 'The extra attachments could not be set up. Nothing was changed. Try again.';
const REMOVE_FAILED = 'That file could not be removed. Nothing was changed. Try again.';
const TOOLS_FAILED = 'The tool list could not be loaded. Try again.';
const TOOL_SAVE_FAILED = 'That change could not be saved. Try again.';

type ToolBox = { id: string; label: string; description: string };

/**
 * The Diary assistant's extra attachments: files and tool sets it may use besides your Diary, kept apart from your entries and
 * off by default. Reading them (GET /api/diary/context) changes nothing; "Set up" makes the separate place for them
 * (POST /api/diary/context). Files are added and removed with the project file routes, and tool sets are switched on and off on
 * that same place. Nothing here touches the Diary's own files.
 */
export function DiaryExtras({ api = realUploadApi }: { api?: UploadApi } = {}) {
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    setError('');
    try { const p = await fetchExtras(); if (live.current) setProject(p); }
    catch (e) { if (live.current) { setError(plainError(e, LOAD_FAILED)); setProject((cur) => (cur === undefined ? null : cur)); } }
  }, []);
  // Read when the tab opens and when the window comes back into view; adding or removing something reads it again.
  useEffect(() => {
    void load();
    const onWake = () => { if (document.visibilityState !== 'hidden') void load(); };
    window.addEventListener('focus', onWake);
    return () => window.removeEventListener('focus', onWake);
  }, [load]);

  const setUp = async () => {
    setBusy(true); setError('');
    try { const p = await setUpExtras(); if (live.current) setProject(p); }
    catch (e) { if (live.current) setError(plainError(e, SETUP_FAILED)); }
    finally { if (live.current) setBusy(false); }
  };

  return (
    <section aria-label="Extra attachments" className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-fg">Extra attachments for the Diary assistant</h2>
      <p className="text-sm text-fg-muted">Off by default. The Diary assistant normally reads only your Diary. Here you can keep extra files and tool sets it may use as well. They are stored apart from your entries, and the assistant uses them only when you turn extras on while you talk to it.</p>
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-danger">{error}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {project === undefined && !error && <p role="status" className="text-sm text-fg-subtle">Loading the extra attachments…</p>}
      {project === null && (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p className="text-fg-muted">Nothing extra is set up, so nothing extra is used. Setting it up makes a separate place for the files and tools. Your Diary is not touched.</p>
          <Button variant="outline" disabled={busy} onClick={() => void setUp()}>{busy ? 'Setting up…' : 'Set up extra attachments'}</Button>
        </div>
      )}
      {project && (
        <>
          <ExtraFiles project={project} reload={load} api={api} />
          <ExtraTools project={project} reload={load} />
        </>
      )}
    </section>
  );
}

function ExtraFiles({ project, reload, api }: { project: Project; reload: () => Promise<void>; api: UploadApi }) {
  const uploads = useProjectUploads(project, reload, api);
  const input = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState<FileRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { rows } = fileRows(project);

  const remove = async (row: FileRow) => {
    setBusy(true); setError('');
    try {
      if (row.kind === 'image') await deleteProjectImage(project.id, row.path);
      else if (row.action === 'delete') await deleteProjectFile(project.id, row.path);
      else await saveProjectConfig(project.id, { files: filesAfterRemoval(project.files, row.path) });
      await reload();
    } catch (e) { setError(plainError(e, REMOVE_FAILED)); }
    finally { setBusy(false); }
  };
  const copy = asking ? deleteCopy(asking) : null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-fg">Files</h3>
        <Button size="sm" variant="secondary" disabled={uploads.busy} onClick={() => input.current?.click()}><Upload /> {uploads.busy ? 'Adding…' : 'Add files'}</Button>
      </div>
      <input ref={input} type="file" multiple hidden aria-label="Choose files to add" onChange={(e) => { const chosen = Array.from(e.target.files || []); e.target.value = ''; void uploads.addFiles(chosen); }} />
      <p className="text-xs text-fg-subtle">{UPLOAD_LIMITS_NOTE}</p>
      <UploadList rows={uploads.rows} onClear={uploads.clear} />
      {rows.length === 0 && uploads.rows.length === 0 && <p className="text-sm text-fg-subtle">No extra files yet.</p>}
      {rows.length > 0 && (
        <ul aria-label="Extra files" className="flex list-none flex-col">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center gap-2 border-t border-border py-2 text-sm first:border-t-0">
              <FileText className="size-4 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col"><span className="truncate" title={r.name}>{r.name}</span><span className="truncate text-xs text-fg-subtle">{r.status}</span></span>
              {r.action !== 'none' && <Button variant="ghost" size="sm" disabled={busy} aria-label={`${r.action === 'delete' ? 'Delete' : 'Remove'} ${r.label}`} onClick={() => setAsking(r)}>{r.action === 'delete' ? 'Delete' : 'Remove'}</Button>}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Confirm
        open={asking !== null}
        title={copy?.title ?? ''}
        body={copy?.body ?? ''}
        action={copy?.button ?? 'Remove'}
        onConfirm={() => { const r = asking; setAsking(null); if (r) void remove(r); }}
        onClose={() => setAsking(null)}
      />
    </div>
  );
}

function ExtraTools({ project, reload }: { project: Project; reload: () => Promise<void> }) {
  const [boxes, setBoxes] = useState<ToolBox[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    fetchToolboxes().then((r) => { if (live) setBoxes(r.toolboxes.filter((b) => !b.connector).map((b) => ({ id: b.id, label: b.label, description: b.description }))); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  const current = project.toolboxes ?? ['core'];
  const toggle = async (id: string) => {
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setBusy(true); setError('');
    try { await saveProjectConfig(project.id, { toolboxes: next }); await reload(); }
    catch (e) { setError(plainError(e, TOOL_SAVE_FAILED)); }
    finally { setBusy(false); }
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium text-fg">Tool sets</legend>
      <p className="text-xs text-fg-subtle">Groups of tools the Diary assistant may use when extras are on. Anything that changes something still asks you first.</p>
      {failed && <p role="alert" className="text-sm text-danger">{TOOLS_FAILED}</p>}
      {!boxes && !failed && <p role="status" className="text-xs text-fg-subtle">Loading tools…</p>}
      {boxes && boxes.length === 0 && <p className="text-sm text-fg-subtle">There are no tool sets to choose from.</p>}
      {boxes && boxes.length > 0 && (
        <ul className="flex list-none flex-col gap-2">
          {boxes.map((b) => (
            <li key={b.id} className="flex min-w-0 items-start gap-3">
              <Switch checked={current.includes(b.id)} disabled={busy} aria-label={b.label} onCheckedChange={() => void toggle(b.id)} />
              <span className="flex min-w-0 flex-col"><span className="break-words text-sm text-fg">{b.label}</span><span className="break-words text-xs text-fg-subtle">{b.description}</span></span>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </fieldset>
  );
}
