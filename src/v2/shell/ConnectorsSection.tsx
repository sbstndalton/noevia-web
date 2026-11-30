import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, HardDrive } from 'lucide-react';
import { cn } from '../lib/utils';
import { plainError } from '../lib/errors';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { appLocale } from '../../shared/user-preferences';
import { SessionContext } from '../data/session';
import {
  connectDriveAccount, disconnectDriveAccount, fetchConnections, setDriveBackupCopy, setDrivePolicy, setNextcloudPolicy,
  type ConnTool, type DriveInfo, type NextcloudInfo, type ToolMode,
} from '../data/connections-api';
import { CONNECTOR_FAILURES, DRIVE_BADGE, MODE_WORDS, driveDisconnectBody, groupTools, modesFor, sharedMode, toolCounts } from '../lib/connections-model';
import { Row, Section } from './settings-ui';

// G10 Google Drive and Nextcloud, for every account (as classic's Connected apps page is): connect or disconnect Drive through
// Google's own sign-in (the code is shown on this page and held in this page's memory only), and choose what the assistant may do
// with each tool (Allow, Ask me first, Block). A tool that changes things can never be allowed outright; it always asks first.
// The server-wide backup copy to Drive is the administrator's own switch and appears only for them.

const note = 'text-xs text-fg-subtle';
const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(appLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const Badge = ({ state, text }: { state: string; text: string }) => (
  <span className={cn('inline-flex shrink-0 items-center gap-1 text-xs', state === 'connected' ? 'text-success' : state === 'error' ? 'text-warning' : 'text-fg-subtle')}>
    {state === 'connected' && <Check className="size-3" aria-hidden />}{text}
  </span>
);

/** Allow, Ask me first, Block for one tool. A write has no Allow, and the page says why. */
function ModeControl({ tool, busy, onChange }: { tool: ConnTool; busy: boolean; onChange: (m: ToolMode) => void }) {
  const modes = modesFor(tool.write);
  return (
    <span role="radiogroup" aria-label={`What the assistant may do with ${tool.label}`} className="inline-flex shrink-0 rounded-md border border-border p-0.5 text-xs">
      {modes.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={tool.mode === m} disabled={busy} onClick={() => tool.mode !== m && onChange(m)}
          className={cn('h-7 whitespace-nowrap rounded-sm px-2 disabled:opacity-50', tool.mode === m ? 'bg-selected text-fg' : 'text-fg-muted hover:text-fg')}>{MODE_WORDS[m]}</button>
      ))}
    </span>
  );
}

