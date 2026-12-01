import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Button, buttonVariants } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { StatusDot } from '../components/StatusDot';
import { cn } from '../lib/utils';
import { plainError } from '../lib/errors';
import { createProvider, deleteProvider, fetchProviders, fetchRoutingMode, testProvider, updateProvider, type RoutingModeSettings } from '../../shared/api';
import { fetchMachines, machineAction, type MachineServiceId, type MachinesView } from '../../shared/machines-api';
import type { InstalledModel, Provider } from '../../shared/types';
import type { AutoRoles } from '../../shared/api';
import { ACCOUNT_PRESETS, accountProvider, otherProviders, rolesServedBy, type AccountPreset } from '../lib/provider-accounts';
import { providerFailure } from '../lib/connections-model';
import { ProvidersSection } from '../shell/ProvidersSection';
import { ChatGptCard } from '../shell/ChatGptSection';
import { useFeature } from '../data/features';
import { useT, type V2Key } from '../i18n';
import '../i18n/engine';
import '../i18n/account';
import '../i18n/common';

// "Connections": everything outside this server's own models that can answer. One card per cloud account (the T3 Code pattern: the
// account's state, how it is signed in, Sign in / Disconnect, and what it serves), the other OpenAI-compatible services and engine
// addresses, the machines that run parts of the work, and one table of who answers each role. Keys go to the server once and are
// never shown again or kept in the browser. Members see and change only their own services; machines and the role table are for
// administrators (the server refuses everyone else).

const ROLE_KEY = { fast: 'engine.role.fast', smart: 'engine.role.smart', vision: 'engine.role.vision', code: 'engine.role.code', creative: 'engine.role.creative' } as const;
const SERVICE_KEY: Record<MachineServiceId, V2Key> = {
  chatFast: 'engine.svc.chatFast', chatSmart: 'engine.svc.chatSmart', chatCode: 'engine.svc.chatCode', chatCreative: 'engine.svc.chatCreative', vision: 'engine.svc.vision', decision: 'engine.svc.decision',
  sensitivity: 'engine.svc.sensitivity', embedding: 'engine.svc.embedding', reranker: 'engine.svc.reranker', ocr: 'engine.svc.ocr', documents: 'engine.svc.documents',
};
const CHAT_SERVICE: Partial<Record<MachineServiceId, keyof AutoRoles>> = { chatFast: 'fast', chatSmart: 'smart', chatCode: 'code', chatCreative: 'creative', vision: 'vision' };
const note = 'text-xs text-fg-subtle';

// ---------- One cloud account ----------

