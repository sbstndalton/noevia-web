import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyRound, Monitor, Moon, Sun } from 'lucide-react';
import { createProvider, putRoutingDefault, saveStorage, testProvider, updateFeatures } from '../../api';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { cn } from '../lib/utils';
import { plainError } from '../lib/errors';
import { PASSKEY_IP_NOTE, type PasskeySupport } from '../lib/get-in-model';
import { PROVIDER_PRESETS } from '../lib/setup-model';
import { addPasskey } from '../data/passkeys';
import { connectDrive, disconnectDrive, fetchBackupStatus, type BackupStatus } from '../data/backup-api';
import type { ThemeChoice } from './theme';
import { DriveSection, RecoveryKey, type Working } from './BackupsPane';
import { Field } from './GetIn';

// The five optional steps of the setup wizard (B3/B4), each a small card of its own. They are classic's SetupWizard steps
// (provider, diary, backup, prefs, passkey) on the same requests; the wording is for a first-time owner. Nothing here keeps
// a secret beyond the box it was typed in: an API key is sent once and cleared.

const hint = 'text-xs text-fg-subtle';
export const ErrorLine = ({ children }: { children: ReactNode }) => <p role="alert" className="text-sm text-danger">{children}</p>;

/** Skip and continue buttons share one row that wraps on a phone. */
const Actions = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-2">{children}</div>;

// ---------- AI service ----------

export function ProviderStep({ onDone, onSkip }: { onDone: () => void; onSkip: () => void }) {
  const [preset, setPreset] = useState('custom');
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pick = (id: string) => {
    const p = PROVIDER_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPreset(id); setLabel(p.label === 'Another service' ? '' : p.label); setBaseUrl(p.url); setError('');
  };
  const connect = async () => {
    if (!label.trim() || !baseUrl.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const url = baseUrl.trim();
      const key = apiKey.trim();
      // Same order as classic: prove the connection first, then keep it.
      await testProvider({ baseUrl: url, apiKey: key || undefined });
      await createProvider({ label: label.trim(), baseUrl: url, apiKey: key || undefined, defaultModel: model.trim() || undefined });
      setApiKey('');
      onDone();
    } catch (e) {
      setError(plainError(e, 'Noevia could not connect to that service. Check the web address and the key, then try again.'));
    } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">An AI service is where the answers come from. If an administrator has already set up models on this server, you can skip this and use those. Or connect your own service, such as OpenAI or a program running on your network.</p>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-fg-muted">Kind of service</span>
        <select aria-label="Kind of service" value={preset} onChange={(e) => pick(e.target.value)} className="min-h-touch w-full rounded-md border border-border bg-elevated px-2 text-sm text-fg outline-none focus-visible:border-brand">
          {PROVIDER_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      <Field label="Name" hint="Any name that helps you recognise it."><Input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} /></Field>
      <Field label="Web address of the service" hint="For OpenAI-style services it usually ends in /v1."><Input value={baseUrl} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => { setBaseUrl(e.target.value); setError(''); }} /></Field>
      <Field label="Key (if it needs one)" hint="Stays on this server. It is not shown again."><Input type="password" autoComplete="new-password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} /></Field>
      <Field label="Model to use (optional)" hint="Leave empty to choose later."><Input value={model} onChange={(e) => setModel(e.target.value)} /></Field>
      {error && <ErrorLine>{error}</ErrorLine>}
      <Actions>
        <Button variant="brand" disabled={!label.trim() || !baseUrl.trim() || busy} onClick={() => void connect()}>{busy ? 'Connecting…' : 'Connect this service'}</Button>
        <Button variant="secondary" disabled={busy} onClick={onSkip}>Skip for now</Button>
      </Actions>
      <p className={hint}>You can add or change services any time in Settings.</p>
    </div>
  );
}

// ---------- Diary ----------

