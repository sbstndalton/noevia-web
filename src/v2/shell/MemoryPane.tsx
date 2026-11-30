import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { fetchWorkspace, saveProjectConfig } from '../../shared/api';
import { editOutcome, isCommitKey } from '../../shared/memory-edit';
import { fetchAccountMemory, saveAccountMemory, type AccountMemory } from '../data/account-data';
import { plainError } from '../lib/errors';
import { Row, Section } from './settings-ui';

// G3 Memory: what the assistant remembers about the signed-in person (GET and PUT /api/account/memory, classic's
// MemorySettings). For every member. Only lines the person wrote are remembered: nothing is added automatically,
// and the pane says so. Forgetting one line, emptying an edit and clearing everything are each confirmed first.
// Each project's own lines are listed under Projects, with Forget for one line and Clear for the whole project (classic's Settings > Memory
// does the same: they are read from the project and saved back through the project's own settings, never through the account's list).

type Confirm = { kind: 'forget'; index: number } | { kind: 'clear' } | { kind: 'project-forget'; projectId: string; index: number } | { kind: 'project-clear'; projectId: string };
interface ProjectMemory { id: string; name: string; memories: string[] }

const LOAD_FAILED = 'What the assistant remembers could not be loaded. Try again.';
const SAVE_FAILED = 'That did not save. What the assistant remembers is unchanged. Try again.';
const PROJECTS_FAILED = 'What your projects remember could not be loaded. Try again.';
const projectSaveFailed = (name: string) => `That did not save, so what ${name} remembers is unchanged. Try again.`;

