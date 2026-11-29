import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '../components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { readConversationsFile } from '../../components/data/readExport';
import { restorePatch } from '../../chat-archive';
import { downloadConversations, fetchRetention, importConversations, importSummary, saveRetention, type Retention } from '../data/account-data';
import { useWorkspace, type ChatRow } from '../data/workspace';
import { plainError } from '../lib/errors';
import { Choice, Row, Section } from './SettingsPanes';

// G5 Your data: export, import, how long chats are kept, and archived chats. For every member; every request is
// classic's own (components/data/DataSettings, RetentionSetting, ArchivedChats) and belongs to the signed-in person.
// Automatic deletion is off by default. Choosing a period always opens a confirmation that says how many chats would
// go right now and that it cannot be undone; turning it off needs no confirmation because it deletes nothing.

const ARCHIVE_SHOWN = 10;
const EXPORT_FAILED = 'The export did not work. Nothing was changed. Try again.';
const IMPORT_FAILED = 'The import did not work. Nothing was added. Try again.';
const NOT_AN_EXPORT = 'That file is not a Noevia conversations export. Choose the ZIP you exported from Noevia, or its conversations.json.';

type Pending = { days: number; count: number };

const ago = (ms?: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' }) : 'unknown');

export function DataPane() {
  return (
    <>
      <ExportImport />
      <RetentionSection />
      <ArchivedSection />
    </>
  );
}

function ExportImport() {
  const { refresh } = useWorkspace();
  const picker = useRef<HTMLInputElement>(null);
  const busyNow = useRef(false);
  const [busy, setBusy] = useState<'' | 'export' | 'import'>('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (kind: 'export' | 'import', task: () => Promise<string>, failed: string) => {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(kind);
    setMessage(null);
    try { setMessage({ ok: true, text: await task() }); }
    catch (e) { setMessage({ ok: false, text: plainError(e, failed) }); }
    finally { busyNow.current = false; setBusy(''); if (picker.current) picker.current.value = ''; }
  };

  const doImport = (file: File) => run('import', async () => {
    const text = await readConversationsFile(file);
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new Error(NOT_AN_EXPORT); }
    const result = await importConversations(parsed);
    await refresh().catch(() => undefined);
    return importSummary(result);
  }, IMPORT_FAILED);

  return (
    <Section title="Take your chats with you, or bring chats in" hint="Your chats are yours. Nothing here reaches other accounts.">
      <Row label="Export my chats" hint="Downloads a ZIP with every chat as a text file, grouped by project, plus one file with everything. The assistant's thinking is not included. Diary files have their own export in the Diary.">
        <Button variant="secondary" disabled={busy !== ''} onClick={() => void run('export', async () => `Downloaded ${await downloadConversations()}.`, EXPORT_FAILED)}>
          {busy === 'export' ? 'Preparing…' : 'Export'}
        </Button>
      </Row>
      <Row label="Import chats" hint="Choose an export ZIP or its conversations file. Chats are added, never replaced: ones already here are skipped, and missing projects are created.">
        <input
          ref={picker}
          type="file"
          hidden
          accept=".zip,.json,application/zip,application/json"
          aria-label="Conversations file"
          onChange={(e) => { const file = e.currentTarget.files?.[0]; if (file) void doImport(file); }}
        />
        <Button variant="secondary" disabled={busy !== ''} onClick={() => picker.current?.click()}>{busy === 'import' ? 'Importing…' : 'Choose a file…'}</Button>
      </Row>
      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}
    </Section>
  );
}

