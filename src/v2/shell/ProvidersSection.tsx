import { useContext, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { createProvider, deleteProvider, fetchProviders, testProvider, updateProvider } from '../../shared/api';
import type { Provider } from '../../shared/types';
import { plainError } from '../lib/errors';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { SessionContext } from '../data/session';
import { PROVIDER_PRESETS } from '../lib/setup-model';
import { PROVIDER_FAILURES, isNvidiaHost, parseContextInput, providerProblem } from '../lib/connections-model';
import { Row, Section } from './settings-ui';

// G12 AI services (providers): the OpenAI-compatible services this server can send chats to. Same requests as classic's
// ProviderForm.tsx and the providers card (POST /api/providers/test, then POST /api/providers; PUT /api/providers/:id to change one;
// DELETE to remove one). A key is typed into a password box, sent once and cleared; it is never shown again (only a masked hint the
// server sends back) and never stored in the browser. An administrator may share a service with every member; a member sees and
// changes only their own. The server stays the authority: a member's change to a shared service is refused there.

const note = 'text-xs text-fg-subtle';
const Field = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <label className="flex min-w-0 flex-col gap-1.5 text-sm"><span className="text-xs text-fg-muted">{label}</span>{children}{hint && <span className={note}>{hint}</span>}</label>
);