function AccountCard({ preset, provider, admin, routing, onChanged }: { preset: AccountPreset; provider: Provider | null; admin: boolean; routing: RoutingModeSettings | null; onChanged: () => void }) {
  const t = useT();
  const [form, setForm] = useState(false);
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [confirmOff, setConfirmOff] = useState(false);
  const connected = !!provider;
  const editable = !provider || (!provider.isDefault && !provider.managed && (!provider.shared || admin));
  const serves = provider ? rolesServedBy(provider.id, routing?.mode && routing.mode !== 'local' ? routing.cloud : null) : [];
  const titleId = `v2-acct-${preset.id}`;

  const connect = async () => {
    if (busy) return;
    const apiKey = key.trim();
    if (!apiKey) { setError(t('engine.acct.needKey')); return; }
    setBusy(true); setError(''); setStatus('');
    try {
      if (provider) {
        await testProvider({ baseUrl: provider.baseUrl, apiKey, providerId: provider.id });
        await updateProvider(provider.id, { label: provider.label, baseUrl: provider.baseUrl, apiKey, defaultModel: provider.defaultModel ?? '', contextTokens: provider.contextTokens ?? null });
      } else {
        // Same order as Settings always had: prove the key works first, then keep it.
        await testProvider({ baseUrl: preset.baseUrl, apiKey });
        await createProvider({ label: preset.name, baseUrl: preset.baseUrl, apiKey, defaultModel: model.trim() || undefined, shared: admin && shared });
      }
      setKey(''); setModel(''); setForm(false);
      setStatus(t('engine.acct.connected', { name: preset.name }));
      onChanged();
    } catch (e) { setError(plainError(e, provider ? providerFailure('save') : providerFailure('connect'))); }
    finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!provider || busy) return;
    setBusy(true); setError(''); setStatus('');
    try { await deleteProvider(provider.id); setStatus(t('engine.acct.disconnected', { name: preset.name })); onChanged(); }
    catch { setError(providerFailure('remove')); }
    finally { setBusy(false); setConfirmOff(false); }
  };

  return (
    <li aria-labelledby={titleId} data-account={preset.id} className="flex min-w-0 flex-col gap-3 rounded-lg bg-field p-3">
      <div className="flex min-w-0 items-start gap-3">
        <StatusDot state={connected ? 'connected' : 'disconnected'} className="mt-1.5" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <h4 id={titleId} className="text-sm font-medium text-fg">{preset.name}</h4>
            <Badge variant={connected ? 'success' : 'outline'}>{connected ? t('account.conn.badgeConnected') : t('account.conn.badgeDisconnected')}</Badge>
          </span>
          <span className={cn(note, 'break-words')}>
            {connected
              ? [provider!.apiKeyMasked ? t('engine.acct.withKey', { key: provider!.apiKeyMasked }) : t('engine.acct.withKeySaved'), provider!.shared ? t('account.prov.sharedWith') : ''].filter(Boolean).join(' · ')
              : t('engine.acct.signInWith')}
          </span>
          {connected && <span className={note}>{serves.length ? t('engine.acct.serves', { roles: serves.map((s) => `${t(ROLE_KEY[s.role])} (${s.model})`).join(', ') }) : t('engine.acct.servesNone')}</span>}
        </div>
      </div>
      {!form && (
        <div className="flex flex-wrap items-center gap-2">
          {editable && <Button size="sm" variant={connected ? 'outline' : 'secondary'} disabled={busy} aria-label={t(connected ? 'engine.acct.replaceName' : 'engine.acct.signInName', { name: preset.name })} onClick={() => { setForm(true); setError(''); setStatus(''); }}>{connected ? t('engine.acct.replaceKey') : t('engine.acct.signIn')}</Button>}
          {connected && editable && <Button size="sm" variant="ghost" disabled={busy} aria-label={t('engine.acct.disconnectName', { name: preset.name })} onClick={() => setConfirmOff(true)}>{t('account.backups.disconnect')}</Button>}
          {connected && !editable && <span className={note}>{t('engine.acct.sharedByAdmin')}</span>}
          <a className={cn(buttonVariants({ variant: 'link', size: 'sm' }), 'px-1')} href={preset.keyPage} target="_blank" rel="noopener noreferrer">{t('engine.acct.getKey')} <ExternalLink aria-hidden /></a>
        </div>
      )}
      {form && (
        <form className="flex flex-col gap-2" aria-label={t('engine.acct.formAria', { name: preset.name })} onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-fg-muted">
            {t('engine.acct.keyLabel', { name: preset.name })}
            <Input type="password" autoComplete="new-password" placeholder={preset.keyPlaceholder} value={key} onChange={(e) => { setKey(e.target.value); setError(''); }} autoFocus />
            <span className={note}>{t('engine.acct.keyNote')}</span>
          </label>
          {!connected && (
            <label className="flex min-w-0 flex-col gap-1 text-xs text-fg-muted">
              {t('account.prov.model')}
              <Input value={model} onChange={(e) => setModel(e.target.value)} />
            </label>
          )}
          {admin && !connected && (
            <label className="flex items-start gap-2 text-xs text-fg-muted"><input type="checkbox" className="mt-0.5" checked={shared} onChange={(e) => setShared(e.target.checked)} /><span>{t('account.prov.share')}</span></label>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="brand" disabled={busy || !key.trim()}>{busy ? t('account.devices.connecting') : t('engine.acct.connect')}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setForm(false); setKey(''); setError(''); }}>{t('common.cancel')}</Button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {status && <p role="status" className="text-xs text-fg-muted">{status}</p>}
      <AlertDialog open={confirmOff} onOpenChange={(o) => { if (!busy) setConfirmOff(o); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('engine.acct.disconnectTitle', { name: preset.name })}</AlertDialogTitle>
            <AlertDialogDescription>{provider?.shared ? t('account.prov.removeBodyShared') : t('account.prov.removeBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('account.conn.keepConnected')}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} disabled={busy} onClick={(e) => { e.preventDefault(); void disconnect(); }}>{t('account.backups.disconnect')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

/** The ChatGPT plan sign-in (OpenAI's device-code flow for third-party apps), as one more account card. Administrators, server switch on. */
function ChatGptAccount() {
  const t = useT();
  return (
    <li aria-labelledby="v2-acct-chatgpt" data-account="chatgpt" className="flex min-w-0 flex-col gap-2 rounded-lg bg-field p-3">
      <h4 id="v2-acct-chatgpt" className="text-sm font-medium text-fg">{t('account.gpt.title')}</h4>
      <p className={note}>{t('engine.acct.gptNote')}</p>
      <ChatGptCard />
    </li>
  );
}

function Accounts({ admin, reloadKey, onChanged }: { admin: boolean; reloadKey: number; onChanged: () => void }) {
  const t = useT();
  const gpt = useFeature('chatgptOAuth');
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [routing, setRouting] = useState<RoutingModeSettings | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetchProviders().then((v) => { if (live) { setProviders(v.providers); setError(''); } }).catch(() => { if (live) setError(providerFailure('load')); });
    fetchRoutingMode().then((r) => { if (live) setRouting(r); }).catch(() => undefined);
    return () => { live = false; };
  }, [tick, reloadKey]);
  const changed = () => { setTick((n) => n + 1); onChanged(); };
  return (
    <section aria-labelledby="v2-conn-accounts" className="flex flex-col gap-3">
      <div>
        <h3 id="v2-conn-accounts" className="text-sm font-medium text-fg">{t('engine.conn.accounts')}</h3>
        <p className={note}>{t('engine.conn.accountsHint')}</p>
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error} <Button size="sm" variant="ghost" onClick={() => setTick((n) => n + 1)}>{t('common.tryAgain')}</Button></p>}
      {!error && !providers && <p className={note}>{t('common.loading')}</p>}
      {providers && (
        <ul className="grid gap-2 md:grid-cols-2">
          {admin && gpt.on && <ChatGptAccount />}
          {ACCOUNT_PRESETS.map((p) => <AccountCard key={p.id} preset={p} provider={accountProvider(p, providers)} admin={admin} routing={routing} onChanged={changed} />)}
        </ul>
      )}
    </section>
  );
}

// ---------- Machines ----------

function MachinesPanel({ onChanged }: { onChanged: (v: MachinesView) => void }) {
  const t = useT();
  const [view, setView] = useState<MachinesView | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const load = useCallback(() => {
    fetchMachines({ health: true }).then((v) => { setView(v); setError(''); onChanged(v); }).catch((e: unknown) => setError(plainError(e, t('engine.mach.failed'))));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const add = async () => {
    if (busy || !name.trim() || !address.trim()) return;
    setBusy(true); setStatus(null);
    try {
      const v = await machineAction({ action: 'add', name: name.trim(), address: address.trim() });
      setView(v); onChanged(v); setAdding(false); setName(''); setAddress('');
      setStatus({ ok: true, text: t('engine.mach.added', { name: name.trim() }) });
    } catch (e) { setStatus({ ok: false, text: plainError(e, t('engine.mach.addFailed')) }); } finally { setBusy(false); }
  };
  const remove = async () => {
    const m = removing;
    if (!m || busy) return;
    setBusy(true); setStatus(null);
    try { const v = await machineAction({ action: 'remove', id: m.id }); setView(v); onChanged(v); setStatus({ ok: true, text: t('engine.mach.removed', { name: m.name }) }); }
    catch (e) { setStatus({ ok: false, text: plainError(e, t('engine.mach.removeFailed')) }); } finally { setBusy(false); setRemoving(null); }
  };
  const health = (id: string) => view?.health?.machines?.[id];
  return (
    <section aria-labelledby="v2-conn-machines" className="flex flex-col gap-3">
      <div>
        <h3 id="v2-conn-machines" className="text-sm font-medium text-fg">{t('engine.conn.machines')}</h3>
        <p className={note}>{t('engine.conn.machinesHint')}</p>
      </div>
      {error && !view && <p role="alert" className="text-xs text-danger">{error} <Button size="sm" variant="ghost" onClick={load}>{t('common.tryAgain')}</Button></p>}
      {!error && !view && <p className={note}>{t('engine.mach.reading')}</p>}
      {view && (
        <ul className="grid gap-2 md:grid-cols-2">
          {view.machines.map((m) => {
            const here = view.services.filter((sv) => sv.machine === m.id || (m.builtIn && sv.machine === 'local'));
            const h = health(m.id);
            const label = m.name ?? t('engine.mach.thisMachine');
            return (
              <li key={m.id} className="flex min-w-0 flex-col gap-2 rounded-lg bg-field p-3">
                <div className="flex min-w-0 items-start gap-2">
                  <StatusDot state={h === 'up' ? 'connected' : h === 'down' || h === 'unreachable' ? 'busy' : 'idle'} className="mt-1.5" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium text-fg">{label}</span>
                    {m.address && <span className="break-all font-mono text-xs text-fg-subtle">{m.address}</span>}
                    {h && h !== 'idle' && <span className={note}>{h === 'up' ? t('engine.mach.up') : t('engine.mach.down')}</span>}
                  </span>
                  {!m.builtIn && <Button size="icon-sm" variant="ghost" aria-label={t('engine.mach.removeName', { name: label })} onClick={() => setRemoving({ id: m.id, name: label })}><Trash2 /></Button>}
                </div>
                <div className="flex flex-col gap-1">
                  {here.length === 0 && <span className={note}>{t('engine.mach.nothing')}</span>}
                  {here.map((sv) => (
                    <span key={sv.id} className="flex min-w-0 items-center justify-between gap-2 text-xs">
                      <span className="text-fg-muted">{t(SERVICE_KEY[sv.id] ?? 'engine.svc.chatFast')}</span>
                      {sv.model && <span className="truncate font-mono text-fg-subtle" title={sv.model}>{sv.model}</span>}
                    </span>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {adding ? (
        <form className="flex flex-col gap-2 rounded-lg bg-field p-3" aria-label={t('engine.mach.add')} onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-fg-muted">{t('engine.mach.name')}<Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus /></label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-fg-muted">{t('engine.mach.address')}<Input value={address} placeholder="10.0.0.5" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setAddress(e.target.value)} /><span className={note}>{t('engine.mach.addressHint')}</span></label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="brand" disabled={busy || !name.trim() || !address.trim()}>{busy ? t('common.saving') : t('engine.mach.addButton')}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAdding(false)}>{t('common.cancel')}</Button>
          </div>
        </form>
      ) : view && <Button variant="secondary" className="self-start" onClick={() => { setAdding(true); setStatus(null); }}><Plus /> {t('engine.mach.add')}</Button>}
      <p className={note}>{t('engine.mach.assignNote')}</p>
      {status && <p role={status.ok ? 'status' : 'alert'} className={cn('text-xs', status.ok ? 'text-fg-muted' : 'text-danger')}>{status.text}</p>}
      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o && !busy) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('engine.mach.removeTitle', { name: removing?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('engine.mach.removeBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('account.prov.keepIt')}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} disabled={busy} onClick={(e) => { e.preventDefault(); void remove(); }}>{t('common.remove')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

// ---------- Who answers what ----------

function WhoAnswers({ machines, roles, models }: { machines: MachinesView | null; roles: AutoRoles | null; models: InstalledModel[] | null }) {
  const t = useT();
  if (!machines) return null;
  const machineName = (id: string) => (id === 'local' ? t('engine.who.thisServer') : machines.machines.find((m) => m.id === id)?.name ?? (machines.machines.find((m) => m.id === id)?.builtIn ? t('engine.who.thisServer') : id));
  const rows = machines.services.filter((sv) => sv.enabled !== false).map((sv) => {
    const role = CHAT_SERVICE[sv.id];
    const model = sv.model ?? (role && roles ? roles[role] : undefined) ?? null;
    return { id: sv.id, model, where: machineName(sv.machine), missing: !!model && !!models && sv.machine === 'local' && !models.some((m) => m.name === model) };
  });
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="v2-conn-who" className="flex flex-col gap-3">
      <div>
        <h3 id="v2-conn-who" className="text-sm font-medium text-fg">{t('engine.conn.who')}</h3>
        <p className={note}>{t('engine.conn.whoHint')}</p>
      </div>
      <div className="overflow-x-auto rounded-lg bg-field" role="region" aria-label={t('engine.conn.who')} tabIndex={0}>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-fg-subtle">
            <tr className="border-b border-border">
              <th scope="col" className="px-3 py-2 font-normal">{t('engine.who.job')}</th>
              <th scope="col" className="px-3 py-2 font-normal">{t('engine.who.model')}</th>
              <th scope="col" className="px-3 py-2 font-normal">{t('engine.who.where')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border last:border-b-0">
                <td className="whitespace-nowrap px-3 py-2 text-fg-muted">{t(SERVICE_KEY[r.id] ?? 'engine.svc.chatFast')}</td>
                <td className="max-w-56 truncate px-3 py-2 font-mono text-xs text-fg" title={r.model ?? ''}>{r.model ?? <span className="font-sans text-fg-subtle">{t('engine.who.auto')}</span>}</td>
                <td className="whitespace-nowrap px-3 py-2 text-fg-muted">{r.where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Connections({ isAdmin, models, roles }: { isAdmin: boolean; models: InstalledModel[] | null; roles: AutoRoles | null }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [machines, setMachines] = useState<MachinesView | null>(null);
  return (
    <div className="flex flex-col gap-10">
      <Accounts admin={isAdmin} reloadKey={tick} onChanged={() => undefined} />
      <ProvidersSection
        title={t('engine.conn.otherTitle')}
        hint={t('engine.conn.otherHint')}
        addLabel={t('engine.conn.addOther')}
        only={otherProviders}
        onChanged={() => setTick((n) => n + 1)}
      />
      {isAdmin && <MachinesPanel onChanged={setMachines} />}
      {isAdmin && <WhoAnswers machines={machines} roles={roles} models={models} />}
    </div>
  );
}
