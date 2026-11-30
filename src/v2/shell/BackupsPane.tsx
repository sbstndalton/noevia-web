import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { Button, buttonVariants } from '../components/ui/button';
import { Textarea } from '../components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { formatBytes } from '../../shared/number-format';
import { appLocale } from '../../shared/user-preferences';
import { useSession } from '../data/session';
import {
  RECOVERY_KEY_URL, connectDrive, copyToDrive, disconnectDrive, fetchBackupStatus, fetchRecoveryKey, runBackup, startNewStore,
  verifyBackup, type BackupStatus, type GoogleState,
} from '../data/backup-api';
import { plainError } from '../lib/errors';
import { Section } from './SettingsPanes';


// G16 Backups: administrator-only Settings page. Guarded twice like Members: the Settings dialog does not list it for
// anyone else, and the pane renders nothing (and sends no /api/admin/* request) unless the account is an administrator.
// Everything here is classic's Settings > Backups on the same routes. Classic has no "restore" button (a restore is done
// from the server, with the recovery key); what it has, and what is here, is "test restore", which checks that a sample
// can be restored and changes nothing that is live.

const when = (ms?: number | null) => (ms ? new Date(ms).toLocaleString(appLocale()) : 'Never');
const size = (n: number) => formatBytes(n, appLocale());
/** A server message is shown only when it reads like a sentence for a person. */
const sentence = (text: string | undefined, fallback: string) => (text ? plainError(new Error(text), fallback) : fallback);
const plural = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

/** Why backups cannot run, in plain words; null when they can. */
function reasonText(s: BackupStatus): string | null {
  if (!s.reason && !s.reasonCode) return null;
  if (s.reasonCode === 'off') return 'Off-site backups are switched off. Turn them on under Settings > Features.';
  if (s.reasonCode === 'notConfigured') return 'Backups are not set up on this server yet. Whoever installed it needs to choose where backups go and give them a key.';
  if (s.reasonCode === 'keyUnusable') return 'Backups are paused because the backup key cannot be used. Check that the key file on the server exists and is valid.';
  return sentence(s.reason ?? undefined, 'Backups are not ready yet.');
}

const DURING: Record<string, string> = { backup: 'a backup', 'restore test': 'a restore check', 'copy to Google Drive': 'a copy to Google Drive' };

/** The destination's own wording (a folder, a bucket); the server's text, or "not set up". */
function destinationText(s: BackupStatus): string {
  if (s.destinationFolder) return s.destinationFolder.mirror ? `${s.destinationFolder.path}, also copied to ${s.destinationFolder.mirror}` : s.destinationFolder.path;
  return s.destination || 'Not set up';
}

/** How the last copy to Google Drive went, in plain words, and whether it needs attention. */
function driveCopyText(g: GoogleState): { text: string; bad: boolean } {
  const c = g.copy;
  if (!c || c.state === 'unknown') return { text: 'Nothing copied yet. The first copy happens after the next backup.', bad: false };
  if (c.state === 'ok') return { text: `Last copied ${when(c.at)}.`, bad: false };
  if (c.state === 'waiting') return { text: 'Waiting for the next backup to copy.', bad: false };
  return { text: `${sentence(c.message, 'The last copy to Drive did not work. Try "Copy to Drive now".')}${c.at ? ` (${when(c.at)})` : ''}`, bad: true };
}

/** One fact: a label and its value. Wraps instead of overflowing at phone width. */
function Fact({ label, children, bad }: { label: string; children: React.ReactNode; bad?: boolean }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 rounded-lg border border-border bg-surface p-3">
      <dt className="w-40 shrink-0 text-xs text-fg-subtle">{label}</dt>
      <dd className={`min-w-0 flex-1 basis-48 break-words text-sm ${bad ? 'text-danger' : 'text-fg'}`}>{children}</dd>
    </div>
  );
}

export function BackupsPane() {
  const { user } = useSession();
  if (user.role !== 'admin') return null;
  return <Backups />;
}

export type Working = '' | 'run' | 'verify' | 'newStore' | 'copy' | 'disconnect' | 'connect' | 'cancel';
type Confirm = 'newStore' | 'disconnect' | null;

