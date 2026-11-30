import { useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { Textarea } from '../components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { appLocale } from '../../shared/user-preferences';
import {
  createAppPassword, enableSharing, fetchSharing, fetchUsername, listAppPasswords, listDevices, nativeAppsOn, revokeAppPassword, revokeDevice,
  type AppPassword, type Scope, type SignedInDevice, type Sharing,
} from '../data/devices-api';
import {
  APPS_FAILED, APP_REVOKE_FAILED, CONNECT_FAILED, CREATE_FAILED, DEVICE_HINTS, LIST_FAILED, NAME_MAX, REVOKE_FAILED, SCOPE_CHOICES, SHARING_FAILED,
  connectState, needsCleartextOk, passwordFacts, sentence, willTurnOnSharing,
} from '../lib/devices-model';
import { Choice, Section } from './SettingsPanes';
import { ShellContext } from './shell-context';
import { go } from './routes';

// B11 app passwords and "Connect a device", B10 signed-in native apps: Settings > Devices, for every account.
// An app password lets one device or app (Obsidian, a files app, a phone) reach your Diary files without your main password;
// it cannot sign in to Noevia itself. A password is shown once, in this page's memory only: it is never written to the browser's
// storage, never logged, and gone when it is dismissed or the page closes. The native-app list is asked for only while the server
// says native apps are on (as in classic), so nothing about it is requested otherwise.

const when = (ms: number) => new Date(ms).toLocaleString(appLocale(), { dateStyle: 'medium', timeStyle: 'short' });
const day = (ms: number) => new Date(ms).toLocaleDateString(appLocale(), { dateStyle: 'medium' });
const note = 'text-xs text-fg-subtle';

/** One value to copy: a label, the value in a box that can be selected, and a Copy button that says whether it worked. */
export function SecretRow({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = async () => { try { await navigator.clipboard.writeText(value); setState('done'); } catch { setState('failed'); } };
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-surface p-3">
      <span className="text-xs text-fg-muted">{label}</span>
      <Textarea readOnly rows={1} value={value} aria-label={label} spellCheck={false} autoComplete="off" onFocus={(e) => e.currentTarget.select()} className="min-h-0 min-w-0 break-all font-mono text-sm" />
      <span className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" aria-label={`Copy ${label}`} onClick={() => void copy()}>{state === 'done' ? <Check className="text-success" /> : <Copy />}{state === 'done' ? 'Copied' : 'Copy'}</Button>
        {state === 'failed' && <span role="alert" className="text-xs text-danger">Could not copy it automatically. Select it and copy it by hand.</span>}
      </span>
    </div>
  );
}

const Danger = ({ children, ...p }: ComponentProps<typeof Button>) => <Button variant="outline" size="sm" className="shrink-0 border-danger text-danger hover:bg-hover" {...p}>{children}</Button>;

/** A confirm that names the consequence. */
export function Confirm({ open, title, body, action, onConfirm, onClose }: { open: boolean; title: string; body: ReactNode; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={onConfirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------- Connect a device ----------

interface Made { url: string; username: string; password: string }

/** What the server says about sharing files with devices, read once for this page and shared by the two parts that need it. */
function useSharing() {
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [loadError, setLoadError] = useState('');
  const live = useRef(true);
  const load = useCallback(async () => {
    setLoadError('');
    try { const s = await fetchSharing(); if (live.current) setSharing(s); }
    catch { if (live.current) setLoadError(SHARING_FAILED); }
  }, []);
  useEffect(() => { live.current = true; void load(); return () => { live.current = false; }; }, [load]);
  return { sharing, setSharing, loadError, load };
}
type SharingState = ReturnType<typeof useSharing>;

function ConnectDevice({ share, onMade }: { share: SharingState; onMade: () => void }) {
  const { sharing, setSharing, loadError, load } = share;
  const [name, setName] = useState('');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState<Made | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const state = connectState(sharing);
  const scope = sharing?.endpointScope;
  const turnsOn = !!sharing && willTurnOnSharing(sharing);
  const needsAck = !!sharing && needsCleartextOk(sharing);

  const connect = async () => {
    if (!sharing || !scope || busy) return;
    setBusy(true); setError('');
    try {
      let current = sharing;
      // Same two steps as classic: turn sharing on at the server's own reach when it is off, then make the password at that reach.
      if (turnsOn) { current = await enableSharing(scope, ack); if (live.current) setSharing(current); }
      const password = await createAppPassword(name.trim(), scope);
      const username = await fetchUsername(current.url);
      if (!live.current) return;
      setMade({ url: current.url, username, password: password.password });
      setName(''); setAck(false);
      onMade();
    } catch (e) { if (live.current) setError(sentence(e, CONNECT_FAILED)); }
    finally { if (live.current) setBusy(false); }
  };

  return (
    <Section title="Connect a device" hint="The quick way to link a computer, phone or app to your Diary files.">
      {made ? (
        <section aria-label="Connect a device: what to enter" className="flex flex-col gap-3 rounded-lg border border-brand p-3">
          <p role="status" className="text-sm text-warning">This password is shown only now. Copy it before you press Done: afterwards it cannot be shown again, only switched off and replaced.</p>
          <SecretRow label="Address" value={made.url} />
          <SecretRow label="Username" value={made.username} />
          <SecretRow label="App password" value={made.password} />
          <div className="flex flex-col gap-1">
            <h4 className="text-xs font-medium text-fg-muted">On the device</h4>
            <ul className={`${note} flex list-disc flex-col gap-0.5 pl-4`}>{DEVICE_HINTS.map((h) => <li key={h}>{h}</li>)}</ul>
          </div>
          <Button variant="brand" className="self-start" onClick={() => setMade(null)}>Done, I have copied it</Button>
        </section>
      ) : (
        <>
          {state === 'loading' && !loadError && <p role="status" className={note}>Checking what this server offers…</p>}
          {loadError && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-xs text-danger">{loadError}</p>
              <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
            </div>
          )}
          {state === 'not-offered' && <p className={note}>This server is not set up to share files with devices yet, so there is nothing to connect. Whoever runs it can turn it on.</p>}
          {state === 'not-eligible' && <p className={note}>Connecting a device only works when your Diary is turned on and kept on this server. If your Diary lives in your own storage, open its files on your devices with that storage’s own app instead.</p>}
          {state === 'ready' && sharing && (
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
              <p className="text-sm text-fg-muted">Give the device a name. Noevia makes a password just for it and shows you the address, username and password to type into the device.</p>
              {turnsOn && scope && <p role="status" className={note}>File sharing is off for your account. Connecting turns it on ({scope === 'lan' ? 'on your own network' : 'over the internet'}).</p>}
              {needsAck && (
                <label className="flex items-start gap-3 text-sm">
                  <Switch aria-label="I understand the password is not encrypted" checked={ack} disabled={busy} onCheckedChange={setAck} />
                  <span className="text-fg-muted">I understand that on a plain http address the device password is not encrypted on the way.</span>
                </label>
              )}
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-xs text-fg-muted">Device name</span>
                <Input value={name} maxLength={NAME_MAX} placeholder="For example: Laptop" disabled={busy} onChange={(e) => setName(e.target.value)} />
              </label>
              {error && <p role="alert" className="text-sm text-danger">{error}</p>}
              <Button type="submit" variant="brand" className="self-start" disabled={busy || !name.trim() || (needsAck && !ack)}>{busy ? 'Connecting…' : 'Connect device'}</Button>
            </form>
          )}
        </>
      )}
    </Section>
  );
}

// ---------- App passwords ----------

function AppPasswords({ reload, address }: { reload: number; address: string }) {
  const [items, setItems] = useState<AppPassword[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [scope, setScope] = useState<Scope>('lan');
  const [secret, setSecret] = useState<{ id: string; name: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<AppPassword | null>(null);
  const live = useRef(true);
  const asked = useRef(0);
  const busyNow = useRef(false);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    try { const list = await listAppPasswords(); if (live.current && mine === asked.current) { setItems(list); setLoadError(''); } }
    catch { if (live.current && mine === asked.current) setLoadError(LIST_FAILED); }
  }, []);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => { void load(); }, [load, reload]);

  const make = async () => {
    if (busyNow.current || !name.trim()) return;
    busyNow.current = true; setBusy(true); setMessage(null);
    try {
      const made = await createAppPassword(name.trim(), scope);
      if (live.current) { setSecret({ id: made.id, name: name.trim(), password: made.password }); setName(''); }
      await load();
    } catch (e) { if (live.current) setMessage({ ok: false, text: sentence(e, CREATE_FAILED) }); }
    finally { busyNow.current = false; if (live.current) setBusy(false); }
  };

  const revoke = async (item: AppPassword) => {
    if (busyNow.current) return;
    busyNow.current = true; setBusy(true); setMessage(null);
    try {
      await revokeAppPassword(item.id);
      if (live.current) { if (secret?.id === item.id) setSecret(null); setMessage({ ok: true, text: `“${item.name}” was revoked. That device can no longer reach your files.` }); }
      await load();
    } catch (e) { if (live.current) setMessage({ ok: false, text: sentence(e, REVOKE_FAILED) }); }
    finally { busyNow.current = false; if (live.current) setBusy(false); }
  };

  return (
    <Section title="App passwords" hint="A separate password for each app or device that opens your Diary files.">
      <p className="text-sm text-fg-muted">Use one when an app such as Obsidian, a files app or a diary sync asks to connect to your Diary files. It works like a key for that one device. It cannot sign in to Noevia itself, and you can switch it off at any time without touching your own password or your other devices.</p>
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{loadError}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {!items && !loadError && <p role="status" className={note}>Loading your app passwords…</p>}
      {items?.length === 0 && <p className={note}>You have no app passwords yet.</p>}
      <ul aria-label="App passwords" className="flex flex-col gap-2">
        {(items ?? []).map((p) => (
          <li key={p.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-surface p-3">
            <span className="flex min-w-0 flex-1 basis-48 flex-col">
              <span className="truncate text-sm text-fg" title={p.name}>{p.name}</span>
              <span className={`${note} break-words`}>{passwordFacts(p, p.lastUsedAt ? when : day)}</span>
            </span>
            <Danger disabled={busy} aria-label={`Revoke ${p.name}`} onClick={() => setConfirm(p)}>Revoke</Danger>
          </li>
        ))}
      </ul>

      {secret && (
        <section aria-label="Your new app password" className="flex flex-col gap-3 rounded-lg border border-brand p-3">
          <p role="status" className="text-sm text-warning">Save this password now. It is shown only here and only now, and cannot be shown again after you dismiss it.</p>
          <SecretRow label={`App password for ${secret.name}`} value={secret.password} />
          {address && <SecretRow label="Address" value={address} />}
          <p className={note}>Username: your normal Noevia username.{address ? '' : ' The address is shown under “Connect a device” once file sharing is on.'}</p>
          <Button variant="brand" className="self-start" onClick={() => setSecret(null)}>I have saved it</Button>
        </section>
      )}

      <form className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3" onSubmit={(e) => { e.preventDefault(); void make(); }}>
        <h4 className="text-sm text-fg">Make an app password</h4>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-fg-muted">Device name</span>
          <Input value={name} maxLength={NAME_MAX} placeholder="For example: Obsidian on my laptop" disabled={busy || !!secret} onChange={(e) => setName(e.target.value)} />
        </label>
        <Choice label="Where it will be used" options={SCOPE_CHOICES} value={scope} onChange={setScope} disabled={busy || !!secret} />
        <p className={note}>{scope === 'lan' ? 'Only works from your home or office network.' : 'Works from anywhere, over a secure (https) address.'}</p>
        <Button type="submit" variant="outline" className="self-start" disabled={busy || !!secret || !name.trim()}>{busy ? 'Working…' : 'Make app password'}</Button>
        {secret && <p className={note}>Save or dismiss the password above to make another.</p>}
      </form>

      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}

      <Confirm
        open={!!confirm}
        title={`Revoke “${confirm?.name ?? ''}”?`}
        body="The device or app that uses this password loses access to your Diary files straight away. This cannot be undone. You can make a new password for it later."
        action="Revoke"
        onClose={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c) void revoke(c); }} />
    </Section>
  );
}

