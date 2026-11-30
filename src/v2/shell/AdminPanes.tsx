import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { Badge } from '../components/ui/badge';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { createInvitation, createRecovery, deleteUser, fetchUsers, setUserDisabled, type AuthUser } from '../../shared/api';
import { FEATURES_CHANGED, fetchFeatureSettings, saveFeature, type FeatureInfo } from '../../components/features/api';
import { t } from '../../shared/i18n';
import type { MessageKey } from '../../shared/i18n';
import { useSession } from '../data/session';
import { plainError } from '../lib/errors';
import { Choice, Row, Section } from './SettingsPanes';

// G13 Members and G14 Features: administrator-only Settings panes. Each pane is guarded twice: the Settings dialog
// does not list it for anyone else, and the pane itself renders nothing (and sends no /api/admin/* request) unless
// the signed-in account is an administrator. The server is the real gate; this only decides what is worth asking for.
// Requests are classic's own (src/api.ts and components/features/api.ts); nothing here is a new route.

/** The link a person opens to join or to set a new password: classic's own address shape. */
export function memberLink(kind: 'invite' | 'recovery', token: string, origin: string): string {
  return `${origin}/?${kind}=${encodeURIComponent(token)}`;
}

/** A moment the server sent as seconds or milliseconds, in words; '' when it is not a usable time. */
export function whenExpires(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
  const d = new Date(value < 1e12 ? value * 1000 : value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
}

interface MadeLink { title: string; hint: string; url: string; expires: string }
type Confirm = { kind: 'disable' | 'remove'; person: AuthUser };

export function MembersPane() {
  const { user } = useSession();
  if (user.role !== 'admin') return null;
  return <Members selfId={user.id} />;
}

function Members({ selfId }: { selfId: string }) {
  const [people, setPeople] = useState<AuthUser[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyNow = useRef(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [link, setLink] = useState<MadeLink | null>(null);
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [typed, setTyped] = useState('');
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    try {
      const { users } = await fetchUsers();
      if (mine === asked.current) { setPeople(users); setLoadError(''); }
    } catch {
      if (mine === asked.current) setLoadError('The list of people could not be loaded. Try again.');
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); return () => { asked.current += 1; }; }, [load]);

  /** One change at a time; the list is read again afterwards so the screen shows what the server holds. */
  const run = async (action: () => Promise<unknown>, done: string, failed: string) => {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ ok: true, text: done });
      try { const { users } = await fetchUsers(); setPeople(users); setLoadError(''); }
      catch { setMessage({ ok: true, text: `${done} The list could not be refreshed: press Reload list to check.` }); }
    } catch (e) {
      setMessage({ ok: false, text: plainError(e, failed) });
    } finally {
      busyNow.current = false;
      setBusy(false);
    }
  };

  const makeLink = async (kind: 'invite' | 'recovery', person?: AuthUser) => {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(true);
    setMessage(null);
    setCopy('idle');
    try {
      const made = kind === 'invite' ? await createInvitation(role) : await createRecovery(person!.id);
      setLink({
        url: memberLink(kind, made.token, window.location.origin),
        title: kind === 'invite' ? `Invitation link for a new ${role === 'admin' ? 'administrator' : 'member'}` : `Recovery link for ${person!.displayName}`,
        hint: kind === 'invite'
          ? 'Send this link to the person you are inviting. It works once and stops working after 24 hours.'
          : `Send this link to ${person!.displayName}. They open it to choose a new password. It works once, and using it signs them out everywhere.`,
        expires: whenExpires(made.expiresAt),
      });
      if (kind === 'invite' && role === 'admin') setRole('member'); // an administrator link is a one-off
    } catch (e) {
      setLink(null);
      setMessage({ ok: false, text: plainError(e, kind === 'invite' ? 'The invitation could not be made. Try again.' : 'The recovery link could not be made. Try again.') });
    } finally {
      busyNow.current = false;
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); setCopy('done'); }
    catch { setCopy('failed'); }
  };

  const closeConfirm = () => { setConfirm(null); setTyped(''); };
  const person = confirm?.person;
  const typedOk = confirm?.kind !== 'remove' || typed === person?.username;

  return (
    <>
      <Section title="People with access" hint="Everyone who can sign in to this Noevia.">
        {loading && !people && <p role="status" className="text-xs text-fg-subtle">Loading people…</p>}
        {loadError && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-xs text-danger">{loadError}</p>
            <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
          </div>
        )}
        {people && people.length === 0 && <p className="text-xs text-fg-subtle">Nobody else has an account yet.</p>}
        <ul aria-label="People" className="flex flex-col gap-2">
          {(people ?? []).map((p) => (
            <li key={p.id} className="flex min-h-touch flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-surface p-3">
              {/* The name keeps one line (the full name is in the tooltip); the badges and buttons sit beside it when
                  there is room and drop to their own line when there is not, so nothing overlaps at any width. */}
              <span className="flex min-w-0 flex-1 basis-32 flex-col">
                <span className="truncate text-sm text-fg" title={p.displayName || p.username}>{p.displayName || p.username}</span>
                <span className="truncate text-xs text-fg-subtle" title={`@${p.username}`}>@{p.username}</span>
              </span>
              <span className="flex w-full flex-wrap items-center justify-start gap-1.5 sm:w-auto sm:justify-end">
                  <Badge variant="outline">{p.role === 'admin' ? 'Administrator' : 'Member'}</Badge>
                  {p.disabled && <Badge variant="warning">Switched off</Badge>}
                  {p.id === selfId && <Badge variant="default">You</Badge>}
                  {p.id !== selfId && (
                    <>
                      <Button size="sm" variant="secondary" disabled={busy} aria-label={`Make a recovery link for ${p.displayName || p.username}`} onClick={() => void makeLink('recovery', p)}>Recovery link</Button>
                      {p.disabled
                        ? <Button size="sm" variant="secondary" disabled={busy} aria-label={`Switch ${p.displayName || p.username} back on`} onClick={() => void run(() => setUserDisabled(p.id, false), `${p.displayName || p.username} can sign in again.`, 'That did not save. Try again.')}>Switch on</Button>
                        : <Button size="sm" variant="secondary" disabled={busy} aria-label={`Switch ${p.displayName || p.username} off`} onClick={() => setConfirm({ kind: 'disable', person: p })}>Switch off</Button>}
                      <Button size="sm" variant="outline" className="border-danger text-danger hover:bg-hover" disabled={busy} aria-label={`Remove ${p.displayName || p.username}`} onClick={() => { setTyped(''); setConfirm({ kind: 'remove', person: p }); }}>Remove</Button>
                    </>
                  )}
              </span>
            </li>
          ))}
        </ul>
        <Button size="sm" variant="ghost" className="self-start" disabled={loading || busy} onClick={() => void load()}>{loading ? 'Loading…' : 'Reload list'}</Button>
      </Section>

      <Section title="Invite someone" hint="Make a one-time link. Whoever opens it picks their own username and password.">
        <Choice label="They join as" value={role} disabled={busy} onChange={setRole} options={[['member', 'Member'], ['admin', 'Administrator']] as const} />
        <Button variant="secondary" className="self-start" disabled={busy || loading} onClick={() => void makeLink('invite')}>Create invitation link</Button>
      </Section>

      {link && (
        <section aria-label={link.title} className="flex flex-col gap-2 rounded-lg border border-brand p-3">
          <h3 className="text-sm font-medium text-fg">{link.title}</h3>
          <p className="text-xs text-fg-muted">{link.hint}</p>
          <p className="text-xs text-warning">This link is shown only here and only now. Copy it before you close this page.</p>
          <div className="flex items-center gap-2">
            <Input readOnly value={link.url} aria-label="The link" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="secondary" onClick={() => void copyLink()}>{copy === 'done' ? <Check className="text-success" /> : <Copy />} {copy === 'done' ? 'Copied' : 'Copy link'}</Button>
          </div>
          {copy === 'failed' && <p role="alert" className="text-xs text-danger">Could not copy it automatically. Select the link above and copy it by hand.</p>}
          {link.expires && <p className="text-xs text-fg-subtle">Expires {link.expires}.</p>}
          <Button size="sm" variant="ghost" className="self-start" onClick={() => { setLink(null); setCopy('idle'); }}>I have copied it</Button>
        </section>
      )}

      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}

      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o) closeConfirm(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === 'remove' ? `Remove ${person?.displayName || person?.username}?` : `Switch off ${person?.displayName || person?.username}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'remove'
                ? `This permanently deletes the account @${person?.username}. They can no longer sign in, and this cannot be undone. Files kept in connected storage are not deleted.`
                : `${person?.displayName || person?.username} (@${person?.username}) will be signed out and cannot sign in until you switch them back on. Nothing of theirs is deleted.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirm?.kind === 'remove' && (
            <label className="flex flex-col gap-1.5 text-xs text-fg-muted">
              Type {person?.username} to confirm
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              disabled={!typedOk}
              onClick={() => {
                const c = confirm;
                if (!c) return;
                const name = c.person.displayName || c.person.username;
                if (c.kind === 'remove') void run(() => deleteUser(c.person.id, c.person.username), `${name} was removed.`, 'That person could not be removed. Try again.');
                else void run(() => setUserDisabled(c.person.id, true), `${name} is switched off.`, 'That did not save. Try again.');
              }}
            >
              {confirm?.kind === 'remove' ? 'Remove for good' : 'Switch off'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** The catalogue's wording for a server id, or the server's English when this build has none. */
const worded = (key: string, fallback: string): string => { const text = t(key as MessageKey); return text === key ? fallback : text; };

export function FeaturesPane() {
  const { user } = useSession();
  if (user.role !== 'admin') return null;
  return <Features />;
}

function Features() {
  const [features, setFeatures] = useState<FeatureInfo[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const asked = useRef(0);

  const load = useCallback(() => {
    const mine = ++asked.current;
    fetchFeatureSettings()
      .then((f) => { if (mine === asked.current) { setFeatures(f); setError(''); } })
      .catch(() => { if (mine === asked.current) setError('The feature list could not be loaded. Try again.'); });
  }, []);
  useEffect(() => { load(); return () => { asked.current += 1; }; }, [load]);

  const toggle = async (f: FeatureInfo) => {
    if (busy) return;
    setBusy(f.name);
    setError('');
    try {
      const saved = await saveFeature(f.name, !f.enabled);
      setFeatures((list) => list?.map((x) => (x.name === saved.name ? saved : x)) ?? null);
      window.dispatchEvent(new Event(FEATURES_CHANGED));
    } catch (e) {
      setError(plainError(e, `${worded(`features.item.${f.id ?? f.name}.label`, f.label)} could not be changed. Try again.`));
    } finally { setBusy(''); }
  };

  const list = (experimental: boolean) => (features ?? []).filter((f) => !!f.experimental === experimental).map((f) => {
    const id = f.id ?? f.name;
    const label = worded(`features.item.${id}.label`, f.label);
    const unavailableKey = f.unavailableId === 'decisionSetup' ? 'features.unavailable.decisionSetupModels' : `features.unavailable.${f.unavailableId}`;
    const unavailable = f.unavailable ? (f.unavailableId ? worded(unavailableKey, f.unavailable) : f.unavailable) : '';
    const status = busy === f.name ? 'Saving…' : unavailable || (f.locked ? 'Set by how this server was installed, so it cannot be changed here.' : '');
    return (
      <Row key={f.name} label={label} hint={[worded(`features.item.${id}.description`, f.description), status].filter(Boolean).join(' ')}>
        <span className="flex flex-col items-end gap-1">
          <Switch aria-label={label} checked={f.enabled} disabled={f.locked || !!busy || (!!f.unavailable && !f.enabled)} onCheckedChange={() => void toggle(f)} />
          {f.pendingRestart && <span role="status" className="text-xs text-warning">Saved. Restart the server to apply this.</span>}
        </span>
      </Row>
    );
  });
  const regular = list(false);
  const experiments = list(true);

  return (
    <>
      <Section title="Server features" hint="Optional abilities for everyone on this server. These are saved on the server, so they apply to every person and every device.">
        {!features && !error && <p role="status" className="text-xs text-fg-subtle">Loading features…</p>}
        {features && regular.length === 0 && <p className="text-xs text-fg-subtle">This server has no optional features to switch.</p>}
        {regular}
      </Section>
      {experiments.length > 0 && (
        <Section title="Experiments" hint="Try different behaviour for everyone on this server. Each one says what it changes. Switch it off to go back to how Noevia normally works.">
          {experiments}
        </Section>
      )}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{error}</p>
          {!features && <Button size="sm" variant="secondary" onClick={load}>Try again</Button>}
        </div>
      )}
      <p className="text-xs text-fg-subtle">These switches are for the whole server. The separate &quot;Show unfinished features&quot; switch under Advanced only changes this browser.</p>
    </>
  );
}
