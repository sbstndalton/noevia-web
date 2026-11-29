import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { editOutcome, isCommitKey } from '../../memory-edit';
import { fetchAccountMemory, saveAccountMemory, type AccountMemory } from '../data/account-data';
import { plainError } from '../lib/errors';
import { Row, Section } from './SettingsPanes';

// G3 Memory: what the assistant remembers about the signed-in person (GET and PUT /api/account/memory, classic's
// MemorySettings). For every member. Only lines the person wrote are remembered: nothing is added automatically,
// and the pane says so. Forgetting one line, emptying an edit and clearing everything are each confirmed first.
// Project memory stays with each project (not here), so a project's lines are never listed or cleared from this page.

type Confirm = { kind: 'forget'; index: number } | { kind: 'clear' };

const LOAD_FAILED = 'What the assistant remembers could not be loaded. Try again.';
const SAVE_FAILED = 'That did not save. What the assistant remembers is unchanged. Try again.';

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

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    try {
      const m = await fetchAccountMemory();
      if (mine === asked.current) { setMemory(m); setLoadError(''); }
    } catch (e) {
      if (mine === asked.current) setLoadError(plainError(e, LOAD_FAILED));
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

      <Section title="Projects" hint="A project can keep its own lines, set in that project. They are separate from the list above and are not cleared by it.">
        <Row label="Also use what my projects remember" hint={useProject ? 'On: lines kept in a project are sent in that project’s chats.' : 'Off: project lines are not sent. They are kept, not deleted.'}>
          <Switch aria-label="Also use what my projects remember" checked={useProject} disabled={!memory || busy}
            onCheckedChange={(v) => void write(lines, v, v ? 'Project lines are used again.' : 'Project lines are no longer sent.')} />
        </Row>
      </Section>

      <p className="text-xs text-fg-subtle">Forgetting stops a line being sent with new messages. Replies already written are not changed. The Diary is separate and is never given this list.</p>

      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === 'clear' ? 'Forget everything?' : 'Forget this line?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'clear'
                ? `The assistant will forget ${lines.length === 1 ? 'the 1 line' : `all ${lines.length} lines`} it remembers about you. Memory kept in projects and the Diary is not affected. This cannot be undone.`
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
                if (c.kind === 'clear') void write([], useProject, 'Everything was forgotten.');
                else void write(lines.filter((_, i) => i !== c.index), useProject, 'Forgotten.').then((ok) => { if (ok) setEditing(null); });
              }}
            >
              {confirm?.kind === 'clear' ? 'Forget everything' : 'Forget'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