function Backups() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loadError, setLoadError] = useState('');
  const [working, setWorking] = useState<Working>('');
  const workingNow = useRef<Working>('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const next = await fetchBackupStatus();
      if (mine === asked.current) { setStatus(next); setLoadError(''); }
    } catch (e) {
      if (mine === asked.current) setLoadError(plainError(e, 'The backup status could not be loaded. Try again.'));
    }
  }, []);
  useEffect(() => { void load(); return () => { asked.current += 1; }; }, [load]);

  // While the server is busy with a backup, or Google is waiting for an approval, look again every few seconds.
  const serverBusy = !!status?.busy;
  const drivePending = status?.google?.state === 'pending';
  useEffect(() => {
    if (!serverBusy && !drivePending) return;
    const timer = window.setInterval(() => { void load(); }, drivePending ? 3000 : 5000);
    return () => window.clearInterval(timer);
  }, [serverBusy, drivePending, load]);

  /** One action at a time. The status is read again afterwards so the page shows what the server holds. */
  const act = async (kind: Exclude<Working, ''>, action: () => Promise<unknown>, done: string, failed: string) => {
    if (workingNow.current) return;
    workingNow.current = kind;
    setWorking(kind);
    setMessage(null);
    asked.current += 1; // an older status read must not overwrite the result of this action
    try {
      await action();
      setMessage({ ok: true, text: done });
    } catch (e) {
      setMessage({ ok: false, text: plainError(e, failed) });
    } finally {
      workingNow.current = '';
      setWorking('');
      void load();
    }
  };

  const locked = !!working || serverBusy;
  const g = status?.google ?? null;
  const reason = status ? reasonText(status) : null;
  const lastBackup = status?.lastBackup;
  const skipped = lastBackup?.skipped ?? 0;
  const emptyDestination = !!status?.lastError?.message?.startsWith('The backup destination is empty');
  const failures = status?.backupRetry?.failures ?? 0;
  const unreadable = status?.unreadableSnapshots ?? 0;

  return (
    <>
      <p className="text-sm text-fg-muted">Encrypted copies of everything on this server: accounts, projects, chats, settings and the Diary. Files are encrypted here before they leave, so whoever stores the copies cannot read them. Keep the recovery key safe: without it, nothing can be restored.</p>

      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{loadError}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {!status && !loadError && <p role="status" className="text-xs text-fg-subtle">Loading backup status…</p>}

      {status && (
        <>
          {reason && <p role="status" className="rounded-lg border border-warning px-3 py-2 text-sm text-warning">{reason}</p>}
          {lastBackup?.incomplete && <p role="status" className="text-xs text-warning">{skipped > 0 ? `The last backup is incomplete: ${plural(skipped, 'file', 'files')} could not be copied and ${skipped === 1 ? 'was' : 'were'} left out.` : 'The last backup is incomplete: some files could not be copied and were left out.'}</p>}
          {unreadable > 0 && <p role="status" className="text-xs text-warning">{plural(unreadable, 'earlier backup', 'earlier backups')} could not be read, so old backups are not being cleared away until that is sorted out.</p>}
          {status.waitingForQuietWindow && <p role="status" className="text-xs text-fg-muted">The scheduled backup is waiting for a quiet moment.</p>}
          {failures > 0 && <p role="status" className="text-xs text-warning">The last {plural(failures, 'backup', 'backups')} did not work. Noevia will try again by itself.</p>}

          <Section title="Backup status">
            <dl className="flex flex-col gap-2">
              <Fact label="Where backups go">{destinationText(status)}</Fact>
              <Fact label="How often">{status.scheduleHour === undefined ? (status.schedule || 'Not set') : `Every day at ${String(status.scheduleHour).padStart(2, '0')}:00`}</Fact>
              <Fact label="How long they are kept">{status.retentionPolicy ? `${status.retentionPolicy.daily} daily, ${status.retentionPolicy.weekly} weekly, ${status.retentionPolicy.monthly} monthly` : (status.retention || 'Not set')}</Fact>
              <Fact label="Backups stored">{status.snapshots === null ? 'Not known right now' : String(status.snapshots)}</Fact>
              <Fact label="Last backup">{lastBackup ? `${when(lastBackup.at)}: ${plural(lastBackup.files, 'file', 'files')}, ${size(lastBackup.uploadedBytes)} sent` : 'Never'}</Fact>
              <Fact label="Last restore check">{status.lastVerify ? `Passed ${when(status.lastVerify.verifiedAt)}: ${plural(status.lastVerify.files, 'file', 'files')} restored and checked` : 'Never checked'}</Fact>
              {status.lastError && <Fact label="Last problem" bad>{`${when(status.lastError.at)}, during ${DURING[status.lastError.during] ?? 'a backup task'}: ${sentence(status.lastError.message, 'It did not finish. Try again.')}`}</Fact>}
            </dl>
            {(serverBusy || working === 'run' || working === 'verify') && (
              <p role="status" className="text-xs text-fg-muted">{status.busy === 'verify' || working === 'verify' ? 'Checking a restore. This can take a few minutes.' : 'Backing up. This can take a few minutes. You can leave this page open or come back later.'}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button disabled={!status.ready || locked} onClick={() => void act('run', runBackup, 'The backup finished. The status above is up to date.', 'The backup did not finish. Try again.')}>{working === 'run' ? 'Backing up…' : 'Back up now'}</Button>
              <Button variant="secondary" disabled={!status.ready || locked} onClick={() => void act('verify', verifyBackup, 'The restore check finished. See "Last restore check" above.', 'The restore check did not finish. Try again.')}>{working === 'verify' ? 'Checking…' : 'Check that a restore works'}</Button>
              <Button variant="ghost" disabled={!!working} onClick={() => void load()}>Refresh</Button>
            </div>
            <p className="text-xs text-fg-subtle">"Check that a restore works" restores a sample of your backup into a scratch area and checks it. It does not touch anything that is live. To restore for real after a disaster, you need the recovery key below and access to the server.</p>
          </Section>

          {emptyDestination && (
            <Section title="The backup place is empty" hint="Backups were made here before, but the destination now has nothing in it.">
              <Button variant="secondary" className="self-start" disabled={locked} onClick={() => setConfirm('newStore')}>Start a new set of backups here</Button>
            </Section>
          )}

          {status.ready && <RecoveryKey />}

          {g && (
            <DriveSection google={g} working={working} locked={locked} reload={load}
              onConnect={() => void act('connect', connectDrive, 'Google Drive sign-in started. Finish it in the page that opened.', 'Google Drive could not be reached. Try again.')}
              onCancel={() => void act('cancel', disconnectDrive, 'Google Drive sign-in cancelled.', 'That did not work. Try again.')}
              onCopy={() => void act('copy', copyToDrive, 'The copy to Google Drive finished.', 'The copy to Google Drive did not finish. Try again.')}
              onDisconnect={() => setConfirm('disconnect')} />
          )}
        </>
      )}

      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === 'newStore' ? 'Start a new set of backups?' : 'Disconnect Google Drive?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'newStore'
                ? 'Noevia will treat the empty backup place as brand new and begin again from today. Anything that was backed up there before is not recovered by this. Only do this if you know that old backups are gone for good.'
                : 'Noevia stops copying backups to Google Drive. Copies already in Drive stay there, and backups on the server go on as before. You can connect again later.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={() => {
                const c = confirm;
                if (c === 'newStore') void act('newStore', startNewStore, 'A new set of backups was started.', 'A new set of backups could not be started. Try again.');
                else if (c === 'disconnect') void act('disconnect', disconnectDrive, 'Google Drive is disconnected.', 'Google Drive could not be disconnected. Try again.');
              }}
            >
              {confirm === 'newStore' ? 'Start new backups' : 'Disconnect'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** The recovery key: fetched only when asked for, held in this component's memory only (never logged, never stored in the
 *  browser) and cleared when hidden, when this page closes, or after two minutes. */
export function RecoveryKey() {
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (secret === null) return;
    const timer = window.setTimeout(() => { setSecret(null); setCopy('idle'); }, 120_000);
    return () => window.clearTimeout(timer);
  }, [secret]);

  const show = async () => {
    setBusy(true); setError(''); setCopy('idle');
    try {
      const key = await fetchRecoveryKey();
      if (live.current) setSecret(key || null);
      if (live.current && !key) setError('The server did not return a key. Try again.');
    } catch (e) { if (live.current) setError(plainError(e, 'The recovery key could not be loaded. Try again.')); }
    finally { if (live.current) setBusy(false); }
  };
  const hide = () => { setSecret(null); setCopy('idle'); };
  const copyKey = async () => {
    if (secret === null) return;
    try { await navigator.clipboard.writeText(secret); setCopy('done'); } catch { setCopy('failed'); }
  };

  return (
    <Section title="Recovery key" hint="The key that unlocks your backups. If this server is lost and you do not have it, the backups cannot be read by anyone.">
      <p className="text-xs text-warning">Handle it like a password. Anyone who has this key and your backups can read everything in them. Save it in a password manager or somewhere offline, not in a chat or an email. It is not stored in this browser, and it is hidden again after two minutes.</p>
      {secret === null ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => void show()}><Eye />{busy ? 'Loading…' : 'Show the recovery key'}</Button>
          <a className={buttonVariants({ variant: 'ghost' })} href={RECOVERY_KEY_URL} download>Download it as a file</a>
        </div>
      ) : (
        <section aria-label="Recovery key" className="flex flex-col gap-2 rounded-lg border border-brand p-3">
          <p className="text-xs text-fg-muted">Shown only here and only now. Copy it before you hide it.</p>
          <Textarea readOnly rows={3} value={secret} aria-label="The recovery key" onFocus={(e) => e.currentTarget.select()} className="field-sizing-fixed min-w-0 resize-none break-all rounded-md border border-border bg-surface p-2 font-mono text-xs" />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copyKey()}>{copy === 'done' ? <Check className="text-success" /> : <Copy />} {copy === 'done' ? 'Copied' : 'Copy the key'}</Button>
            <Button variant="ghost" onClick={hide}><EyeOff />Hide it</Button>
          </div>
          {copy === 'failed' && <p role="alert" className="text-xs text-danger">Could not copy it automatically. Select the key above and copy it by hand.</p>}
        </section>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </Section>
  );
}

