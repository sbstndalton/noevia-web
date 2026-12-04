import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { fetchAutoRoles, fetchInstalledModels, type AutoRoles } from '../../shared/api';
import type { InstalledModel } from '../../shared/types';
import { useModelsChanged } from '../../shared/models-changed';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { fetchBudget } from '../data/engine-admin';
import { fetchDownloadJobs, fetchModelsDir, fetchRepoPreview, startDownload, type GetModelError, type RepoPreview } from '../data/engine-api';
import { fetchDevices } from '../data/engine-devices';
import { autoBudget, engineMachine } from '../data/engine-health';
import { downloadBody, type RepoChoice } from '../data/hf-paste';
import { notifyDownloadsChanged, searchHub, type HubResult } from '../data/model-catalog';
import { estimateFit, hardwareOf, remainingBytes, shownWhenFitOnly, type Fit, type Hardware } from '../data/model-fit';
import { useT, type V2Key } from '../i18n';
import { formatSizeGB } from '../i18n/format';
import '../i18n/engine';
import '../i18n/common';
import { plainError } from '../lib/errors';
import { cn } from '../lib/utils';
import { Models } from './Engine';
import type { Notice } from './EngineAdmin';

// S5 Models tab of the AI pane (plan 2026-12-02-single-pane-models-providers §2.3, A1, A3, A4, A5): "On <machine>" (the installed models, as the Engine page
// lists them) and "Available" (search the hub through the server, each repository's files with size, what is left to download and whether it fits the engine
// machine). A download starts only after the approve dialog; the downloads tray follows it. Administrators only for Available; members see the installed list.

const size = (bytes: number) => formatSizeGB(bytes / 1e9);
const TAB = 'inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
const FIT_BADGE: Record<Fit['verdict'], { key: V2Key; variant: 'success' | 'warning' | 'destructive' | 'outline' }> = {
  fits: { key: 'ai.models.fit.fits', variant: 'success' }, tight: { key: 'ai.models.fit.tight', variant: 'warning' },
  tooBig: { key: 'ai.models.fit.tooBig', variant: 'destructive' }, unknown: { key: 'ai.models.fit.unknown', variant: 'outline' },
};
const baseName = (p: string) => (p.split('/').pop() ?? p).toLowerCase();

export function FitLine({ fit, machine }: { fit: Fit; machine: string }) {
  const t = useT();
  const why = fit.reason === 'cards' ? t('ai.models.why.cards', { n: String(fit.cards ?? 2) })
    : fit.reason === 'needs' ? t('ai.models.why.needs', { need: size(fit.needBytes ?? 0), have: size(fit.haveBytes ?? 0), machine })
      : t(`ai.models.why.${fit.reason}` as V2Key, { machine });
  return (
    <span data-fit={fit.verdict} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <Badge variant={FIT_BADGE[fit.verdict].variant}>{t(FIT_BADGE[fit.verdict].key)}</Badge>
      <span data-fit-why className="text-xs text-fg-muted">{why}</span>
    </span>
  );
}

export function AiModels({ admin, catalogOn, machine }: { admin: boolean; catalogOn: boolean; machine: string | null }) {
  const t = useT();
  const where = machine ?? t('ai.models.engineMachine');
  const [view, setView] = useState<'installed' | 'available'>('installed');
  const [fitOnly, setFitOnly] = useState(true);
  const [models, setModels] = useState<InstalledModel[] | null>(null);
  const [roles, setRoles] = useState<AutoRoles | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hw, setHw] = useState<Hardware | null>(null);
  const refresh = useCallback(() => {
    fetchInstalledModels().then((rows) => { setModels(rows); setError(null); }).catch((e: unknown) => setError(plainError(e, t('engine.listFailed'))));
    if (admin) fetchAutoRoles().then((r) => setRoles(r.roles)).catch(() => undefined);
  }, [admin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { refresh(); }, [refresh]);
  useModelsChanged(refresh);
  const canGet = admin && catalogOn;
  // The hardware baseline of the engine machine (S4 readings and the automatic budget), read once when Available is first opened.
  useEffect(() => {
    if (!canGet || view !== 'available' || hw) return;
    let live = true;
    void Promise.all([fetchDevices().catch(() => null), fetchBudget().catch(() => null)]).then(([d, b]) => {
      if (!live) return;
      const m = d && d.available ? engineMachine(d.reading, null) : null;
      setHw(hardwareOf(m, autoBudget(b)) ?? { cards: [], ramBytes: null });
    });
    return () => { live = false; };
  }, [canGet, view, hw]);
  const count = models ? models.filter((m) => !m.missingFile).length : null;
  const shownView = canGet ? view : 'installed';

  return (
    <section data-ai-models aria-labelledby="ai-models-heading" className="flex flex-col gap-4">
      <h2 id="ai-models-heading" className="sr-only">{t('ai.tab.models')}</h2>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!canGet ? (
          <p data-models-view="installed" className="text-sm font-medium text-fg">
            {count === null ? t('ai.models.installed', { machine: where }) : t('ai.models.installedCount', { machine: where, n: String(count) })}
          </p>
        ) : (
          <span role="group" aria-label={t('ai.tab.models')} className="inline-flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full bg-surface p-1">
            <button type="button" data-models-view="installed" aria-pressed={shownView === 'installed'} onClick={() => setView('installed')}
              className={cn(TAB, shownView === 'installed' ? 'bg-selected font-medium text-fg' : 'text-fg-muted hover:text-fg')}>
              {count === null ? t('ai.models.installed', { machine: where }) : t('ai.models.installedCount', { machine: where, n: String(count) })}
            </button>
            <button type="button" data-models-view="available" aria-pressed={shownView === 'available'} onClick={() => setView('available')}
              className={cn(TAB, shownView === 'available' ? 'bg-selected font-medium text-fg' : 'text-fg-muted hover:text-fg')}>
              {t('ai.models.available')}
            </button>
          </span>
        )}
        {shownView === 'available' && (
          <label className="flex items-center gap-2 text-sm text-fg-muted">
            <Switch data-fit-only checked={fitOnly} onCheckedChange={setFitOnly} />
            <span>{t('ai.models.fitOnly', { machine: where })}</span>
          </label>
        )}
      </div>
      {!admin && <p className="text-xs text-fg-subtle">{t('ai.models.memberNote')}</p>}
      {shownView === 'installed' ? (
        <div className="flex flex-col gap-3">
          {admin && notice && <p role={notice.ok ? 'status' : 'alert'} className={cn('text-sm', notice.ok ? 'text-fg-muted' : 'text-danger')}>{notice.text}</p>}
          <Models models={models} error={error} roles={roles} admin={admin} onChanged={refresh} onNotice={setNotice} />
        </div>
      ) : (
        <ModelSearch hw={hw} machine={where} fitOnly={fitOnly} />
      )}
    </section>
  );
}

