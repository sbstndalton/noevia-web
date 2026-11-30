import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { plainError } from '../lib/errors';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { commitStorageImport, fetchStorageKind, fetchStorageStatus, previewStorageImport } from '../data/diary-api';
import {
  backupLine, healthOf, importConsequence, plural, showsImportOffer, sizeText, storageNotice,
  type Health, type ImportPreview,
} from '../lib/diary-storage-model';
import { storagePollDelayMs } from '../../shared/diary-storage-poll';
import { ShellContext } from '../shell/shell-context';

/**
 * Watches whether the Diary's storage answers (GET /api/diary/storage-status). It reads once when the Diary opens, again when
 * the tab comes back into view or gets focus, and after `revision` changes (a save). It keeps reading only while a backup is
 * pending or failed, or while the read itself keeps failing, and then with a growing wait (classic's own rules, reused from
 * src/diary-storage-poll.ts). A hidden tab reads nothing, and leaving the Diary stops it.
 */
export function useStorageHealth(revision: number) {
  const [health, setHealth] = useState<Health>({ state: 'checking' });
  const [kind, setKind] = useState<string | null>(null);
  const [kick, setKick] = useState(0);
  const checkNow = useCallback(() => setKick((n) => n + 1), []);
  useEffect(() => {
    let stopped = false, running = false, failures = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let current: Health = { state: 'checking' };
    const visible = () => document.visibilityState !== 'hidden';
    const delay = () => {
      const status = current.state === 'ok' || current.state === 'slow' ? current.status : null;
      return storagePollDelayMs(status, visible(), failures);
    };
    const reschedule = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      const ms = delay();
      if (ms !== null && !stopped) timer = setTimeout(() => void poll(), ms);
    };
    async function poll() {
      if (running || stopped) return;
      running = true;
      const t0 = Date.now();
      try {
        const status = await fetchStorageStatus();
        failures = 0;
        current = healthOf(status, Date.now() - t0);
      } catch { failures += 1; current = healthOf(null, 0); }
      finally { running = false; }
      if (!stopped) { setHealth(current); reschedule(); }
    }
    const onWake = () => { if (!stopped && visible()) void poll(); else reschedule(); };
    void poll();
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [revision, kick]);
  useEffect(() => {
    let live = true;
    void fetchStorageKind().then((k) => { if (live) setKind(k); });
    return () => { live = false; };
  }, [revision, kick]);
  return { health, kind, checkNow };
}
export type StorageHealth = ReturnType<typeof useStorageHealth>;

/** The warning over the Diary: shown only when the storage is down, slow, or its backup is failing. */
export function StorageBanner({ storage }: { storage: StorageHealth }) {
  const openSettings = useContext(ShellContext)?.openSettings;
  const n = storageNotice(storage.health);
  if (!n) return null;
  return (
    <div role="alert" className={cn('flex flex-col gap-2 rounded-md border px-3 py-3 text-sm', n.tone === 'danger' ? 'border-danger text-fg' : 'border-border-strong bg-surface text-fg')}>
      <p className="flex items-start gap-2 font-medium"><AlertTriangle className={cn('mt-0.5 size-4 shrink-0', n.tone === 'danger' ? 'text-danger' : 'text-fg-muted')} aria-hidden />{n.title}</p>
      <p className="text-fg-muted">{n.body}</p>
      <p className="text-fg-muted">{n.hint}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={storage.checkNow}>Check again</Button>
        {openSettings && <Button size="sm" variant="ghost" onClick={() => openSettings('Integrations')}>Open storage settings</Button>}
      </div>
    </div>
  );
}

/** One line pointing at the copy offer, shown over the Diary while it applies. */
export function ImportOfferNote({ storage, onOpen }: { storage: StorageHealth; onOpen: () => void }) {
  const status = storage.health.state === 'ok' || storage.health.state === 'slow' ? storage.health.status : null;
  if (!showsImportOffer(status?.mode, storage.kind)) return null;
  return (
    <div role="note" className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg-muted">
      <span className="flex-1">Your Diary still uses its original storage on this server. You can copy it into Noevia’s own storage.</span>
      <Button size="sm" variant="outline" onClick={onOpen}>Look at the copy</Button>
    </div>
  );
}

