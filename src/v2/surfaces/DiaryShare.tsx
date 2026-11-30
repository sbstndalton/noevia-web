import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { appLocale } from '../../shared/user-preferences';
import { plainError } from '../lib/errors';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { ShellContext } from '../shell/shell-context';
import { Confirm, SecretRow } from '../shell/DevicesPane';
import { disableSharing, enableSharing, fetchSharing, type Sharing } from '../data/devices-api';
import { createConnector, listConnectors, revokeConnector, type Connector, type MadeConnector } from '../data/diary-api';
import { sharingFailed, connectState, needsCleartextOk } from '../lib/devices-model';

const note = 'text-xs text-fg-subtle';
const day = (ms: number) => new Date(ms).toLocaleDateString(appLocale(), { dateStyle: 'medium' });

const SHARE_ON_FAILED = 'File sharing could not be turned on. Nothing was changed. Try again.';
const SHARE_OFF_FAILED = 'File sharing could not be turned off. Nothing was changed. Try again.';
const LIST_FAILED = 'Your connectors could not be loaded. Try again.';
const MAKE_FAILED = 'That connector could not be made. Try again.';
const REVOKE_FAILED = 'That connector could not be revoked. Try again.';

/**
 * Sharing your Diary files with other apps (Obsidian, a files app) and the Diary connectors. Sharing on and off lives here in
 * the Diary (Settings > Devices can turn it on while connecting a device, but nothing there turns it off). A credential a connector
 * makes is shown once, in this page's memory only: never stored in the browser, never logged, gone when dismissed or the page closes.
 */
export function DiaryShare() {
  return (
    <div className="flex flex-col gap-8">
      <SharingSection />
      <ConnectorsSection />
    </div>
  );
}

function SharingSection() {
  const shell = useContext(ShellContext);
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [loadError, setLoadError] = useState('');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [askOff, setAskOff] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    setLoadError('');
    try { const s = await fetchSharing(); if (live.current) setSharing(s); }
    catch { if (live.current) setLoadError(sharingFailed()); }
  }, []);
  // Read when the tab opens and again when the window comes back into view: sharing can be switched on in Settings meanwhile.
  useEffect(() => {
    void load();
    const onWake = () => { if (document.visibilityState !== 'hidden') void load(); };
    window.addEventListener('focus', onWake);
    return () => window.removeEventListener('focus', onWake);
  }, [load]);

  const state = connectState(sharing);
  const on = !!sharing && sharing.scope !== 'off';
  const scope = sharing?.endpointScope;
  const needsAck = !!sharing && !on && needsCleartextOk(sharing);
  const where = (s: Sharing['scope']) => (s === 'lan' ? 'on your own network' : s === 'public' ? 'over the internet' : 'off');

  const turnOn = async () => {
    if (!sharing || !scope || busy) return;
    setBusy(true); setMessage(null);
    try {
      const s = await enableSharing(scope, ack);
      if (live.current) { setSharing(s); setAck(false); setMessage({ ok: true, text: `File sharing is on (${where(s.scope)}).` }); }
    } catch (e) { if (live.current) setMessage({ ok: false, text: plainError(e, SHARE_ON_FAILED) }); }
    finally { if (live.current) setBusy(false); }
  };
  const turnOff = async () => {
    setBusy(true); setMessage(null);
    try {
      const s = await disableSharing();
      if (live.current) { setSharing(s); setMessage({ ok: true, text: 'File sharing is off. Apps can no longer reach your Diary files this way.' }); }
    } catch (e) { if (live.current) setMessage({ ok: false, text: plainError(e, SHARE_OFF_FAILED) }); }
    finally { if (live.current) setBusy(false); }
  };

  return (
    <section aria-label="File sharing" className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-fg">Share your Diary files with other apps</h2>
      <p className="text-sm text-fg-muted">Lets an app such as Obsidian or a files app open your Diary’s Markdown files on your own network or over the internet, with an app password. It can list, read, save, move, rename and delete files (deleted files go to Trash). Files cannot be locked, so avoid editing the same file in two places at once.</p>
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-danger">{loadError}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {!sharing && !loadError && <p role="status" className="text-sm text-fg-subtle">Checking file sharing…</p>}
      {sharing && (
        <>
          <label className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Share my Diary files"
              checked={on}
              disabled={busy || (!on && state !== 'ready') || (needsAck && !ack)}
              onCheckedChange={(v) => { if (v) void turnOn(); else setAskOff(true); }}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-fg">{on ? `Sharing is on (${where(sharing.scope)})` : 'Sharing is off'}</span>
              <span className="text-xs text-fg-muted">{on ? 'Turn it off to stop apps reaching your Diary files.' : 'Turn it on to let an app connect.'}</span>
            </span>
          </label>
          {needsAck && state === 'ready' && (
            <label className="flex items-start gap-3 text-sm">
              <Switch aria-label="I understand the password is not encrypted" checked={ack} disabled={busy} onCheckedChange={setAck} />
              <span className="text-fg-muted">I understand that on a plain http address the app password is not encrypted on the way.</span>
            </label>
          )}
          {!on && state === 'not-offered' && <p className={note}>This server is not set up to share files yet, so sharing stays off. Whoever runs it can turn it on.</p>}
          {!on && state === 'not-eligible' && <p className={note}>File sharing only works when your Diary is turned on and kept on this server. If your Diary lives in your own storage, open its files on your devices with that storage’s own app instead.</p>}
          {on && sharing.url && (
            <>
              <SecretRow label="Address" value={sharing.url} />
              <p className={note}>Sign in with your Noevia username and an app password. {shell ? 'Make one under Settings, Devices.' : ''}</p>
              {shell && <Button size="sm" variant="outline" className="self-start" onClick={() => shell.openSettings('Devices')}>Open Devices to make an app password</Button>}
            </>
          )}
          {!on && state === 'ready' && shell && (
            <>
              <p className={note}>You can also use “Connect a device” in Settings, under Devices: it turns sharing on and makes the password in one go.</p>
              <Button size="sm" variant="ghost" className="self-start" onClick={() => shell.openSettings('Devices')}>Open Devices</Button>
            </>
          )}
        </>
      )}
      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-fg-muted' : 'text-sm text-danger'}>{message.text}</p>}

      <Confirm
        open={askOff}
        title="Turn off file sharing?"
        body="Apps and devices that use an app password stop reaching your Diary files until you turn sharing on again. The app passwords stay, and nothing in your Diary is changed or deleted."
        action="Turn off sharing"
        onConfirm={() => { setAskOff(false); void turnOff(); }}
        onClose={() => setAskOff(false)}
      />
    </section>
  );
}

