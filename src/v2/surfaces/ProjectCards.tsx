import { useEffect, useRef, useState } from 'react';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { plainError } from '../lib/errors';
import { archivePatch, isDirty, memoryText, memoryWithout, parseMemory } from '../lib/projects-model';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Textarea } from '../components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { useWorkspace } from '../data/workspace';
import { saveProjectConfig } from '../../shared/api';
import type { Project } from '../../shared/types';

const BOX = 'min-h-24 max-h-72 overflow-y-auto rounded-md border border-border px-3 py-2 text-sm focus-visible:border-brand';

/** Saves one change to a project and re-reads the workspace so every screen shows what the server holds. */
export function useProjectSave() {
  const { refresh } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (projectId: string, patch: Parameters<typeof saveProjectConfig>[1], fallback: string): Promise<boolean> => {
    setBusy(true); setError(null);
    try { await saveProjectConfig(projectId, patch); await refresh(); return true; }
    catch (e) { setError(plainError(e, fallback)); return false; }
    finally { setBusy(false); }
  };
  return { busy, error, run, clearError: () => setError(null) };
}

/** A text box for a value saved on the project. Follows the saved value until the person starts typing. */
function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved);
  const base = useRef(saved);
  useEffect(() => {
    if (base.current === saved) return;
    // A change from elsewhere (another tab, the assistant) shows up unless the person has unsaved typing.
    if (!isDirty(base.current, draft)) setDraft(saved);
    base.current = saved;
  }, [saved]);
  return [draft, setDraft] as const;
}

export function InstructionsCard({ project }: { project: Project }) {
  const saved = project.instructions || '';
  const [draft, setDraft] = useDraft(saved);
  const { busy, error, run, clearError } = useProjectSave();
  const [justSaved, setJustSaved] = useState(false);
  const dirty = isDirty(saved, draft);
  const save = async () => {
    if (!dirty || busy) return;
    if (await run(project.id, { instructions: draft.replace(/\s+$/, '') }, 'Could not save the instructions. Your text is still here, so try again.')) setJustSaved(true);
  };
  return (
    <Card>
      <CardHeader><CardTitle>Instructions</CardTitle></CardHeader>
      <p className="text-xs text-fg-subtle">Tell the assistant how to work in this project. Every chat here follows them.</p>
      <Textarea
        value={draft}
        onChange={(e) => { setDraft(e.target.value); setJustSaved(false); clearError(); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); } }}
        rows={4}
        placeholder="For example: Answer briefly, and always show the commands I should run."
        aria-label="Project instructions"
        className={BOX}
      />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-xs text-fg-subtle">{dirty ? 'You have changes that are not saved yet.' : justSaved ? 'Saved.' : ''}</span>
        <span className="flex gap-2">
          {dirty && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setDraft(saved); clearError(); }}>Discard</Button>}
          <Button size="sm" variant="brand" disabled={!dirty || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save instructions'}</Button>
        </span>
      </div>
    </Card>
  );
}

export function MemoryCard({ project }: { project: Project }) {
  const memories = project.memories || [];
  const { busy, error, run, clearError } = useProjectSave();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [forget, setForget] = useState<{ index: number; text: string } | 'all' | null>(null);
  const start = () => { setDraft(memoryText(memories)); clearError(); setEditing(true); };
  const save = async () => {
    if (await run(project.id, { memories: parseMemory(draft) }, 'Could not save the memory. Your text is still here, so try again.')) setEditing(false);
  };
  const confirmForget = async () => {
    const target = forget;
    setForget(null);
    if (!target) return;
    await run(project.id, { memories: target === 'all' ? [] : memoryWithout(memories, target.index) }, 'Could not forget that. Try again.');
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Memory</CardTitle>
        <span className="flex items-center gap-1">
          <Badge variant="outline"><Lock /> Only you</Badge>
          {!editing && <Button variant="ghost" size="icon-sm" aria-label="Edit memory" onClick={start}><Pencil /></Button>}
        </span>
      </CardHeader>
      <p className="text-xs text-fg-subtle">Facts the assistant keeps in mind for this project. Fix a wrong one or forget it.</p>
      {editing ? (
        <>
          <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={5} aria-label="Project memory, one fact per line" placeholder="One fact per line, for example: Prefer short answers" className={BOX} />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setEditing(false); clearError(); }}>Cancel</Button>
            <Button size="sm" variant="brand" disabled={busy || !isDirty(memoryText(memories), draft)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save memory'}</Button>
          </div>
        </>
      ) : (
        <CardContent>
          {memories.length === 0 && <span className="text-sm text-fg-subtle">Nothing remembered yet. The assistant adds things here as you work, and you can add your own.</span>}
          {memories.map((m, i) => (
            <span key={`${i}-${m}`} className="flex items-start gap-2 text-sm text-fg-muted">
              <span className="min-w-0 flex-1 break-words">{m}</span>
              <Button variant="ghost" size="icon-sm" aria-label={`Forget: ${m}`} disabled={busy} onClick={() => setForget({ index: i, text: m })}><Trash2 /></Button>
            </span>
          ))}
          {memories.length > 1 && <Button size="sm" variant="ghost" className="self-start" disabled={busy} onClick={() => setForget('all')}>Forget everything</Button>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </CardContent>
      )}
      <AlertDialog open={!!forget} onOpenChange={(o) => { if (!o) setForget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{forget === 'all' ? 'Forget everything for this project?' : 'Forget this?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {forget === 'all' ? `The assistant will no longer remember ${memories.length} facts about this project. It cannot be undone.` : forget ? `“${forget.text}” will be removed from the memory. It cannot be undone.` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmForget()}>{forget === 'all' ? 'Forget everything' : 'Forget'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/** Archive moves a project out of the way and keeps everything in it; Restore brings it back. Both are one saved change. */
export function useSetArchived() {
  const { busy, error, run, clearError } = useProjectSave();
  const set = (project: Project, archived: boolean) =>
    run(project.id, archivePatch(archived), archived ? 'Could not archive the project. Try again.' : 'Could not restore the project. Try again.');
  return { busy, error, set, clearError };
}

/** The confirm before a project is archived. Nothing is deleted; the copy says where to find it again. */
export function ArchiveDialog({ project, onClose, onArchive }: { project: Project | null; onClose: () => void; onArchive: (p: Project) => void }) {
  return (
    <AlertDialog open={!!project} onOpenChange={(o) => { if (!o) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Archive “{project?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>It moves out of your list and the sidebar. Its chats, files and memory are kept, and you can restore it any time from Projects, under Archived.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (project) onArchive(project); }}>Archive project</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