/** Where the Diary is kept, its backup, and (for an old Diary on the server's own disk) the copy into Noevia's storage. */
export function StorageCard({ storage, onCopied }: { storage: StorageHealth; onCopied: () => void }) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [ask, setAsk] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const status = storage.health.state === 'ok' || storage.health.state === 'slow' ? storage.health.status : null;
  const offer = showsImportOffer(status?.mode, storage.kind);

  const look = async () => {
    setBusy(true); setError(''); setDone('');
    try { const p = await previewStorageImport(); if (live.current) setPreview(p); }
    catch (e) { if (live.current) setError(plainError(e, 'Could not look at the old files right now. Nothing was copied. Try again in a moment.')); }
    finally { if (live.current) setBusy(false); }
  };
  const copy = async () => {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      await commitStorageImport(preview.fingerprint);
      if (!live.current) return;
      setDone(`Copied ${plural(preview.fileCount, 'file', 'files')}. Your Diary now saves in Noevia’s own storage.`);
      setPreview(null);
      storage.checkNow(); onCopied();
    } catch (e) { if (live.current) setError(plainError(e, 'The copy did not finish. Your original files are unchanged. Look at the files again and retry.')); }
    finally { if (live.current) setBusy(false); }
  };

  return (
    <section aria-label="Where your Diary is kept" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 text-sm">
      <h2 className="text-sm font-medium text-fg">Where your Diary is kept</h2>
      {storage.health.state === 'checking' && <p role="status" className="text-fg-subtle">Checking the storage…</p>}
      {storage.health.state === 'down' && <p className="text-fg-muted">Noevia could not check the storage just now. See the notice above.</p>}
      {status?.mode === 'managed' && (
        <>
          <p className="text-fg">Saved in Noevia’s own storage.</p>
          <p role="status" className="text-fg-muted">{backupLine(status)}</p>
          {status.lastBackedUp && <p className="text-fg-subtle">Last backed up {new Date(status.lastBackedUp * 1000).toLocaleString()}.</p>}
        </>
      )}
      {status?.mode === 'legacy' && (
        <>
          <p className="text-fg">Your Diary still uses its original storage{storage.kind === 'local' ? ' on this server' : ''}.</p>
          {!offer && <p className="text-fg-muted">It is kept in the storage you connected under Settings, so there is nothing to copy here.</p>}
        </>
      )}
      {done && <p role="status" className="text-fg">{done}</p>}

      {offer && !preview && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-fg-muted">Copy it into Noevia so your Diary no longer depends on the old storage. You see which files are copied first, and your originals stay as they are.</p>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void look()}>{busy ? 'Checking the files…' : 'Look at the files to copy'}</Button>
        </div>
      )}
      {offer && preview && (
        <div className="flex flex-col gap-2">
          <p className="text-fg">{plural(preview.fileCount, 'file', 'files')} ({sizeText(preview.bytes)}) ready to copy.</p>
          <details className="text-fg-muted">
            <summary className="cursor-pointer text-fg">See the files</summary>
            <ul className="mt-2 max-h-48 list-none overflow-y-auto break-all text-xs">
              {preview.files.slice(0, 200).map((f) => <li key={f.path}>{f.path}</li>)}
              {preview.files.length > 200 && <li>…and {preview.files.length - 200} more.</li>}
            </ul>
          </details>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => setAsk(true)}>Copy and use Noevia’s storage</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPreview(null)}>Not now</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}

      <AlertDialog open={ask} onOpenChange={(o) => { if (!o) setAsk(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Copy your Diary into Noevia?</AlertDialogTitle>
            <AlertDialogDescription>{preview ? importConsequence(preview) : ''}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setAsk(false); void copy(); }}>Copy and switch</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