export function MemoryPane() {
  const [memory, setMemory] = useState<AccountMemory | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyNow = useRef(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState('');
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const asked = useRef(0);
  // Each project's own lines (null until read; a failed read keeps the account half of the page working).
  const [projects, setProjects] = useState<ProjectMemory[] | null>(null);
  const [projectsError, setProjectsError] = useState(false);
  const loadProjects = useCallback(() => {
    setProjectsError(false);
    fetchWorkspace().then((w) => setProjects((w.projects || []).map((p) => ({ id: p.id, name: p.name, memories: Array.isArray(p.memories) ? p.memories : [] }))))
      .catch(() => { setProjects((cur) => cur ?? []); setProjectsError(true); });
  }, []);
  useEffect(loadProjects, [loadProjects]);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    try {
      const m = await fetchAccountMemory();
      if (mine === asked.current) { setMemory(m); setLoadError(''); }
    } catch {
      if (mine === asked.current) setLoadError(LOAD_FAILED);
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); return () => { asked.current += 1; }; }, [load]);

  /** One change at a time. The list shown afterwards is the one the server sent back, so the screen is what is saved. */
  const write = async (memories: string[], useProjectMemories: boolean, done: string): Promise<boolean> => {
    if (busyNow.current) return false;
    busyNow.current = true;
    setBusy(true);
    setMessage(null);
    try {
      setMemory(await saveAccountMemory(memories, useProjectMemories));
      setMessage({ ok: true, text: done });
      return true;
    } catch (e) {
      setMessage({ ok: false, text: plainError(e, SAVE_FAILED) });
      return false;
    } finally {
      busyNow.current = false;
      setBusy(false);
    }
  };

  const lines = memory?.memories ?? [];
  const useProject = memory?.useProjectMemories ?? true;
  const maxItems = memory?.maxItems ?? 50;
  const maxChars = memory?.maxItemChars ?? 300;
  const full = lines.length >= maxItems;

  const add = async () => {
    const text = adding.replace(/\s+/g, ' ').trim();
    if (!text || !memory || full) return;
    if (await write([...lines, text], useProject, 'Remembered. The assistant will use it in every chat.')) setAdding('');
  };
  const saveEdit = async () => {
    if (!editing || !memory) return;
    const outcome = editOutcome(editing.text);
    // An emptied edit is a forget: ask first rather than deleting silently.
    if (outcome.kind === 'confirm-forget') { setConfirm({ kind: 'forget', index: editing.index }); return; }
    if (await write(lines.map((m, i) => (i === editing.index ? outcome.text : m)), useProject, 'Updated.')) setEditing(null);
  };
  const forgetLine = confirm?.kind === 'forget' ? lines[confirm.index] ?? '' : '';
  const withProjects = (projects ?? []).filter((p) => p.memories.length);
  const confirmProject = confirm && (confirm.kind === 'project-forget' || confirm.kind === 'project-clear') ? (projects ?? []).find((p) => p.id === confirm.projectId) : undefined;

  /** A change to one project's lines: saved through the project's own settings, the list shown afterwards is what was sent, and the shared workspace is told. */
  const writeProject = async (project: ProjectMemory, memories: string[], done: string): Promise<boolean> => {
    if (busyNow.current) return false;
    busyNow.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await saveProjectConfig(project.id, { memories });
      setProjects((list) => list?.map((p) => (p.id === project.id ? { ...p, memories } : p)) ?? null);
      window.dispatchEvent(new Event('cowork:workspace-changed'));
      setMessage({ ok: true, text: done });
      return true;
    } catch {
      setMessage({ ok: false, text: projectSaveFailed(project.name) });
      return false;
    } finally {
      busyNow.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <Section title="What the assistant remembers about you" hint="Short facts you chose to give it, such as how you like to be addressed. Only what you write here is remembered: nothing is added automatically.">
        {loading && !memory && <p role="status" className="text-xs text-fg-subtle">Loading…</p>}
        {loadError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-xs text-danger">{loadError}</p>
            <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>Try again</Button>
          </div>
        )}
        {memory && lines.length === 0 && (
          <p className="rounded-lg border border-border bg-surface p-3 text-sm text-fg-muted">
            Nothing is remembered yet. Add a line below, for example &quot;I live in Oslo&quot; or &quot;I prefer metric units&quot;, and the assistant will use it in every chat.
          </p>
        )}
        {memory && lines.length > 0 && (
          <ul aria-label="What the assistant remembers" className="flex flex-col gap-2">
            {lines.map((line, i) => (
              <li key={`${i}:${line}`}>
                {editing?.index === i ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand bg-surface p-3">
                    <Input
                      aria-label="Edit this line"
                      className="min-w-0 flex-1"
                      value={editing.text}
                      maxLength={maxChars}
                      autoFocus
                      disabled={busy}
                      onChange={(e) => setEditing({ index: i, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (isCommitKey(e.key, e.nativeEvent.isComposing)) void saveEdit();
                        if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); }
                      }}
                    />
                    <Button size="sm" variant="brand" disabled={busy} onClick={() => void saveEdit()}>Save</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                ) : (
                  <Row label={line}>
                    <span className="flex shrink-0 gap-1.5">
                      <Button size="sm" variant="secondary" disabled={busy} aria-label={`Edit: ${line}`} onClick={() => setEditing({ index: i, text: line })}>Edit</Button>
                      <Button size="sm" variant="outline" className="border-danger text-danger hover:bg-hover" disabled={busy} aria-label={`Forget: ${line}`} onClick={() => setConfirm({ kind: 'forget', index: i })}>Forget</Button>
                    </span>
                  </Row>
                )}
              </li>
            ))}
          </ul>
        )}
        {memory && (
          <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-xs text-fg-muted">Add something to remember</span>
              <span className="flex gap-2">
                <Input value={adding} maxLength={maxChars} disabled={busy || full} placeholder="I prefer metric units" onChange={(e) => setAdding(e.target.value)} />
                <Button type="submit" variant="secondary" disabled={busy || full || !adding.trim()}>Remember this</Button>
              </span>
            </label>
            <p className="text-xs text-fg-subtle">{lines.length} of {maxItems} lines used{full ? '. To add more, forget a line first.' : '.'}</p>
          </form>
        )}
        {memory && lines.length > 0 && (
          <Button variant="outline" className="self-start border-danger text-danger hover:bg-hover" disabled={busy} onClick={() => setConfirm({ kind: 'clear' })}>Forget everything…</Button>
        )}
        {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}
      </Section>

      <Section title="Projects" hint="A project can keep its own lines. They are sent only in that project's chats, and the list above does not clear them.">
        <Row label="Also use what my projects remember" hint={useProject ? 'On: lines kept in a project are sent in that project’s chats.' : 'Off: project lines are not sent. They are kept, not deleted.'}>
          <Switch aria-label="Also use what my projects remember" checked={useProject} disabled={!memory || busy}
            onCheckedChange={(v) => void write(lines, v, v ? 'Project lines are used again.' : 'Project lines are no longer sent.')} />
        </Row>
        {projects === null && !projectsError && <p role="status" className="text-xs text-fg-subtle">Loading your projects…</p>}
        {projectsError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-xs text-danger">{PROJECTS_FAILED}</p>
            <Button size="sm" variant="secondary" onClick={loadProjects}>Try again</Button>
          </div>
        )}
        {projects !== null && !projectsError && withProjects.length === 0 && <p className="text-xs text-fg-subtle">None of your projects remembers anything yet.</p>}
        {withProjects.map((p) => (
          <div key={p.id} role="group" aria-label={`What ${p.name} remembers`} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3">
            <h4 className="min-w-0 truncate text-sm font-medium text-fg">{p.name}{!useProject && <span className="text-xs font-normal text-fg-subtle"> · not being sent</span>}</h4>
            <ul aria-label={`Lines ${p.name} remembers`} className="flex flex-col gap-2">
              {p.memories.map((line, i) => (
                <li key={`${i}:${line}`}>
                  <Row label={line}>
                    <Button size="sm" variant="outline" className="shrink-0 border-danger text-danger hover:bg-hover" disabled={busy} aria-label={`Forget in ${p.name}: ${line}`} onClick={() => setConfirm({ kind: 'project-forget', projectId: p.id, index: i })}>Forget</Button>
                  </Row>
                </li>
              ))}
            </ul>
            <Button size="sm" variant="outline" className="self-start border-danger text-danger hover:bg-hover" disabled={busy} onClick={() => setConfirm({ kind: 'project-clear', projectId: p.id })}>Clear {p.name}…</Button>
          </div>
        ))}
      </Section>

      <p className="text-xs text-fg-subtle">Forgetting stops a line being sent with new messages. Replies already written are not changed. The Diary is separate and is never given this list.</p>

      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === 'clear' ? 'Forget everything?' : confirm?.kind === 'project-clear' ? `Clear what ${confirmProject?.name ?? 'this project'} remembers?` : 'Forget this line?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'clear'
                ? `The assistant will forget ${lines.length === 1 ? 'the 1 line' : `all ${lines.length} lines`} it remembers about you. Memory kept in projects and the Diary is not affected. This cannot be undone.`
                : confirm?.kind === 'project-clear'
                  ? `${confirmProject?.name ?? 'This project'} will forget ${confirmProject?.memories.length === 1 ? 'its 1 line' : `all ${confirmProject?.memories.length ?? 0} of its lines`}. What you remember about yourself and the Diary are not affected. This cannot be undone.`
                  : confirm?.kind === 'project-forget'
                    ? `“${confirmProject?.memories[confirm.index] ?? ''}” will no longer be sent in ${confirmProject?.name ?? 'this project'}’s chats. Replies already written are not changed. This cannot be undone.`
                    : `“${forgetLine}” will no longer be sent with new messages. Replies already written are not changed. This cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={() => {
                const c = confirm;
                if (!c) return;
                const proj = (c.kind === 'project-forget' || c.kind === 'project-clear') ? (projects ?? []).find((p) => p.id === c.projectId) : undefined;
                if (c.kind === 'project-forget' && proj) void writeProject(proj, proj.memories.filter((_, i) => i !== c.index), 'Forgotten.');
                else if (c.kind === 'project-clear' && proj) void writeProject(proj, [], `${proj.name} forgot everything it remembered.`);
                else if (c.kind === 'clear') void write([], useProject, 'Everything was forgotten.');
                else if (c.kind === 'forget') void write(lines.filter((_, i) => i !== c.index), useProject, 'Forgotten.').then((ok) => { if (ok) setEditing(null); });
              }}
            >
              {confirm?.kind === 'clear' ? 'Forget everything' : confirm?.kind === 'project-clear' ? 'Clear it' : 'Forget'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