export function DiaryStep({ enabled, onEnabled, onDone, member }: { enabled: boolean; onEnabled: (v: boolean) => void; onDone: () => void; member: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stored, setStored] = useState(false);
  const toggle = async (v: boolean) => {
    if (busy) return;
    setBusy(true); setError('');
    try { const saved = await updateFeatures(v); onEnabled(saved.diaryEnabled); }
    catch { setError('Your Diary choice could not be saved. Try again.'); }
    finally { setBusy(false); }
  };
  const keepHere = async () => {
    setBusy(true); setError('');
    try { await saveStorage({ kind: 'local', baseUrl: '', username: '', corpusRoot: '', secret: '' }); setStored(true); }
    catch (e) { setError(plainError(e, 'The Diary could not be set up on this server. Try again, or skip and do it later in Settings.')); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-4" aria-busy={busy}>
      {member && <p className="text-sm text-fg-muted">Your administrator looks after the shared models. You can use the ones that are available as soon as you finish here.</p>}
      <label className="flex items-start gap-3 text-sm">
        <Switch aria-label="Turn on the Diary" checked={enabled} disabled={busy} onCheckedChange={(v) => void toggle(v)} />
        <span className="flex flex-col">
          <span className="text-fg">Turn on the Diary</span>
          <span className={hint}>A private journal you can write in and the assistant can help with. Turning it off later keeps what you wrote.</span>
        </span>
      </label>
      {enabled ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
          <p className="text-sm text-fg">Where should your Diary files live?</p>
          {stored
            ? <p role="status" className="text-sm text-success">Saved. Your Diary will be kept on this server.</p>
            : <Button variant="secondary" className="self-start" disabled={busy} onClick={() => void keepHere()}>{busy ? 'Saving…' : 'Keep my Diary on this server'}</Button>}
          <p className={hint}>To use Nextcloud, WebDAV or S3 instead, finish setup first and choose it under Settings, then Integrations. Changing this later never moves or deletes files you already have.</p>
        </div>
      ) : <p className="text-sm text-fg-muted">The Diary is off for your account. You can turn it on later in Settings.</p>}
      {error && <ErrorLine>{error}</ErrorLine>}
      <Actions>
        <Button variant="brand" disabled={busy} onClick={onDone}>Continue</Button>
        {enabled && !stored && <Button variant="secondary" disabled={busy} onClick={onDone}>Skip for now</Button>}
      </Actions>
    </div>
  );
}

// ---------- Backups ----------

/** Reads whether this server offers a Google Drive copy of backups; null when it does not or the read is refused (classic's rule: backups on and Google sign-in available). */
export async function readBackupOffer(): Promise<BackupStatus | null> {
  try { const s = await fetchBackupStatus(); return s.enabled && s.google?.configured ? s : null; } catch { return null; }
}

export function BackupStep({ offer, reload, onDone }: { offer: BackupStatus; reload: () => Promise<unknown>; onDone: () => void }) {
  const [working, setWorking] = useState<Working>('');
  const [error, setError] = useState('');
  const g = offer.google;
  const pending = g?.state === 'pending';
  // While Google waits for the person to approve the code, look again every few seconds.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => { void reload(); }, 3000);
    return () => window.clearInterval(timer);
  }, [pending, reload]);
  const run = async (kind: Exclude<Working, ''>, action: () => Promise<unknown>, failed: string) => {
    if (working) return;
    setWorking(kind); setError('');
    try { await action(); } catch (e) { setError(plainError(e, failed)); }
    finally { setWorking(''); void reload(); }
  };
  const connected = g?.state === 'connected';
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">Every night Noevia makes an encrypted copy of everything on this server: accounts, projects, chats, settings and the Diary. Connect Google Drive so a copy also lives somewhere else if this server ever fails. Google only ever sees scrambled files.</p>
      {connected
        ? <p role="status" className="text-sm text-success">Google Drive is connected{g?.email ? ` as ${g.email}` : ''}. Copies will go there every night.</p>
        : g && <DriveSection google={g} working={working} locked={!!working} reload={async () => { await reload(); }}
            onConnect={() => void run('connect', connectDrive, 'Google Drive could not be reached. Try again.')}
            onCancel={() => void run('cancel', disconnectDrive, 'That did not work. Try again.')}
            onCopy={() => undefined} onDisconnect={() => undefined} />}
      {offer.ready && <RecoveryKey />}
      {error && <ErrorLine>{error}</ErrorLine>}
      <Actions>
        {connected ? <Button variant="brand" onClick={onDone}>Continue</Button> : <Button variant="secondary" onClick={onDone}>Skip for now</Button>}
      </Actions>
    </div>
  );
}

