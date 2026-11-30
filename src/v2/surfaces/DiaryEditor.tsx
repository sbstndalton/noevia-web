import { useEffect, useRef, useState } from 'react';
import { plainError } from '../lib/errors';
import { go } from '../shell/routes';
import { Button } from '../components/ui/button';
import { Textarea } from '../components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { fetchDiaryMonth } from '../../shared/api';
import { readFile, writeFile, type DiaryFile } from '../../shared/diary-workspace';
import { splitDays } from '../../shared/diary-data';
import { composeEntry, dayBody, dayTitle, entryPath, isEntryDirty, readDraft, saveFailure, splitEntry, writeDraft, type SaveFailure } from '../lib/diary-model';
import { safeSession, type SafeStorage } from '../../shared/safe-storage';

type Load = { phase: 'loading' } | { phase: 'error'; message: string } | { phase: 'elsewhere' } | { phase: 'ready' };
type Ask = null | 'useSaved' | 'keepMine' | 'clear' | 'discard';

/** This tab's own storage for the unsaved draft; null where the browser has it turned off. */
function draftStore(): SafeStorage {
  return safeSession;
}

/**
 * Writes one day of the Diary. It opens the day's file (POST /api/diary/file), shows the text under its date heading, and
 * saves with PUT /api/diary/file carrying the version it read, the way classic's editor does: if the day changed somewhere
 * else the server answers 409 and nothing is replaced until the person chooses. The text is kept in this tab as it is typed
 * and comes back after a reload; it is removed when the entry is saved or discarded. Entry text is never logged.
 */