export function ProviderForm({ provider, allowShared, onSaved, onCancel }: { provider?: Provider; allowShared: boolean; onSaved: (p: Provider) => void; onCancel: () => void }) {
  const editing = !!provider;
  const [label, setLabel] = useState(provider?.label ?? '');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(provider?.defaultModel ?? '');
  const [context, setContext] = useState(provider?.contextTokens ? String(provider.contextTokens) : '');
  const [shared, setShared] = useState(false);
  const [preset, setPreset] = useState('custom');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pick = (id: string) => {
    const p = PROVIDER_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPreset(id); setLabel(p.label === 'Another service' ? '' : p.label); setBaseUrl(p.url); setError('');
  };
  const submit = async () => {
    if (busy) return;
    const draft = { label, baseUrl, apiKey, defaultModel: model, contextTokens: context };
    const problem = providerProblem(draft, provider);
    if (problem) { setError(problem); return; }
    const ctx = parseContextInput(context);
    const url = baseUrl.trim();
    const key = apiKey.trim();
    setBusy(true); setError('');
    try {
      if (provider) {
        // Only a new address or a new key can break the connection, so only then is it tested again.
        if (url.replace(/\/+$/, '') !== provider.baseUrl || key) await testProvider({ baseUrl: url, apiKey: key || undefined, providerId: provider.id });
        const saved = await updateProvider(provider.id, { label: label.trim(), baseUrl: url, ...(key ? { apiKey: key } : {}), defaultModel: model.trim(), contextTokens: ctx === 'invalid' ? null : ctx });
        setApiKey('');
        onSaved(saved);
      } else {
        // Same order as classic: prove the connection first, then keep it.
        await testProvider({ baseUrl: url, apiKey: key || undefined });
        const created = await createProvider({ label: label.trim(), baseUrl: url, apiKey: key || undefined, defaultModel: model.trim() || undefined, shared: allowShared && shared, ...(ctx && ctx !== 'invalid' ? { contextTokens: ctx } : {}) });
        setApiKey('');
        onSaved(created);
      }
    } catch (e) { setError(plainError(e, editing ? PROVIDER_FAILURES.save : PROVIDER_FAILURES.connect)); }
    finally { setBusy(false); }
  };
  return (
    <form className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3" onSubmit={(e) => { e.preventDefault(); void submit(); }} aria-label={editing ? `Change ${provider.label}` : 'Add an AI service'}>
      {!editing && (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-fg-muted">Kind of service</span>
          <select aria-label="Kind of service" value={preset} onChange={(e) => pick(e.target.value)} className="min-h-touch w-full rounded-md border border-border bg-elevated px-2 text-sm text-fg outline-none focus-visible:border-brand">
            {PROVIDER_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
      )}
      <Field label="Name" hint="Any name that helps you recognise it."><Input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} autoFocus /></Field>
      <Field label="Web address of the service" hint="For OpenAI-style services it usually ends in /v1."><Input value={baseUrl} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => { setBaseUrl(e.target.value); setError(''); }} /></Field>
      <Field label="Key (if it needs one)" hint={editing && provider?.apiKeyMasked ? 'One is saved already. Leave this empty to keep it.' : 'Stays on this server. It is not shown again.'}>
        <Input type="password" autoComplete="new-password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
      </Field>
      <Field label="Model to use (optional)" hint="Leave empty to choose later."><Input value={model} onChange={(e) => setModel(e.target.value)} /></Field>
      <Field label="Memory size in tokens (optional)" hint="How much text the service can read at once, if you know it. Leave empty to let Noevia use its default."><Input inputMode="numeric" value={context} onChange={(e) => { setContext(e.target.value); setError(''); }} /></Field>
      {isNvidiaHost(baseUrl) && <p className={note}>NVIDIA's free trial is for testing. Its terms limit what you may use it for.</p>}
      {allowShared && !editing && (
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={shared} onChange={(e) => setShared(e.target.checked)} /><span>Share with everyone on this server<span className="block text-xs text-fg-subtle">Every member can then use this service. Your key stays private.</span></span></label>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="brand" disabled={busy || !label.trim() || !baseUrl.trim()}>{busy ? (editing ? 'Saving…' : 'Connecting…') : editing ? 'Save changes' : 'Connect this service'}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** Settings > Integrations > AI services: list, add, change and remove. */
export function ProvidersSection({ onChanged }: { onChanged?: () => void }) {
  const isAdmin = useContext(SessionContext)?.user.role === 'admin';
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Provider | null>(null);
  const [status, setStatus] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetchProviders().then((v) => { if (live) { setProviders(v.providers); setError(''); } }).catch(() => { if (live) setError(PROVIDER_FAILURES.load); });
    return () => { live = false; };
  }, [tick]);
  const refresh = () => setTick((n) => n + 1);
  // A ChatGPT connection is its own card; the server is the authority on who may change a shared row, this only hides the button.
  const rows = (providers ?? []).filter((p) => p.kind !== 'chatgpt-oauth');
  const canEdit = (p: Provider) => !p.isDefault && !p.managed && (!p.shared || isAdmin);
  const remove = async (p: Provider) => {
    setStatus('');
    try { await deleteProvider(p.id); setStatus(`${p.label} was removed.`); onChanged?.(); refresh(); }
    catch { setStatus(PROVIDER_FAILURES.remove); }
  };
  return (
    <Section title="AI services" hint="OpenAI-compatible services this account can send chats to.">
      {error && <p role="alert" className="text-xs text-danger">{error} <Button size="sm" variant="ghost" onClick={refresh}>Try again</Button></p>}
      {!error && !providers && <p className={note}>Loading…</p>}
      {providers && rows.length === 0 && <p className={note}>Only the local engine so far.</p>}
      {rows.map((p) => (
        <div key={p.id} className="flex flex-col gap-2">
          <Row label={p.label} hint={[isAdmin ? p.baseUrl : '', p.apiKeyMasked ? `Key ${p.apiKeyMasked}` : '', p.shared ? 'Shared with everyone' : ''].filter(Boolean).join(' · ') || undefined}>
            {p.defaultModel && <span className="hidden min-w-0 max-w-40 truncate text-xs text-fg-subtle sm:inline">{p.defaultModel}</span>}
            {canEdit(p) && <Button size="icon-sm" variant="ghost" aria-label={`Change ${p.label}`} aria-expanded={editing === p.id} onClick={() => setEditing(editing === p.id ? null : p.id)}><Pencil /></Button>}
            {canEdit(p) && <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.label}`} onClick={() => setRemoving(p)}><Trash2 /></Button>}
          </Row>
          {editing === p.id && <ProviderForm key={p.id} provider={p} allowShared={false} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setStatus(`${p.label} was saved.`); onChanged?.(); refresh(); }} />}
        </div>
      ))}
      {adding
        ? <ProviderForm allowShared={isAdmin} onCancel={() => setAdding(false)} onSaved={(created) => { setAdding(false); setStatus(`${created.label} is connected.`); onChanged?.(); refresh(); }} />
        : <Button variant="secondary" className="self-start" onClick={() => setAdding(true)}><Plus /> Add an AI service</Button>}
      {status && <p role="status" className="text-xs text-fg-muted">{status}</p>}
      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.label}?</AlertDialogTitle>
            <AlertDialogDescription>Noevia will forget this service and its saved key{removing?.shared ? ', and everyone who uses it will lose it' : ''}. Chats that used it keep their messages, but cannot send new ones to it. You can add it again later with a new key.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => { const p = removing; setRemoving(null); if (p) void remove(p); }}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