/** Google Drive copy, the same device sign-in as classic: the server shows a code, the person approves it on Google's page. */
export function DriveSection({ google: g, working, locked, reload, onConnect, onCancel, onCopy, onDisconnect }: {
  google: GoogleState; working: Working; locked: boolean; reload: () => Promise<void>;
  onConnect: () => void; onCancel: () => void; onCopy: () => void; onDisconnect: () => void;
}) {
  const [codeCopied, setCodeCopied] = useState(false);
  const copy = g.state === 'connected' ? driveCopyText(g) : null;
  if (g.state === 'not-configured') {
    return <Section title="Copy to Google Drive"><p className="text-xs text-fg-subtle">Copying backups to Google Drive is not set up on this server.</p></Section>;
  }
  return (
    <Section title="Copy to Google Drive" hint="Also keep an encrypted copy of each backup in a Google Drive, so one broken disk is not the end of them.">
      {g.state === 'connected' && (
        <>
          <dl className="flex flex-col gap-2">
            {g.email && <Fact label="Google account">{g.email}</Fact>}
            {copy && <Fact label="Drive copy" bad={copy.bad}>{copy.text}</Fact>}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={locked} onClick={onCopy}>{working === 'copy' ? 'Copying…' : 'Copy to Drive now'}</Button>
            <Button variant="outline" className="border-danger text-danger hover:bg-hover" disabled={locked} onClick={onDisconnect}>Disconnect Google Drive</Button>
          </div>
        </>
      )}
      {g.state === 'pending' && !g.userCode && <p role="status" className="text-xs text-fg-muted">{sentence(g.message, 'Another administrator started connecting Google Drive. Ask them to finish, or try again in a few minutes.')}</p>}
      {g.state === 'pending' && g.userCode && (
        <div className="flex flex-col gap-2" aria-live="polite">
          <p className="text-sm text-fg-muted">Open Google{g.verificationUrl ? <> at <a className="break-all text-brand underline-offset-4 hover:underline" href={g.verificationUrl} target="_blank" rel="noreferrer">{g.verificationUrl.replace(/^https?:\/\//, '')}</a></> : null}, sign in, and type this code:</p>
          <div className="flex flex-wrap items-center gap-2">
            <output aria-label="Google code" className="rounded-md border border-border bg-surface px-3 py-1.5 font-mono text-base tracking-widest text-fg">{g.userCode}</output>
            <Button variant="secondary" onClick={() => { void navigator.clipboard?.writeText(g.userCode ?? '').then(() => setCodeCopied(true), () => undefined); }}>{codeCopied ? 'Copied' : 'Copy code'}</Button>
          </div>
          <p className="text-xs text-fg-subtle">Waiting for you to allow it. This page updates by itself.</p>
          <div className="flex flex-wrap gap-2">
            {g.verificationUrl && <a className={buttonVariants({ variant: 'default' })} href={g.verificationUrl} target="_blank" rel="noreferrer">Open Google</a>}
            <Button variant="secondary" disabled={!!working} onClick={onCancel}>Cancel</Button>
            <Button variant="ghost" disabled={!!working} onClick={() => void reload()}>Check now</Button>
          </div>
        </div>
      )}
      {(g.state === 'disconnected' || g.state === 'error') && (
        <>
          {g.state === 'error' && <p role="alert" className="text-xs text-danger">{sentence(g.message, 'Google Drive could not be reached. Try connecting again.')}</p>}
          <p className="text-xs text-fg-subtle">Noevia only gets access to the files it creates itself, not to the rest of your Drive. Backups stay on this server's own destination until you connect.</p>
          <Button className="self-start" disabled={locked} onClick={onConnect}>{working === 'connect' ? 'Starting…' : 'Connect Google Drive'}</Button>
        </>
      )}
    </Section>
  );
}