// ---------- Look and behaviour ----------

export function PrefsStep({ theme, setTheme, member, onDone }: { theme: ThemeChoice; setTheme: (t: ThemeChoice) => void; member: boolean; onDone: () => void }) {
  const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    // Best effort, like classic: this can be changed later under Settings > Engine, so a failure must not block the way forward.
    try { await putRoutingDefault(auto ? 'auto' : 'manual'); } catch { /* changeable later */ }
    setBusy(false);
    onDone();
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">The look changes straight away on this device. You can change all of this later in Settings.</p>
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
        {([['system', 'Match this device', Monitor], ['light', 'Light', Sun], ['dark', 'Dark', Moon]] as const).map(([id, text, Icon]) => (
          <button key={id} type="button" role="radio" aria-checked={theme === id} onClick={() => setTheme(id)}
            className={cn('flex min-w-0 flex-col items-center gap-1.5 rounded-lg border border-border p-3 text-center text-sm hover:bg-hover', theme === id && 'border-brand')}>
            <Icon className="size-5 text-fg-muted" strokeWidth={1.75} />
            <span className="min-w-0 break-words">{text}</span>
          </button>
        ))}
      </div>
      <label className="flex items-start gap-3 text-sm">
        <Switch aria-label="Let Noevia pick the model" checked={auto} onCheckedChange={setAuto} />
        <span className="flex flex-col">
          <span className="text-fg">Let Noevia pick a lighter or heavier model for each message</span>
          <span className={hint}>Used for new projects. Quick questions get a quick model; hard ones get a stronger one.{member ? '' : ' Change it under Settings > Engine.'}</span>
        </span>
      </label>
      <Actions>
        <Button variant="brand" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save and continue'}</Button>
        <Button variant="secondary" disabled={busy} onClick={onDone}>Skip for now</Button>
      </Actions>
    </div>
  );
}

// ---------- Passkey ----------

/** The passkey step and the "Secure your account" screen share this body: create one, or set it up later. */
/** `add` is the passkey ceremony (a test hands in a stand-in, since a device prompt cannot run without a real browser and authenticator). */
export function PasskeyChoice({ support, onCreated, onLater, laterLabel = 'Set up later', busyOverride, add = () => addPasskey('Primary passkey') }: { support: PasskeySupport; onCreated: () => void; onLater: () => void; laterLabel?: string; busyOverride?: boolean; add?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const create = useCallback(async () => {
    setBusy(true); setError('');
    try { await add(); if (live.current) onCreated(); }
    catch (e) { if (live.current) setError(e instanceof Error && e.message ? e.message : 'A passkey could not be added. You can add one later in Settings.'); }
    finally { if (live.current) setBusy(false); }
  }, [onCreated, add]);
  const locked = busy || !!busyOverride;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">A passkey lets you sign in with your fingerprint, face or screen lock instead of typing a password. It is the safest way, and it stays on your device.</p>
      {support === 'ip-address' && <p className={hint}>{PASSKEY_IP_NOTE}</p>}
      {support === 'no-browser' && <p className={hint}>This browser cannot make passkeys. A current version of Safari, Chrome, Edge or Firefox can.</p>}
      {error && <ErrorLine>{error}</ErrorLine>}
      <Actions>
        {support === 'ok' && <Button variant="brand" disabled={locked} onClick={() => void create()}><KeyRound />{busy ? 'Waiting for your device…' : 'Create a passkey'}</Button>}
        <Button variant="secondary" disabled={locked} onClick={onLater}>{laterLabel}</Button>
      </Actions>
      <p className={hint}>You can add or remove passkeys any time in Settings, under Account.</p>
    </div>
  );
}
