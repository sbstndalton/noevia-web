import { useEffect, useMemo, useRef, useState } from 'react';
import { plainError } from '../lib/errors';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { Column, SurfaceLayout } from '../shell/SurfaceLayout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { go, useSubroute } from '../shell/routes';
import { ImportOfferNote, StorageBanner, StorageCard, useStorageHealth } from './DiaryStorage';
import { Later, lazyNamed } from '../shell/lazy';

// The Files workspace, Sharing and Extras are fetched when their tab is first opened; the journal itself is the first thing the Diary shows.
const DiaryFiles = lazyNamed(() => import('./DiaryFiles'), 'DiaryFiles');
const DiaryShare = lazyNamed(() => import('./DiaryShare'), 'DiaryShare');
const DiaryExtras = lazyNamed(() => import('./DiaryExtras'), 'DiaryExtras');
import { NoeviaMark } from '../components/NoeviaMark';
import { useSession } from '../data/session';
import { dayBody, dayTitle, isDayId, listDraftDays, writeDraft } from '../lib/diary-model';
import { fetchDiaryMonth, fetchDiarySource } from '../../shared/api';
import { localDay, splitDays } from '../../shared/diary-data';
import { MarkdownPreview } from '../../shared/markdown-preview';
import { DiaryEditor } from './DiaryEditor';
import { safeSession, type SafeStorage } from '../../shared/safe-storage';

const TABS = ['journal', 'files', 'sharing', 'extras', 'storage'];

function draftStore(): SafeStorage {
  return safeSession;
}

/**
 * The Diary: write today's entry (or any other day) and save it, and read what you have written, month by month. The months
 * come from the server (GET /api/diary/source) and each month's text from GET /api/diary/today?month=; saving goes through
 * the Diary's own file routes (see DiaryEditor). Nothing is invented and no entry text is logged.
 */