// ---------- Signed-in apps (native clients) ----------

function NativeApps() {
  const [on, setOn] = useState<boolean | null>(null);
  const [devices, setDevices] = useState<SignedInDevice[] | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState<SignedInDevice | null>(null);
  const live = useRef(true);

  const load = useCallback(async () => {
    try { const list = await listDevices(); if (live.current) { setDevices(list); setError(''); } }
    catch { if (live.current) setError(APPS_FAILED); }
  }, []);
  useEffect(() => {
    live.current = true;
    // Zero native-app requests unless the server says native apps are on.
    void nativeAppsOn().then((flag) => { if (!live.current) return; setOn(flag); if (flag) void load(); });
    return () => { live.current = false; };
  }, [load]);

  const revoke = async (d: SignedInDevice) => {
    if (busy) return;
    setBusy(d.id); setError(''); setMessage('');
    try { await revokeDevice(d.id); if (live.current) setMessage(`“${d.clientName}” was signed out.`); await load(); }
    catch { if (live.current) setError(APP_REVOKE_FAILED); }
    finally { if (live.current) setBusy(''); }
  };

  if (!on) return null;
  return (
    <Section title="Signed-in apps" hint="Apps you approved with a code, such as the Noevia app for Mac.">
      {!devices && !error && <p role="status" className={note}>Loading signed-in apps…</p>}
      {devices?.length === 0 && <p className={note}>No apps are signed in.</p>}
      <ul aria-label="Signed-in apps" className="flex flex-col gap-2">
        {(devices ?? []).map((d) => (
          <li key={d.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-surface p-3">
            <span className="flex min-w-0 flex-1 basis-48 flex-col">
              <span className="truncate text-sm text-fg" title={d.clientName}>{d.clientName}</span>
              <span className={`${note} break-words`}>Last used {when(d.lastUsedAt)} · signed in {when(d.createdAt)}{d.ip ? ` · ${d.ip}` : ''}</span>
            </span>
            <Danger disabled={!!busy} aria-label={`Sign out ${d.clientName}`} onClick={() => setConfirm(d)}>{busy === d.id ? 'Signing out…' : 'Sign out'}</Danger>
          </li>
        ))}
      </ul>
      {message && <p role="status" className="text-xs text-fg-muted">{message}</p>}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{error}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      <Confirm
        open={!!confirm}
        title={`Sign out “${confirm?.clientName ?? ''}”?`}
        body="That app is signed out the next time it contacts the server. To use it again, it needs a new approval code. Your chats and files are not touched."
        action="Sign out"
        onClose={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c) void revoke(c); }} />
    </Section>
  );
}

/** Settings > Devices: for every account. Members send no administrator request from here. */
export function DevicesPane() {
  const [tick, setTick] = useState(0);
  const share = useSharing();
  const shell = useContext(ShellContext);
  return (
    <>
      <ConnectDevice share={share} onMade={() => setTick((n) => n + 1)} />
      {share.sharing && share.sharing.available && share.sharing.eligible && (
        <p className={`${note} flex flex-wrap items-center gap-2`}>
          File sharing is {share.sharing.scope === 'off' ? 'off' : 'on'}. You can switch it {share.sharing.scope === 'off' ? 'on' : 'off'} at any time in the Diary, under Sharing.
          <Button size="sm" variant="ghost" onClick={() => { shell?.closeSettings?.(); go('diary', 'sharing'); }}>Open Diary sharing</Button>
        </p>
      )}
      <AppPasswords reload={tick} address={share.sharing && share.sharing.available && share.sharing.scope !== 'off' ? share.sharing.url : ''} />
      <NativeApps />
    </>
  );
}

