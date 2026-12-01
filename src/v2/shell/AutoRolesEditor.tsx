import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Section } from './settings-ui';
import { fetchAutoRoles, fetchInstalledModels, setAutoRoles } from '../../shared/api';
import { notifyModelsChanged } from '../../shared/models-changed';
import { modelDisplayName } from '../../shared/model-display-name';
import type { InstalledModel } from '../../shared/types';
import {
  ROLE_ORDER, buildRolesBody, emptyDraft, isRequiredRole, parseRolesReply, roleChoices, roleState, sameDraft, saveFailureKey, suggestFor,
  type RoleId, type RolesDraft, type RolesReply,
} from '../lib/auto-roles';
import '../i18n/common';
import '../i18n/settings';
import { useT, type V2Key } from '../i18n';

// Settings > Models & routing > Automatic roles (#3505). One picker per role, per account: saved with one whole-body PUT, because the
// server refuses the entire save when any role still names a model it does not serve (see lib/auto-roles.ts).

const roleName = (r: RoleId): V2Key => `settings.engine.role.${r}`;
const roleHelp = (r: RoleId): V2Key => `settings.engine.roles.help.${r}`;
const roleUnset = (r: Exclude<RoleId, 'fast' | 'smart'>): V2Key => `settings.engine.roles.unset.${r}`;