function ToolPermissions({ tools, busy, onSet }: { tools: ConnTool[]; busy: boolean; onSet: (names: string[], mode: ToolMode) => void }) {
  const [query, setQuery] = useState('');
  const groups = groupTools(tools, query);
  const c = toolCounts(tools);
  if (tools.length === 0) return <p className={note}>No tools are offered for this yet.</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-fg-muted">The assistant can look up {c.read} thing{c.read === 1 ? '' : 's'} and change {c.write}{c.blocked ? `; ${c.blocked} blocked` : ''}. Anything that changes something always asks you first.</p>
      <Input type="search" aria-label="Find a tool" placeholder="Find a tool" value={query} onChange={(e) => setQuery(e.target.value)} />
      {query && groups.length === 0 && <p role="status" className={note}>No tool matches that.</p>}
      {groups.map((g) => {
        const shared = sharedMode(g.tools);
        const write = g.id === 'write';
        return (
          <div key={g.id} role="group" aria-label={g.title} className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-fg">{g.title} <span className="text-xs font-normal text-fg-subtle">({g.tools.length})</span></span>
              <label className="flex items-center gap-2 text-xs text-fg-muted">
                Set all
                <select aria-label={`Set every tool under ${g.title}`} disabled={busy} value={shared ?? ''} onChange={(e) => onSet(g.tools.map((t) => t.name), e.target.value as ToolMode)}
                  className="h-8 rounded-md border border-border bg-elevated px-2 text-sm text-fg">
                  {shared === null && <option value="" disabled>Mixed</option>}
                  {modesFor(write).map((m) => <option key={m} value={m}>{MODE_WORDS[m]}</option>)}
                </select>
              </label>
            </div>
            {g.tools.map((t) => (
              <div key={t.name} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-1.5">
                <span className="min-w-0 flex-1 truncate text-sm text-fg">{t.label}</span>
                <ModeControl tool={t} busy={busy} onChange={(m) => onSet([t.name], m)} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function DriveCard({ drive, isAdmin, onChange, reload, pollMs }: { drive: DriveInfo; isAdmin: boolean; onChange: (d: DriveInfo) => void; reload: () => Promise<unknown>; pollMs: number }) {
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [confirmOff, setConfirmOff] = useState(false);
  const [open, setOpen] = useState(false);
  const act = async (label: string, work: () => Promise<DriveInfo>, failure: string) => {
    setBusy(label); setProblem('');
    try { onChange(await work()); return true; } catch (e) { setProblem(plainError(e, failure)); return false; } finally { setBusy(''); }
  };
  // Waiting on Google: ask again every few seconds, so this turns to Connected by itself once it is approved.
  useEffect(() => {
    if (drive.state !== 'pending' || busy) return;
    const timer = window.setInterval(() => { void reload(); }, pollMs);
    return () => window.clearInterval(timer);
  }, [drive.state, busy, reload, pollMs]);
  const connected = drive.state === 'connected';
  const badge = connected && drive.email ? `Connected as ${drive.email.replace(/@gmail\.com$/, '')}` : DRIVE_BADGE[drive.state] ?? drive.state;
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3" data-connector="gdrive">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <span className="text-sm text-fg">Google Drive</span>
          <span className={note}>Lets the assistant list, read and save files in your Drive, only after you connect.</span>
        </span>
        <Badge state={drive.state} text={badge} />
      </div>
      {drive.state === 'not-configured' && <p className={note}>{isAdmin ? 'Google Drive is not set up on this server yet. Google sign-in details need to be added to the server first.' : 'Google Drive is not set up on this server yet. Ask an administrator.'}</p>}
      {(drive.state === 'disconnected' || drive.state === 'error') && (
        <div className="flex flex-wrap items-center gap-2">
          {drive.state === 'error' && <span className={cn(note, 'text-warning')}>Google asked Noevia to sign in again.</span>}
          <Button variant="brand" disabled={!!busy} onClick={() => void act('connect', connectDriveAccount, CONNECTOR_FAILURES.connect)}>{busy === 'connect' ? 'Starting…' : drive.state === 'error' ? 'Sign in again' : 'Connect Google Drive'}</Button>
        </div>
      )}
      {drive.state === 'pending' && (
        <div aria-live="polite" className="flex flex-col gap-2 rounded-md border border-border p-3">
          <p className="text-sm text-fg">Open Google, then type this code there:</p>
          <output aria-label="Google code" className="font-mono text-lg tracking-widest text-fg">{drive.userCode}</output>
          <p className={note}>Waiting for you to allow it. This page updates by itself when you have.</p>
          <div className="flex flex-wrap gap-2">
            {drive.verificationUrl && <a href={drive.verificationUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'brand' })}>Open Google <ExternalLink aria-hidden /></a>}
            <Button variant="outline" disabled={!!busy} onClick={() => void act('cancel', disconnectDriveAccount, CONNECTOR_FAILURES.disconnect)}>Cancel</Button>
          </div>
        </div>
      )}
      {connected && <Button variant="outline" size="sm" className="self-start" disabled={!!busy} onClick={() => setConfirmOff(true)}>Disconnect</Button>}
      {connected && isAdmin && drive.backup && (
        <Row label="Copy this server's backups to Drive" hint={drive.backup.copyEnabled ? `On. ${drive.backup.copy?.state === 'ok' ? `Last copy ${when(drive.backup.copy.at)}.` : 'The first copy has not run yet.'}` : 'Off. Backups stay where they are.'}>
          <Switch aria-label="Copy this server's backups to Drive" checked={drive.backup.copyEnabled} disabled={!!busy} onCheckedChange={(on) => void act('backup', () => setDriveBackupCopy(on), CONNECTOR_FAILURES.backup)} />
        </Row>
      )}
      {drive.state !== 'not-configured' && (
        <>
          <Button variant="ghost" size="sm" className="self-start" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide tool choices' : 'Choose what each tool may do'}</Button>
          {open && <ToolPermissions tools={drive.tools} busy={!!busy} onSet={(names, mode) => void act(`policy:${names.join(',')}`, () => setDrivePolicy(names, mode), CONNECTOR_FAILURES.policy)} />}
          {!connected && <p className={note}>Your choices are kept and apply once Drive is connected.</p>}
        </>
      )}
      {problem && <p role="alert" className="text-xs text-danger">{problem}</p>}
      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Google Drive?</AlertDialogTitle>
            <AlertDialogDescription>{driveDisconnectBody(isAdmin && !!drive.backup)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it connected</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => void act('disconnect', disconnectDriveAccount, CONNECTOR_FAILURES.disconnect)}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function NextcloudCard({ nc, onChange }: { nc: NextcloudInfo; onChange: (n: NextcloudInfo) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState(false);
  const set = async (names: string[], mode: ToolMode) => {
    setBusy(true); setProblem('');
    try { onChange(await setNextcloudPolicy(names, mode)); } catch (e) { setProblem(plainError(e, CONNECTOR_FAILURES.policy)); } finally { setBusy(false); }
  };
  const badge = nc.state === 'connected' ? `Connected${nc.account ? ` as ${nc.account}` : ''}` : nc.state === 'error' ? 'Needs to sign in again' : nc.state === 'not-configured' ? 'Not available on this server' : 'Not connected';
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3" data-connector="nextcloud">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-sm text-fg"><HardDrive className="size-4 text-fg-muted" aria-hidden /> Nextcloud</span>
          <span className={note}>The assistant uses the storage you signed in to under Storage above; there is nothing to connect here.</span>
        </span>
        <Badge state={nc.state} text={badge} />
      </div>
      {nc.boxes.length > 0 && <p className={note}>Tool groups: {nc.boxes.map((b) => `${b.label} (${b.toolCount})`).join(', ')}.</p>}
      {nc.tools.length > 0 && (
        <>
          <Button variant="ghost" size="sm" className="self-start" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide tool choices' : 'Choose what each tool may do'}</Button>
          {open && <ToolPermissions tools={nc.tools} busy={busy} onSet={(names, mode) => void set(names, mode)} />}
          {nc.state !== 'connected' && <p className={note}>Your choices are kept and apply once Nextcloud storage is signed in.</p>}
        </>
      )}
      {problem && <p role="alert" className="text-xs text-danger">{problem}</p>}
    </div>
  );
}

/** Google Drive and Nextcloud as the server reports them, with connect, disconnect and per-tool choices. */
export const DRIVE_POLL_MS = 3000;
export function ConnectorsSection({ pollMs = DRIVE_POLL_MS }: { pollMs?: number } = {}) {
  const isAdmin = useContext(SessionContext)?.user.role === 'admin';
  const [conns, setConns] = useState<{ drive: DriveInfo | null; nextcloud: NextcloudInfo | null } | null>(null);
  const [error, setError] = useState('');
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    try { const v = await fetchConnections(); if (current === request.current) { setConns(v); setError(''); } }
    catch { if (current === request.current) setError(CONNECTOR_FAILURES.load); }
  }, []);
  useEffect(() => { void load(); return () => { request.current += 1; }; }, [load]);
  // A change made on this page wins over a read that was already on its way.
  const update = (patch: Partial<{ drive: DriveInfo | null; nextcloud: NextcloudInfo | null }>) => { request.current += 1; setConns((c) => ({ drive: null, nextcloud: null, ...c, ...patch })); setError(''); };
  return (
    <Section title="Google Drive and Nextcloud" hint="What Noevia can reach on your behalf, and what it may do there.">
      {error && <p role="alert" className="text-xs text-danger">{error} <Button size="sm" variant="ghost" onClick={() => void load()}>Try again</Button></p>}
      {!error && !conns && <p className="text-xs text-fg-subtle">Loading…</p>}
      {conns && !conns.drive && !conns.nextcloud && <p className="text-xs text-fg-subtle">No connections are offered on this server.</p>}
      {conns?.drive && <DriveCard drive={conns.drive} isAdmin={isAdmin} onChange={(d) => update({ drive: d })} reload={load} pollMs={pollMs} />}
      {conns?.nextcloud && <NextcloudCard nc={conns.nextcloud} onChange={(n) => update({ nextcloud: n })} />}
    </Section>
  );
}