function ConnectorsSection() {
  const [items, setItems] = useState<Connector[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState<(MadeConnector & { name: string }) | null>(null);
  const [asking, setAsking] = useState<Connector | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    setLoadError('');
    try { const l = await listConnectors(); if (live.current) setItems(l); }
    catch { if (live.current) setLoadError(LIST_FAILED); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const n = name.trim();
    if (busy || !n) return;
    setBusy(true); setError('');
    try {
      const c = await createConnector(n);
      if (!live.current) return;
      setMade({ ...c, name: n }); setName('');
      await load();
    } catch (e) { if (live.current) setError(plainError(e, MAKE_FAILED)); }
    finally { if (live.current) setBusy(false); }
  };
  const revoke = async (c: Connector) => {
    setBusy(true); setError('');
    try {
      await revokeConnector(c.id);
      if (live.current && made?.id === c.id) setMade(null);
      await load();
    } catch (e) { if (live.current) setError(plainError(e, REVOKE_FAILED)); }
    finally { if (live.current) setBusy(false); }
  };

  return (
    <section aria-label="Diary connectors" className="flex flex-col gap-3 border-t border-border pt-6">
      <h2 className="text-sm font-medium text-fg">Connectors</h2>
      <p className="text-sm text-fg-muted">A connector lets one other app read and write your Diary files. It carries no other access: not your chats, projects or settings. You can revoke it here at any time.</p>
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-danger">{loadError}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {items === null && !loadError && <p role="status" className="text-sm text-fg-subtle">Loading your connectors…</p>}
      {items && items.length === 0 && <p className="text-sm text-fg-subtle">No app is connected.</p>}
      {items && items.length > 0 && (
        <ul aria-label="Connectors" className="flex list-none flex-col">
          {items.map((c) => (
            <li key={c.id} className="flex items-center gap-2 border-t border-border py-2 text-sm first:border-t-0">
              <span className="flex min-w-0 flex-1 flex-col"><span className="break-words text-fg">{c.name}</span><span className={note}>Added {day(c.createdAt)}</span></span>
              <Button variant="outline" size="sm" className="shrink-0 border-danger text-danger hover:bg-hover" disabled={busy} aria-label={`Revoke ${c.name}`} onClick={() => setAsking(c)}>Revoke</Button>
            </li>
          ))}
        </ul>
      )}

      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <label htmlFor="diary-connector-name" className="sr-only">Name this connector</label>
        <Input id="diary-connector-name" className="min-w-0 flex-1" value={name} maxLength={80} disabled={busy} placeholder="Name it, for example Diary on my phone" onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="outline" disabled={busy || !name.trim()}>{busy ? 'Working…' : 'Add connector'}</Button>
      </form>

      {made && (
        <section aria-label="New connector: what to enter" className="flex flex-col gap-3 rounded-lg border border-brand p-3">
          <p role="status" className="text-sm text-warning">Copy the credential now. It is shown only this once, because Noevia keeps only a fingerprint of it. After you press Done it cannot be shown again, only revoked and replaced.</p>
          <SecretRow label={`Address for ${made.name}`} value={made.url} />
          <SecretRow label={`Credential for ${made.name}`} value={made.token} />
          <Button size="sm" variant="secondary" className="self-start" onClick={() => setMade(null)}>Done</Button>
        </section>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <Confirm
        open={asking !== null}
        title={asking ? `Revoke “${asking.name}”?` : ''}
        body="That app stops being able to read or write your Diary right away. Anything it has already copied stays where it is."
        action="Revoke"
        onConfirm={() => { const c = asking; setAsking(null); if (c) void revoke(c); }}
        onClose={() => setAsking(null)}
      />
    </section>
  );
}