export function AutoRolesEditor() {
  const t = useT();
  const [reply, setReply] = useState<RolesReply | null>(null);
  const [rows, setRows] = useState<InstalledModel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<RolesDraft>(emptyDraft());
  const [draft, setDraft] = useState<RolesDraft>(emptyDraft());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [focusRole, setFocusRole] = useState<RoleId | null>(null);
  const selects = useRef<Partial<Record<RoleId, HTMLSelectElement | null>>>({});
  const uid = useId();

  useEffect(() => {
    let live = true;
    Promise.all([fetchAutoRoles(), fetchInstalledModels()])
      .then(([raw, models]) => {
        if (!live) return;
        const parsed = parseRolesReply(raw);
        setReply(parsed); setRows(models); setSaved(parsed.roles); setDraft(parsed.roles);
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!focusRole) return;
    selects.current[focusRole]?.focus();
    setFocusRole(null);
  }, [focusRole]);

  const edit = useCallback((role: RoleId, value: string) => {
    setDraft((d) => ({ ...d, [role]: value }));
    setResult(null);
  }, []);

  if (failed) return <Section title={t('settings.engine.roles.title')}><p role="status" className="text-xs text-fg-muted">{t('settings.loadFailed')}</p></Section>;
  if (!reply || !rows) return <Section title={t('settings.engine.roles.title')} hint={t('settings.engine.roles.hint')}><p role="status" className="text-xs text-fg-muted">{t('common.loading')}</p></Section>;

  const choices = roleChoices(rows);
  const plan = buildRolesBody(draft, reply, choices);
  const dirty = !sameDraft(plan.body, saved);
  const blocked = plan.unresolved.length > 0;
  const blockedId = `${uid}-blocked`;

  const save = async () => {
    if (busy || blocked) return;
    setBusy(true); setResult(null);
    try {
      await setAutoRoles(plan.body);
      notifyModelsChanged();
      setSaved(plan.body); setDraft(plan.body);
      setReply((r) => (r ? { ...r, roles: plan.body, missing: {} } : r));
      setResult({ ok: true, text: t('settings.engine.roles.saved') });
      // Re-read quietly: the server's own view of what is missing, in case another change landed meanwhile.
      fetchAutoRoles().then((raw) => setReply((r) => { const next = parseRolesReply(raw); return r && sameDraft(next.roles, plan.body) ? next : r; })).catch(() => undefined);
    } catch (e) {
      // The edits stay as they are, so the person can fix them and save again.
      setResult({ ok: false, text: t(saveFailureKey(e)) });
    } finally { setBusy(false); }
  };

  return (
    <Section title={t('settings.engine.roles.title')} hint={t('settings.engine.roles.hint')}>
      {choices.length === 0 && <p role="status" className="text-xs text-fg-muted">{t('settings.engine.roles.noModels')}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {ROLE_ORDER.map((role) => {
          const value = draft[role];
          const state = roleState(role, value, reply, choices);
          const gone = state === 'gone';
          const machine = reply.machine[role];
          const options = roleChoices(rows, role);
          const suggestion = gone ? suggestFor(role, draft, reply, rows) : null;
          const selectId = `${uid}-${role}`;
          const describedBy = [`${selectId}-help`, gone && `${selectId}-gone`].filter(Boolean).join(' ');
          const unsetLabel = isRequiredRole(role) ? '' : t(roleUnset(role as Exclude<RoleId, 'fast' | 'smart'>));
          return (
            <div key={role} data-role={role} className="flex min-w-0 flex-col gap-2 rounded-lg bg-surface p-3">
              <div className="flex min-w-0 flex-col">
                <label htmlFor={selectId} className="text-sm text-fg">{t(roleName(role))}</label>
                <span id={`${selectId}-help`} className="break-words text-xs text-fg-muted">{machine ? t('settings.engine.roles.machineNote', { machine: machine.machine || '—' }) : t(roleHelp(role))}</span>
              </div>
              <select id={selectId} ref={(el) => { selects.current[role] = el; }} value={value} disabled={busy || !!machine} aria-describedby={describedBy}
                aria-invalid={gone || undefined} onChange={(e) => edit(role, e.target.value)}
                className="min-h-touch w-full min-w-0 rounded-md bg-field px-2 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60">
                {machine ? <option value={machine.model}>{modelDisplayName(machine.model)}</option> : (
                  <>
                    {isRequiredRole(role)
                      ? !value && <option value="" disabled>{t('settings.engine.roles.choose')}</option>
                      : <option value="">{unsetLabel}</option>}
                    {gone && <option value={value} disabled>{t('settings.engine.roles.goneOption', { model: modelDisplayName(value) })}</option>}
                    {options.map((m) => <option key={m.name} value={m.name}>{modelDisplayName(m.name)}</option>)}
                  </>
                )}
              </select>
              {gone && (
                <div id={`${selectId}-gone`} className="flex min-w-0 flex-col gap-2 rounded-md bg-danger/10 p-2.5 text-sm text-fg">
                  <p className="flex min-w-0 items-start gap-2">
                    <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" strokeWidth={2} />
                    <span className="min-w-0 break-words">
                      <span className="font-medium">{t('settings.engine.roles.goneLabel')} </span>
                      {t('settings.engine.roles.gone', { role: t(roleName(role)), model: modelDisplayName(value) })}{' '}
                      {isRequiredRole(role) ? t('settings.engine.roles.goneRequired') : t('settings.engine.roles.goneOptional', { choice: unsetLabel })}
                    </span>
                  </p>
                  {suggestion && (
                    <Button variant="outline" size="sm" className="min-h-touch self-start" disabled={busy}
                      aria-label={t('settings.engine.roles.useFor', { model: modelDisplayName(suggestion), role: t(roleName(role)) })}
                      onClick={() => { edit(role, suggestion); setFocusRole(role); }}>
                      {t('settings.engine.roles.use', { model: modelDisplayName(suggestion) })}
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {blocked && (
        <p id={blockedId} role="status" className="text-xs text-fg-muted">
          {t('settings.engine.roles.blocked', { roles: plan.unresolved.map((r) => t(roleName(r))).join(', ') })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || blocked || !dirty} aria-describedby={blocked ? blockedId : undefined} className="min-h-touch" onClick={() => void save()}>
          {busy ? t('common.saving') : t('settings.engine.roles.save')}
        </Button>
        <Button variant="outline" className="min-h-touch" disabled={busy || sameDraft(draft, saved)} onClick={() => { setDraft(saved); setResult(null); }}>
          {t('settings.engine.roles.reset')}
        </Button>
      </div>
      {result && <p role={result.ok ? 'status' : 'alert'} className={cn('text-xs', result.ok ? 'text-fg-muted' : 'text-danger')}>{result.text}</p>}
    </Section>
  );
}