export function DiarySurface() {
  const userId = useSession().user.id;
  const today = useMemo(() => localDay(), []);
  const [editing, setEditing] = useState(today);
  const [editorOpen, setEditorOpen] = useState(false);
  const [drafts, setDrafts] = useState<string[]>([]);
  const [discardDay, setDiscardDay] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const [months, setMonths] = useState<{ id: string; label: string }[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [days, setDays] = useState<[string, string][] | null>(null);
  const [error, setError] = useState('');
  const [monthError, setMonthError] = useState('');
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState('');
  const justSaved = useRef<string | null>(null);
  const sub = useSubroute();
  const tab = TABS.includes(sub) ? sub : 'journal';
  const setTab = (t: string) => go('diary', t === 'journal' ? undefined : t);
  // Storage health: read when the Diary opens, on focus, and after a save (revision). A copy of the old Diary also moves the months.
  const [revision, setRevision] = useState(0);
  const storage = useStorageHealth(revision);
  // The Files tab is built the first time it is opened, and then kept (hidden) so an open file and its unsaved text are not torn down.
  const [filesSeen, setFilesSeen] = useState(false);
  useEffect(() => { if (tab === 'files') setFilesSeen(true); }, [tab]);

  // Unsaved writing kept in this tab for days other than the one open: offered back after a reload.
  useEffect(() => {
    const store = draftStore();
    setDrafts(store ? listDraftDays(store, userId).filter((d) => d !== editing) : []);
  }, [userId, editing, discardDay]);

  useEffect(() => {
    let live = true;
    fetchDiarySource().then((r) => {
      if (!live) return;
      const rows = [...new Map(r.months.map((m) => [m.id, m])).values()].sort((a, b) => b.id.localeCompare(a.id));
      setMonths(rows);
      setOpen((cur) => cur ?? rows[0]?.id ?? null);
    }).catch((e: unknown) => { if (live) setError(plainError(e, 'Could not read your Diary right now.')); });
    return () => { live = false; };
  }, [tick]);
  useEffect(() => {
    if (!open) { setDays(null); return; }
    let live = true;
    setDays(null);
    setMonthError('');
    fetchDiaryMonth(open)
      .then((c) => {
        if (!live) return;
        const rows = Object.entries(splitDays(c.todayLog ?? '')).sort((a, b) => b[0].localeCompare(a[0]));
        setDays(rows);
        // A saved day that the month does not list yet is said out loud rather than left to look lost.
        const day = justSaved.current;
        justSaved.current = null;
        setNotice(day && day.startsWith(open) && !rows.some(([d]) => d === day) ? 'Saved. It is not in this month’s list yet; it can take a moment to appear.' : '');
      })
      .catch((e: unknown) => { if (live) setMonthError(plainError(e, 'Could not read that month right now.')); });
    return () => { live = false; };
  }, [open, tick]);

  const saved = async (day: string) => {
    justSaved.current = day;
    setOpen(day.slice(0, 7));
    setTick((n) => n + 1);
    setRevision((n) => n + 1);
  };
  const forget = (day: string) => {
    const store = draftStore();
    if (store) writeDraft(store, userId, day, null);
    setDiscardDay(null);
  };

  return (
    <SurfaceLayout title="Diary">
      <Column width={tab === 'files' ? 'page' : 'diary'} className="flex flex-col gap-6 py-12">
        <div className="flex flex-col gap-1">
          <span className="mb-2 flex items-center gap-2 text-xs text-fg-subtle"><NoeviaMark tone="mono" className="size-4" />Private journal</span>
          <h1 className="font-display font-display-greeting text-display">Diary</h1>
          <p className="text-base text-fg-muted">Write today’s entry, or read and change what you wrote before.</p>
        </div>

        <StorageBanner storage={storage} />
        {tab !== 'storage' && <ImportOfferNote storage={storage} onOpen={() => setTab('storage')} />}

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="max-w-full overflow-x-auto">
            <TabsTrigger value="journal">Journal</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
            <TabsTrigger value="sharing">Sharing</TabsTrigger>
            <TabsTrigger value="extras">Extras</TabsTrigger>
            <TabsTrigger value="storage">Storage</TabsTrigger>
          </TabsList>
          {filesSeen && (
            <TabsContent value="files" forceMount className="data-[state=inactive]:hidden">
              <Later><DiaryFiles userId={userId} storage={storage} active={tab === 'files'} /></Later>
            </TabsContent>
          )}
          <TabsContent value="sharing"><Later><DiaryShare /></Later></TabsContent>
          <TabsContent value="extras"><Later><DiaryExtras /></Later></TabsContent>
          <TabsContent value="storage"><StorageCard storage={storage} onCopied={() => { setTick((n) => n + 1); setRevision((n) => n + 1); }} /></TabsContent>
          {/* The journal stays mounted while another tab is open, so a half-written entry is never torn down. */}
          <TabsContent value="journal" forceMount className="flex flex-col gap-6 data-[state=inactive]:hidden">
        {drafts.map((d) => (
          <div key={d} role="note" className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg-muted">
            <span className="flex-1">You have unsaved writing for {dayTitle(d, today)}.</span>
            <Button size="sm" variant="outline" onClick={() => setEditing(d)}>Continue it</Button>
            <Button size="sm" variant="ghost" onClick={() => setDiscardDay(d)}>Discard</Button>
          </div>
        ))}

        <DiaryEditor
          key={editing}
          userId={userId}
          day={editing}
          today={today}
          onSaved={saved}
          onOpen={setEditorOpen}
          onClose={editing === today ? undefined : () => setEditing(today)}
        />

        <form
          className="flex flex-wrap items-center gap-2 text-sm text-fg-muted"
          onSubmit={(e) => { e.preventDefault(); if (isDayId(pick) && pick <= today) { setEditing(pick); setPick(''); } }}
        >
          <label htmlFor="diary-other-day">Write for another day</label>
          <Input id="diary-other-day" type="date" value={pick} max={today} onChange={(e) => setPick(e.target.value)} className="w-auto" />
          <Button type="submit" size="sm" variant="outline" disabled={!isDayId(pick) || pick > today}>Open day</Button>
        </form>

        <div className="flex flex-col gap-4 border-t border-border pt-6">
          <h2 className="text-sm font-medium text-fg">Your entries</h2>
          {notice && <p role="status" className="text-sm text-fg-muted">{notice}</p>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {monthError && <p role="alert" className="text-sm text-danger">{monthError}</p>}
          {!error && months === null && <p className="text-sm text-fg-subtle">Reading your Diary…</p>}
          {months?.length === 0 && <p className="text-sm text-fg-subtle">No Diary entries yet.</p>}
          {months && months.length > 0 && (
            <div role="radiogroup" aria-label="Month" className="flex flex-wrap gap-1.5">
              {months.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={open === m.id} onClick={() => setOpen(m.id)}
                  className={cn('inline-flex h-7 items-center rounded-full border px-3 text-xs transition-colors duration-instant', open === m.id ? 'border-transparent bg-selected font-medium text-fg' : 'border-border text-fg-muted hover:border-border-strong hover:text-fg')}>
                  {m.label}
                </button>
              ))}
            </div>
          )}
          {open && days === null && !error && !monthError && <p className="text-sm text-fg-subtle">Reading that month…</p>}
          {days?.length === 0 && <p className="text-sm text-fg-subtle">Nothing written in this month.</p>}
          {days?.filter(([day]) => !(editorOpen && day === editing)).map(([day, text]) => (
            <article key={day} className="flex flex-col gap-1.5 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-fg-muted">{dayTitle(day, today)}</h3>
                <Button size="sm" variant="ghost" aria-label={`Edit ${dayTitle(day, today)}`} onClick={() => setEditing(day)}>Edit</Button>
              </div>
              <div className="break-words text-prose text-fg"><MarkdownPreview text={dayBody(text, day)} /></div>
            </article>
          ))}
        </div>
          </TabsContent>
        </Tabs>

        <AlertDialog open={discardDay !== null} onOpenChange={(o) => { if (!o) setDiscardDay(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard this unsaved writing?</AlertDialogTitle>
              <AlertDialogDescription>{discardDay ? `Your unsaved text for ${dayTitle(discardDay, today)} will be thrown away. What is already saved is not touched.` : ''}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction onClick={() => { if (discardDay) forget(discardDay); }}>Discard</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Column>
    </SurfaceLayout>
  );
}