type Look = { state: 'idle' } | { state: 'loading' } | { state: 'failed'; text: string } | { state: 'ready'; q: string; results: HubResult[] };
type Files = { state: 'loading' } | { state: 'failed'; text: string } | { state: 'ready'; preview: RepoPreview };
interface Asking { repo: string; choice: RepoChoice; fit: Fit }

function ModelSearch({ hw, machine, fitOnly }: { hw: Hardware | null; machine: string; fitOnly: boolean }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [look, setLook] = useState<Look>({ state: 'idle' });
  const [open, setOpen] = useState<Record<string, Files>>({});
  const [done, setDone] = useState<Record<string, number>>({});
  const [asking, setAsking] = useState<Asking | null>(null);
  const [dir, setDir] = useState<{ path: string | null; free: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Notice | null>(null);

  const search = async () => {
    const text = q.trim();
    if (!text) return;
    setLook({ state: 'loading' }); setResult(null);
    try { setLook({ state: 'ready', q: text, results: await searchHub(text) }); } catch (e) {
      const err = e as GetModelError;
      setLook({ state: 'failed', text: err.code === 'rateLimited' ? t('engine.get.errRateLimited') : err.status === 401 || err.status === 403 ? t('engine.api.adminOnly') : t('ai.models.search.failed') });
    }
  };
  const toggle = (repo: string) => {
    if (open[repo]) { setOpen(({ [repo]: _gone, ...rest }) => rest); return; }
    setOpen((o) => ({ ...o, [repo]: { state: 'loading' } }));
    // What is on disk of a running download, so "left to download" is the real rest (A3).
    void fetchDownloadJobs().then((jobs) => setDone((d) => ({ ...d, ...Object.fromEntries(jobs.filter((j) => j.done !== null).map((j) => [baseName(j.filename), j.done ?? 0])) }))).catch(() => undefined);
    fetchRepoPreview(repo).then((preview) => setOpen((o) => (o[repo] ? { ...o, [repo]: { state: 'ready', preview } } : o)))
      .catch((e: unknown) => setOpen((o) => (o[repo] ? { ...o, [repo]: { state: 'failed', text: plainError(e, t('engine.get.errLookup')) } } : o)));
  };
  const ask = (a: Asking) => {
    setAsking(a); setResult(null);
    if (!dir) void fetchModelsDir().then(setDir);
  };
  const confirm = async () => {
    if (!asking || busy) return;
    setBusy(true);
    try {
      await startDownload(downloadBody(asking.repo, asking.choice));
      notifyDownloadsChanged();
      setResult({ ok: true, text: t('ai.models.queued') });
    } catch (e) {
      const err = e as GetModelError;
      setResult({ ok: false, text: err.status === 409 ? t('engine.get.errBusy') : t('ai.models.startFailed') });
    } finally { setBusy(false); setAsking(null); }
  };

  const results = look.state === 'ready' ? look.results.filter((r) => shownWhenFitOnly(estimateFit(r.smallest, hw, r.smallestFit), fitOnly) || r.have.length > 0) : [];
  return (
    <div className="flex flex-col gap-3">
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <Input data-hub-search aria-label={t('ai.models.search.label')} placeholder={t('ai.models.search.placeholder')} value={q} onChange={(e) => setQ(e.target.value)}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} className="w-full min-w-0 sm:flex-1" />
        <Button type="submit" variant="secondary" disabled={!q.trim() || look.state === 'loading'}>{look.state === 'loading' ? t('ai.models.search.busy') : t('ai.models.search.button')}</Button>
      </form>
      {look.state === 'failed' && <p role="alert" className="text-sm text-danger">{look.text}</p>}
      {result && <p role={result.ok ? 'status' : 'alert'} data-download-result className={cn('text-sm', result.ok ? 'text-fg-muted' : 'text-danger')}>{result.text}</p>}
      {look.state === 'ready' && results.length === 0 && <p className="text-sm text-fg-muted">{t('ai.models.search.none', { q: look.q })}</p>}
      {results.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-lg bg-surface">
          {results.map((r) => {
            const files = open[r.repo];
            const Chevron = files ? ChevronDown : ChevronRight;
            return (
              <li key={r.repo} data-hub-result={r.repo} className="flex flex-col">
                <button type="button" aria-expanded={!!files} aria-label={t('ai.models.expand', { repo: r.repo })} onClick={() => toggle(r.repo)}
                  className="flex min-h-touch w-full items-center gap-2 px-3 py-2.5 text-left outline-none hover:bg-hover focus-visible:bg-hover">
                  <Chevron className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg" title={r.repo}>{r.repo}</span>
                  {r.have.length > 0 && <Badge variant="outline">{t('ai.models.installed', { machine })}</Badge>}
                </button>
                {files?.state === 'loading' && <p role="status" className="px-9 pb-3 text-xs text-fg-subtle">{t('ai.models.loadingQuants')}</p>}
                {files?.state === 'failed' && <p role="alert" className="px-9 pb-3 text-xs text-danger">{files.text}</p>}
                {files?.state === 'ready' && (
                  <QuantRows repo={r.repo} preview={files.preview} have={r.have} done={done} hw={hw} machine={machine} fitOnly={fitOnly} onDownload={ask} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AlertDialog open={!!asking} onOpenChange={(o) => { if (!o && !busy) setAsking(null); }}>
        <AlertDialogContent data-approve-download>
          {asking && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('ai.models.approve.title', { file: `${asking.repo} · ${asking.choice.quant ?? baseName(asking.choice.path)}` })}</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="flex flex-col gap-2 text-sm text-fg-muted">
                    <span data-approve-size>{t('ai.models.approve.size', { size: size(asking.choice.bytes) })}</span>
                    <FitLine fit={asking.fit} machine={machine} />
                    <span data-approve-where>{dir?.path ? t('ai.models.approve.where', { path: dir.path, machine }) : t('ai.models.approve.whereNoPath', { machine })}</span>
                    {dir?.free != null && <span>{t('ai.models.approve.free', { free: size(dir.free) })}</span>}
                    <span className="text-xs text-fg-subtle">{t('ai.models.approve.note')}</span>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>{t('common.cancel')}</AlertDialogCancel>
                <AlertDialogAction data-approve-confirm disabled={busy} onClick={(e) => { e.preventDefault(); void confirm(); }}>{t('ai.models.approve.confirm')}</AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function QuantRows({ repo, preview, have, done, hw, machine, fitOnly, onDownload }: {
  repo: string; preview: RepoPreview; have: string[]; done: Record<string, number>; hw: Hardware | null; machine: string; fitOnly: boolean; onDownload: (a: Asking) => void;
}) {
  const t = useT();
  const haveSet = new Set(have.map(baseName));
  const rows = preview.choices.map((c) => ({ c, fit: estimateFit(c.bytes, hw, c.fit), have: haveSet.has(baseName(c.path)) }))
    .filter((x) => x.have || shownWhenFitOnly(x.fit, fitOnly));
  if (rows.length === 0) return <p className="px-9 pb-3 text-xs text-fg-muted">{t('ai.models.noQuants')}</p>;
  return (
    <ul aria-label={t('ai.models.quants', { repo })} className="flex flex-col gap-1 px-3 pb-3 sm:pl-9">
      {rows.map(({ c, fit, have: on }) => {
        const left = remainingBytes(c.bytes, on, done[baseName(c.path)] ?? null);
        return (
          <li key={c.key} data-quant-row={c.quant ?? c.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-field px-3 py-2">
            <span className="w-20 shrink-0 text-sm font-medium text-fg">{c.quant ?? t('engine.get.noQuant')}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span data-quant-size className="text-xs tabular-nums text-fg-muted">
                {c.bytes > 0 ? size(c.bytes) : t('ai.models.sizeUnknown')}
                {left === 0 ? ` · ${t('ai.models.downloaded')}` : left !== null && left < c.bytes ? ` · ${t('ai.models.left', { size: size(left) })}` : ''}
              </span>
              <FitLine fit={fit} machine={machine} />
            </span>
            <Button size="sm" variant="secondary" data-quant-download disabled={on || !(c.bytes > 0)} onClick={() => onDownload({ repo, choice: c, fit })}>
              {t('ai.models.download')}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