function RetentionSection() {
  const { refresh } = useWorkspace();
  const [state, setState] = useState<Retention | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyNow = useRef(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    try {
      const s = await fetchRetention();
      if (mine === asked.current) { setState(s); setLoadError(''); }
    } catch (e) {
      if (mine === asked.current) setLoadError(plainError(e, 'How long chats are kept could not be loaded. Try again.'));
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); return () => { asked.current += 1; }; }, [load]);

  const apply = async (days: number, confirmDeletes: number) => {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const { deleted } = await saveRetention(days, confirmDeletes);
      setMessage({
        ok: true,
        text: days
          ? `Chats not touched for ${days} days are now deleted automatically.${deleted ? ` ${deleted} ${deleted === 1 ? 'chat was' : 'chats were'} deleted just now.` : ''} Pinned chats are kept.`
          : 'Automatic deletion is off. Old chats are kept.',
      });
      if (deleted) await refresh().catch(() => undefined);
    } catch (e) {
      setMessage({ ok: false, text: plainError(e, 'That did not save. Try again.') });
      // A refused or half-finished sweep may already have deleted chats: show what is there now.
      await refresh().catch(() => undefined);
    } finally {
      await load();
      busyNow.current = false;
      setBusy(false);
      setPending(null);
    }
  };

  // Count again at the moment of choosing: chats may have aged or arrived since the page loaded.
  const choose = async (days: number) => {
    if (busyNow.current || !state || days === state.days) return;
    if (days === 0) { await apply(0, 0); return; }
    busyNow.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const fresh = await fetchRetention();
      setState(fresh);
      setPending({ days, count: fresh.preview[String(days)] || 0 });
    } catch (e) {
      setMessage({ ok: false, text: plainError(e, 'Could not check how many chats this would delete, so nothing was changed. Try again.') });
    } finally { busyNow.current = false; setBusy(false); }
  };

  const periods = state ? (state.days && !state.periods.includes(state.days) ? [...state.periods, state.days].sort((a, b) => a - b) : state.periods) : [];
  const options: (readonly [string, string])[] = [['0', 'Never'], ...periods.map((d) => [String(d), `After ${d} days`] as const)];

  return (
    <Section title="Delete old chats automatically" hint="Off by default: your chats are kept until you delete them.">
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{loadError}</p>
          <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {loading && !state && !loadError && <p role="status" className="text-xs text-fg-subtle">Loading…</p>}
      <Choice label="Delete chats I have not touched for" value={state ? String(state.days) : ''} disabled={!state || busy} options={options} onChange={(v) => void choose(Number(v))} />
      <p className="rounded-lg border border-warning p-3 text-xs text-fg-muted">
        Careful: chats that are older than the time you choose are deleted <strong>for good</strong>, on every device, and this cannot be undone.
        Pinned chats are always kept. Archived chats are not kept. Export your chats first if you want a copy.
      </p>
      {state && state.days > 0 && <p className="text-xs text-fg-muted">Right now: chats not touched for {state.days} days are deleted automatically.</p>}
      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}

      <AlertDialog open={!!pending} onOpenChange={(o) => { if (!o) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete old chats automatically?</AlertDialogTitle>
            <AlertDialogDescription>
              {pending && (
                <>
                  Any chat you have not touched for {pending.days} days will be deleted for good, on every device, from now on. Pinned chats are kept; archived chats are not.{' '}
                  {pending.count > 0
                    ? <strong>{pending.count} {pending.count === 1 ? 'chat is' : 'chats are'} that old and will be deleted right now.</strong>
                    : 'No chat is that old yet, so nothing is deleted today.'}{' '}
                  This cannot be undone.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my chats</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => { const p = pending; setPending(null); if (p) void apply(p.days, p.count); }}>
              {pending && pending.count > 0 ? `Turn on and delete ${pending.count}` : 'Turn on'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

function ArchivedSection() {
  const { chats, projects, loaded, error, patchChat } = useWorkspace();
  const [shown, setShown] = useState(ARCHIVE_SHOWN);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const archived = chats.filter((c) => c.archived);
  const where = (c: ChatRow) => projects.find((p) => p.id === c.projectId)?.name;

  const restore = async (c: ChatRow) => {
    if (busy) return;
    setBusy(c.id);
    setMessage(null);
    try {
      await patchChat(c, restorePatch());
      setMessage({ ok: true, text: `“${c.title || 'Untitled chat'}” is back in your chat list.` });
    } catch (e) {
      setMessage({ ok: false, text: plainError(e, 'That chat could not be restored. Try again.') });
    } finally { setBusy(''); }
  };

  return (
    <Section title="Archived chats" hint="Hidden from your chat list but kept until you delete them. Restore one to bring it back. To delete an archived chat, use “Archived chats” at the bottom of your chat list.">
      {!loaded && <p role="status" className="text-xs text-fg-subtle">Loading…</p>}
      {loaded && error && <p role="alert" className="text-xs text-danger">Your chats could not be loaded, so archived chats cannot be shown right now.</p>}
      {loaded && !error && archived.length === 0 && <p className="text-xs text-fg-subtle">No archived chats. Archive a chat from its menu in your chat list to tidy it away.</p>}
      {archived.length > 0 && <p className="text-xs text-fg-muted">{archived.length} archived {archived.length === 1 ? 'chat' : 'chats'}.</p>}
      <ul aria-label="Archived chats" className="flex flex-col gap-2">
        {archived.slice(0, shown).map((c) => (
          <li key={`${c.projectId ?? ''}/${c.id}`}>
            <Row label={c.title || 'Untitled chat'} hint={`${where(c) ? `${where(c)} · ` : ''}Last used ${ago(c.updatedAt)}`}>
              <Button size="sm" variant="secondary" disabled={!!busy} aria-label={`Restore ${c.title || 'untitled chat'}`} onClick={() => void restore(c)}>{busy === c.id ? 'Restoring…' : 'Restore'}</Button>
            </Row>
          </li>
        ))}
      </ul>
      {archived.length > shown && <Button size="sm" variant="ghost" className="self-start" onClick={() => setShown((n) => n + ARCHIVE_SHOWN)}>Show {Math.min(ARCHIVE_SHOWN, archived.length - shown)} more</Button>}
      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}
    </Section>
  );
}
