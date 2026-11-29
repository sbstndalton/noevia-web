import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { useSession } from '../data/session';
import { WebAddressError, fetchWebAddress, normalizeOrigin, removeEarlierAddress, saveWebAddress, type WebAddress } from '../data/web-address-api';
import { plainError } from '../lib/errors';
import { Section } from './SettingsPanes';

// G15 Web address: administrator-only, like Members. Before saving, the server opens the new address itself and checks that
// it reaches this same Noevia, so a typo or a missing tunnel route cannot lock anyone out; earlier addresses keep working
// for sign-in until they are removed here.

/** Whether the typed text can be an address at all (classic leaves the rest to the server). */
function looksLikeAddress(origin: string): boolean {
  try { const u = new URL(origin); return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.length > 0; } catch { return false; }
}

export function WebAddressPane() {
  const { user } = useSession();
  if (user.role !== 'admin') return null;
  return <WebAddressForm />;
}

type Confirm = { kind: 'anyway'; origin: string } | { kind: 'remove'; origin: string } | null;

function WebAddressForm() {
  const [current, setCurrent] = useState<WebAddress | null>(null);
  const [value, setValue] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [unreachable, setUnreachable] = useState(false);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const busyNow = useRef(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoadError('');
    try {
      const a = await fetchWebAddress();
      if (mine === asked.current) { setCurrent(a); setValue((v) => v || a.origin); }
    } catch (e) {
      if (mine === asked.current) setLoadError(plainError(e, 'The web address could not be loaded. Try again.'));
    }
  }, []);
  useEffect(() => { void load(); return () => { asked.current += 1; }; }, [load]);

  const save = async (force: boolean) => {
    if (busyNow.current) return;
    const next = normalizeOrigin(value);
    if (!looksLikeAddress(next)) { setError('That does not look like a web address. Use something like https://noevia.example.com.'); setUnreachable(false); setSaved(''); return; }
    busyNow.current = true; setBusy(true); setError(''); setSaved(''); setUnreachable(false);
    try {
      const a = await saveWebAddress(next, force);
      setCurrent(a); setValue(a.origin); setSaved(a.origin);
    } catch (e) {
      setError(plainError(e, 'The address could not be saved. Check it and try again.'));
      setUnreachable(e instanceof WebAddressError && e.unreachable);
    } finally { busyNow.current = false; setBusy(false); }
  };

  const remove = async (origin: string) => {
    if (busyNow.current) return;
    busyNow.current = true; setBusy(true); setError(''); setSaved('');
    try { setCurrent(await removeEarlierAddress(origin)); }
    catch (e) { setError(plainError(e, 'That earlier address could not be removed. Try again.')); }
    finally { busyNow.current = false; setBusy(false); }
  };

  const moved = saved && saved !== window.location.origin;
  const typed = normalizeOrigin(value);
  const unchanged = !!current && current.origin === typed;

  return (
    <>
      <p className="text-sm text-fg-muted">The address people type to open Noevia. Change it here after you have pointed the new name at this server (for example with a tunnel route).</p>

      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{loadError}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {!current && !loadError && <p role="status" className="text-xs text-fg-subtle">Loading the web address…</p>}

      {current && (
        <>
          <Section title="Current address">
            <p className="min-w-0 break-all rounded-lg border border-border bg-surface p-3 text-sm text-fg">{current.origin || 'Not set'}</p>
          </Section>

          {current.previous.length > 0 && (
            <Section title="Earlier addresses" hint="These still work for signing in. Remove one once nobody uses it any more.">
              <ul aria-label="Earlier addresses" className="flex flex-col gap-2">
                {current.previous.map((origin) => (
                  <li key={origin} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-surface p-3">
                    <span className="min-w-0 flex-1 basis-40 break-all text-sm text-fg">{origin}</span>
                    <Button size="sm" variant="outline" className="border-danger text-danger hover:bg-hover" disabled={busy} aria-label={`Remove ${origin}`} onClick={() => setConfirm({ kind: 'remove', origin })}>Remove</Button>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Change the address" hint="Noevia opens the new address itself first, to check that it reaches this server. After a change, everyone signs in again at the new address.">
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
              <label htmlFor="v2-web-address" className="text-xs text-fg-muted">New web address</label>
              <div className="flex flex-wrap gap-2">
                <Input id="v2-web-address" type="text" inputMode="url" autoComplete="off" spellCheck={false} className="min-w-0 flex-1 basis-56" placeholder="https://noevia.example.com" value={value} disabled={busy} onChange={(e) => { setValue(e.target.value); setSaved(''); setError(''); setUnreachable(false); }} />
                <Button type="submit" disabled={busy || !value.trim() || unchanged}>{busy ? 'Checking…' : 'Check and save'}</Button>
              </div>
            </form>
            {error && <p role="alert" className="text-xs text-danger">{error}</p>}
            {unreachable && (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-fg-muted">The server could not open that address from here. That is normal if it is only reachable from outside.</p>
                <Button variant="secondary" className="self-start" disabled={busy} onClick={() => setConfirm({ kind: 'anyway', origin: typed })}>Save it anyway</Button>
              </div>
            )}
            {saved && (
              <p role="status" className="text-xs text-fg-muted">
                Saved. People should now open <strong className="break-all font-medium text-fg">{saved}</strong>.
                {moved && <> <a className="text-brand underline-offset-4 hover:underline" href={saved}>Open it there</a> and sign in again.</>}
              </p>
            )}
          </Section>
        </>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === 'remove' ? 'Remove this earlier address?' : 'Save an address that could not be reached?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'remove'
                ? `${confirm.origin} will no longer be accepted for signing in. Passkeys made at that address stop working there and have to be registered again at the current address.`
                : `${confirm?.origin ?? ''} could not be opened from the server. If it is wrong, people may not be able to reach Noevia there. Earlier addresses keep working for signing in.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={() => { const c = confirm; if (!c) return; if (c.kind === 'remove') void remove(c.origin); else void save(true); }}
            >
              {confirm?.kind === 'remove' ? 'Remove address' : 'Save anyway'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