export function DiaryEditor({ userId, day, today, onSaved, onClose, onOpen }: {
  userId: string;
  day: string;
  today: string;
  /** Called after a successful save so the reader can read the month again. */
  onSaved: (day: string) => void | Promise<void>;
  /** Set when a day other than today is open: goes back to today. */
  onClose?: () => void;
  /** True while the day's text is in the writing box, so the reader does not show the same day twice. */
  onOpen?: (open: boolean) => void;
}) {
  const path = entryPath(day);
  const [load, setLoad] = useState<Load>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [base, setBase] = useState<{ content: string | null; version: string | null }>({ content: null, version: null });
  const [heading, setHeading] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const [text, setText] = useState('');
  const [restored, setRestored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [stored, setStored] = useState<DiaryFile | null>(null);
  const [status, setStatus] = useState('');
  const [ask, setAsk] = useState<Ask>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const adopt = (file: { content: string | null; version: string | null }) => {
    const split = splitEntry(file.content, day);
    // The box shows the writing without the spaces that end the file; they are put back on save.
    const parts = { heading: split.heading, body: split.body.replace(/\s+$/, '') };
    setBase({ content: file.content, version: file.version });
    setHeading(parts.heading);
    setSaved(parts.body);
    return parts;
  };

  useEffect(() => {
    let live = true;
    setLoad({ phase: 'loading' }); setFailure(null); setStored(null); setStatus(''); setRestored(false);
    const month = day.slice(0, 7);
    Promise.all([
      readFile(path),
      // A day the Diary already holds in a place other than its own day file must not get a second copy written beside it.
      fetchDiaryMonth(month).then((c) => (splitDays(c.todayLog ?? '')[day] ?? '').trim()).catch(() => ''),
    ]).then(([file, existing]) => {
      if (!live) return;
      if (file.content === null && existing) { setLoad({ phase: 'elsewhere' }); return; }
      const parts = adopt(file);
      const store = draftStore();
      const draft = store ? readDraft(store, userId, day) : null;
      if (draft && isEntryDirty(parts.body, draft.text)) {
        setText(draft.text); setRestored(true);
        // The saved day moved on since this draft was started: say so before anything can overwrite it.
        if (draft.version !== file.version) {
          setBase({ content: file.content, version: draft.version });
          setStored(file);
          setFailure({ kind: 'conflict', message: 'This day was changed somewhere else since you started this text. Your text is still here and nothing was replaced.' });
        }
      } else {
        setText(parts.body);
        if (draft && store) writeDraft(store, userId, day, null);
      }
      setLoad({ phase: 'ready' });
    }).catch((e: unknown) => {
      if (live) setLoad({ phase: 'error', message: plainError(e, 'Could not open this day right now.') });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, attempt, userId]);

  const dirty = load.phase === 'ready' && isEntryDirty(saved, text);
  // Keep the unsaved text in this tab, and drop it the moment there is nothing unsaved.
  useEffect(() => {
    if (load.phase !== 'ready') return;
    const store = draftStore();
    if (store) writeDraft(store, userId, day, dirty ? { text, version: base.version } : null);
  }, [load.phase, dirty, text, base.version, userId, day]);
  // Closing the tab with unsaved text asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const ready = load.phase === 'ready';
  useEffect(() => { onOpen?.(ready); return () => onOpen?.(false); }, [ready, onOpen]);
  const conflict = failure?.kind === 'conflict';

  const save = async (version: string | null = base.version) => {
    if (busy) return;
    setBusy(true); setFailure(null); setStored(null); setStatus('Saving…');
    try {
      const content = composeEntry({ heading, body: text });
      const file = await writeFile({ path, content, version });
      const parts = adopt({ content: file.content ?? content, version: file.version });
      setText(parts.body);
      setRestored(false);
      setStatus('Saved.');
      await onSaved(day);
    } catch (e) {
      const f = saveFailure(e);
      setFailure(f); setStatus('');
      if (f.kind === 'conflict') { try { setStored(await readFile(path)); } catch { /* the notice stays; Reload shows the saved day */ } }
    } finally { setBusy(false); }
  };

  const onSave = () => {
    if (!text.trim() && saved.trim()) { setAsk('clear'); return; }
    void save();
  };
  const discard = () => {
    setText(saved); setRestored(false); setFailure(null); setStored(null); setStatus('');
    const store = draftStore();
    if (store) writeDraft(store, userId, day, null);
  };
  const useSaved = () => {
    if (!stored) return;
    const parts = adopt(stored);
    setText(parts.body); setRestored(false); setFailure(null); setStored(null); setStatus('Showing the version that was saved.');
  };
  const keepMine = () => { if (stored) void save(stored.version); };

  const title = dayTitle(day, today);

  return (
    <section aria-label="Write in your Diary" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-display font-display-greeting text-xl">{title}</h2>
          {day === today && <p className="text-sm text-fg-muted">Take a breath. What stood out today?</p>}
        </div>
        {onClose && <Button variant="ghost" size="sm" onClick={onClose}>Back to today</Button>}
      </div>

      {load.phase === 'loading' && <p role="status" className="text-sm text-fg-subtle">Opening this day…</p>}
      {load.phase === 'error' && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm text-danger">
          <p>{load.message}</p>
          <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      )}
      {load.phase === 'elsewhere' && (
        <div role="note" className="flex flex-col items-start gap-2 text-sm text-fg-muted">
          <p>This day is kept in a different place in your Diary, so it cannot be changed here without making a second copy. You can read it below, or find its file in Files.</p>
          <Button variant="outline" size="sm" onClick={() => go('diary', 'files')}>Open Files</Button>
        </div>
      )}

      {load.phase === 'ready' && (
        <>
          {restored && (
            <p role="note" className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg-muted">
              Your unsaved writing from earlier is back. Save it, or discard it to go back to what is saved.
            </p>
          )}
          <div className="-mx-3 rounded-lg bg-elevated p-3 shadow-raised">
            <Textarea
              ref={box}
              value={text}
              readOnly={busy}
              onChange={(e) => { setText(e.target.value); if (status === 'Saved.') setStatus(''); }}
              placeholder={day === today ? 'Start writing…' : 'Write about this day…'}
              aria-label="Diary entry"
              className="min-h-40 px-0 font-display font-display-body text-prose"
            />
          </div>

          {failure && (
            <div role="alert" className="flex flex-col gap-2 text-sm text-danger">
              <p>{failure.message}</p>
              {failure.kind === 'unsure' && <Button variant="outline" size="sm" className="self-start" disabled={busy} onClick={() => setAttempt((n) => n + 1)}>Reload this day to check</Button>}
            </div>
          )}
          {conflict && (
            <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 text-sm">
              {stored ? (
                <>
                  <p className="font-medium text-fg">What is saved now</p>
                  <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-fg-muted">{dayBody(stored.content ?? '', day) || 'Nothing is written for this day.'}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setAsk('useSaved')}>Use the saved version</Button>
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setAsk('keepMine')}>Keep mine and replace it</Button>
                  </div>
                </>
              ) : <Button variant="outline" size="sm" className="self-start" disabled={busy} onClick={() => setAttempt((n) => n + 1)}>Reload this day</Button>}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={busy || !dirty || conflict} onClick={onSave}>{busy ? 'Saving…' : 'Save entry'}</Button>
            <span role="status" className="text-sm text-fg-muted">
              {status || (dirty ? 'Not saved yet.' : saved.trim() ? 'Saved.' : '')}
            </span>
            <div className="flex-1" />
            {dirty && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAsk('discard')}>Discard changes</Button>}
          </div>
        </>
      )}

      <AlertDialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask === 'clear' ? 'Clear this day?' : ask === 'discard' ? 'Discard your changes?' : ask === 'useSaved' ? 'Use the saved version?' : 'Replace the saved version?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {ask === 'clear' && 'The box is empty, so saving removes everything written for this day.'}
              {ask === 'discard' && 'Your unsaved text will be thrown away and the box goes back to what is saved.'}
              {ask === 'useSaved' && 'Your text in the box is replaced by what is saved. It cannot be brought back.'}
              {ask === 'keepMine' && 'What is saved for this day is replaced by the text in the box. It cannot be brought back.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              const what = ask; setAsk(null);
              if (what === 'clear') void save();
              else if (what === 'discard') discard();
              else if (what === 'useSaved') useSaved();
              else if (what === 'keepMine') keepMine();
            }}>
              {ask === 'clear' ? 'Clear the day' : ask === 'discard' ? 'Discard' : ask === 'useSaved' ? 'Use saved version' : 'Replace it'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
