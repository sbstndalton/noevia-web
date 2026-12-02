import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Cloud,
  Cpu,
  Globe,
  KeyRound,
  Plug,
  RefreshCw,
  Server,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { fetchMachines, type MachinesView } from '../../shared/machines-api';
import {
  fetchProviderDrivers,
  fetchProviderStatus,
  fetchProviders,
  isNotFoundError,
  type ProviderDriver,
  type ProviderStatusEntry,
} from '../../shared/providers-api';
import type { Provider } from '../../shared/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { ScrollArea } from '../components/ui/scroll-area';
import { useFeature } from '../data/features';
import { SessionContext } from '../data/session';
import { useT } from '../i18n';
import '../i18n/engine';
import { plainError } from '../lib/errors';
import {
  formatCheckedRelative,
  formatProviderVersion,
  getProviderStatusSummary,
  modelKindBadgeText,
  resolveDriverMeta,
  resolveProviderMachineName,
  resolveScopeHosts,
} from '../lib/provider-status';
import { cn } from '../lib/utils';
import { Column, SurfaceLayout } from '../shell/SurfaceLayout';
import { go } from '../shell/routes';

const DRIVER_ICONS: Record<string, LucideIcon> = {
  cpu: Cpu,
  cloud: Cloud,
  bot: Bot,
  sparkles: Sparkles,
  server: Server,
  key: KeyRound,
  globe: Globe,
  plug: Plug,
  chatgpt: Sparkles,
  gemini: Sparkles,
  anthropic: Cloud,
  openai: Cloud,
  openrouter: Cloud,
};

function DriverIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = DRIVER_ICONS[icon.toLowerCase()] ?? Plug;
  return <Icon className={className} strokeWidth={1.75} aria-hidden />;
}

function StatusDotIndicator({ dot }: { dot: 'warning' | 'error' | null }) {
  if (!dot) return null;
  return (
    <span
      aria-hidden
      data-status-dot={dot}
      className={cn(
        'size-2 shrink-0 rounded-full',
        dot === 'error' ? 'bg-danger' : 'bg-warning',
      )}
    />
  );
}

export function AiSurface() {
  const t = useT();
  const session = useContext(SessionContext);
  const isAdmin = session ? session.user.role === 'admin' : false;
  const aiPane = useFeature('aiPane');
  const aiProviders = useFeature('aiProviders');
  const liveOn = useFeature('engineView').on;

  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [drivers, setDrivers] = useState<ProviderDriver[]>([]);
  const [statusById, setStatusById] = useState<Record<string, ProviderStatusEntry>>({});
  const [machines, setMachines] = useState<MachinesView | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hiddenBy404, setHiddenBy404] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const enabled = isAdmin && aiPane.on && aiProviders.on;

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setLoadingStatus(true);
    setHiddenBy404(false);
    setStatusError(null);

    fetchProviders()
      .then((res) => {
        if (!live) return;
        const rows = res.providers ?? [];
        setProviders(rows);
        setSelectedId((cur) => (cur && rows.some((r) => r.id === cur) ? cur : (rows[0]?.id ?? null)));
        setError(null);
      })
      .catch((err: unknown) => {
        if (live) setError(plainError(err, t('ai.providers.loadFailed')));
      });

    fetchProviderDrivers()
      .then((res) => {
        if (live) setDrivers(res.drivers ?? []);
      })
      .catch((err: unknown) => {
        if (live && isNotFoundError(err)) setHiddenBy404(true);
      });

    fetchProviderStatus()
      .then((res) => {
        if (!live) return;
        const map: Record<string, ProviderStatusEntry> = {};
        for (const entry of res.providers ?? []) map[entry.id] = entry;
        setStatusById(map);
        setStatusError(null);
        setNow(Date.now());
        setLoadingStatus(false);
      })
      .catch((err: unknown) => {
        if (!live) return;
        if (isNotFoundError(err)) {
          setHiddenBy404(true);
        } else {
          setStatusError(plainError(err, t('ai.providers.statusLoadFailed')));
        }
        setLoadingStatus(false);
      });

    fetchMachines()
      .then((v) => {
        if (live) setMachines(v);
      })
      .catch(() => undefined);

    return () => {
      live = false;
    };
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => clearInterval(id);
  }, [enabled]);

  const refreshStatus = useCallback(async () => {
    if (!enabled || refreshing) return;
    setRefreshing(true);
    try {
      const res = await fetchProviderStatus({ refresh: true });
      const map: Record<string, ProviderStatusEntry> = {};
      for (const entry of res.providers ?? []) map[entry.id] = entry;
      setStatusById(map);
      setStatusError(null);
      setNow(Date.now());
    } catch (err: unknown) {
      if (isNotFoundError(err)) {
        setHiddenBy404(true);
      } else {
        setStatusError(plainError(err, t('ai.providers.statusLoadFailed')));
      }
    } finally {
      setRefreshing(false);
    }
  }, [enabled, refreshing, t]);

  const latestCheckedAt = useMemo(() => {
    const entries = Object.values(statusById);
    if (entries.length === 0) return null;
    return entries.reduce((max, e) => (e.checkedAt > max ? e.checkedAt : max), entries[0]!.checkedAt);
  }, [statusById]);

  if (!enabled || hiddenBy404) return null;

  const { webHost, engineHost } = resolveScopeHosts(machines);
  const scopeSentence =
    webHost && engineHost && webHost !== engineHost
      ? t('ai.page.scopeBoth', { webHost, engineHost })
      : (engineHost ?? webHost)
        ? t('ai.page.scopeSingle', { host: (engineHost ?? webHost)! })
        : t('ai.page.scopeFallback');

  const rows = providers ?? [];
  const selectedProvider = rows.find((p) => p.id === selectedId) ?? rows[0] ?? null;
  const selectedStatus = selectedProvider ? statusById[selectedProvider.id] : undefined;
  const selectedDriver = selectedProvider ? resolveDriverMeta(selectedProvider, drivers) : null;
  const selectedSummary = selectedProvider
    ? getProviderStatusSummary(selectedProvider, selectedStatus, loadingStatus, Boolean(statusError))
    : null;
  const selectedVersion = formatProviderVersion(selectedStatus?.version);
  const selectedMachineName =
    selectedProvider && selectedDriver
      ? resolveProviderMachineName(selectedProvider, selectedDriver.id, machines)
      : null;

  return (
    <SurfaceLayout title={t('ai.page.title')}>
      <Column width="page" className="flex flex-col gap-6 py-10">
        <header className="flex flex-col gap-2">
          <h1 className="font-display text-display">{t('ai.page.title')}</h1>
          <p className="max-w-prose text-sm text-fg-muted">{scopeSentence}</p>
        </header>

        <nav aria-label={t('ai.page.navAria')} className="flex flex-wrap items-center gap-4">
          <span className="inline-flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full bg-surface p-1">
            <button
              type="button"
              data-ai-tab="providers"
              aria-current="page"
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-selected px-3 text-sm font-medium text-fg outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('ai.tab.providers')}
            </button>
            <button
              type="button"
              data-ai-tab="models"
              onClick={() => go('engine')}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-sm text-fg-muted outline-none transition-colors duration-fast hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('ai.tab.models')}
            </button>
            <button
              type="button"
              data-ai-tab="who"
              onClick={() => go('engine', 'connections')}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-sm text-fg-muted outline-none transition-colors duration-fast hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('ai.tab.whoAnswers')}
            </button>
            {liveOn && (
              <button
                type="button"
                data-ai-tab="live"
                onClick={() => go('engine', 'live')}
                className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-sm text-fg-muted outline-none transition-colors duration-fast hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('ai.tab.live')}
              </button>
            )}
          </span>
        </nav>

        <section aria-labelledby="ai-providers-heading" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="ai-providers-heading" className="text-sm font-medium text-fg">
              {t('ai.providers.title')}
            </h2>
            <div className="flex items-center gap-2 text-xs text-fg-subtle">
              <span data-providers-checked>
                {refreshing
                  ? t('ai.providers.refreshing')
                  : latestCheckedAt !== null
                    ? formatCheckedRelative(latestCheckedAt, now, t)
                    : loadingStatus
                      ? t('ai.providers.status.checking')
                      : t('ai.providers.checkedUnavailable')}
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={refreshing}
                aria-busy={refreshing}
                aria-label={t('ai.providers.refresh')}
                onClick={() => void refreshStatus()}
              >
                <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />
              </Button>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          {statusError && (
            <div
              role="alert"
              data-status-error
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-sm text-danger"
            >
              <span>{statusError}</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={refreshing}
                onClick={() => void refreshStatus()}
              >
                {t('ai.providers.retry')}
              </Button>
            </div>
          )}

          <div className="ai-providers-container">
            <div className="ai-providers-grid overflow-hidden rounded-lg bg-surface">
              <div className="ai-providers-list border-b border-border bg-field">
                <ScrollArea className="ai-providers-scroll">
                  <div className="divide-y divide-border">
                    {rows.map((provider) => {
                      const driver = resolveDriverMeta(provider, drivers);
                      const status = statusById[provider.id];
                      const summary = getProviderStatusSummary(provider, status, loadingStatus, Boolean(statusError));
                      const version = formatProviderVersion(status?.version);
                      const selected = selectedProvider?.id === provider.id;
                      return (
                        <button
                          key={provider.id}
                          type="button"
                          data-provider-row={provider.id}
                          aria-label={t('ai.providers.selectAria', { provider: provider.label })}
                          aria-pressed={selected}
                          onClick={() => setSelectedId(provider.id)}
                          className={cn(
                            'flex w-full cursor-pointer items-start gap-3 px-3 py-3 text-left transition-colors duration-instant outline-none hover:bg-hover focus-visible:bg-hover',
                            selected && 'bg-selected',
                          )}
                        >
                          <DriverIcon icon={driver.icon} className="mt-0.5 size-4 shrink-0 text-fg-muted" />
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="truncate text-sm font-medium text-fg">{provider.label}</span>
                              <span className="truncate text-xs text-fg-subtle">{driver.label}</span>
                              {version && (
                                <code className="shrink-0 text-xs text-fg-subtle">{version}</code>
                              )}
                            </span>
                            <span className="mt-1 flex items-center gap-1.5 text-xs text-fg-muted">
                              <StatusDotIndicator dot={summary.dot} />
                              <span className="line-clamp-2">{t(summary.headlineKey)}</span>
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </ScrollArea>
              </div>

              <div data-provider-detail className="ai-providers-detail min-w-0">
                {selectedProvider && selectedDriver && selectedSummary ? (
                  <ScrollArea className="ai-providers-detail-scroll">
                    <div className="flex flex-col gap-5 p-4 sm:p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <DriverIcon icon={selectedDriver.icon} className="size-5 shrink-0 text-fg-muted" />
                          <div className="min-w-0">
                            <h3 className="truncate text-base font-medium text-fg">
                              {selectedProvider.label}
                            </h3>
                            <p className="text-xs text-fg-subtle">{selectedDriver.label}</p>
                          </div>
                        </div>
                        {selectedVersion && (
                          <code className="shrink-0 text-xs text-fg-subtle">{selectedVersion}</code>
                        )}
                      </div>

                      <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-label-value sm:gap-x-6 sm:gap-y-3">
                        <dt className="text-xs font-medium text-fg-subtle">
                          {t('ai.providers.statusLabel')}
                        </dt>
                        <dd className="flex flex-col gap-1">
                          <span className="flex items-center gap-2 font-medium text-fg">
                            <StatusDotIndicator dot={selectedSummary.dot} />
                            <span>{t(selectedSummary.headlineKey)}</span>
                          </span>
                          {(selectedSummary.detailText || selectedSummary.detailKey) && (
                            <span className="text-xs text-fg-muted">
                              {selectedSummary.detailText ?? t(selectedSummary.detailKey!)}
                            </span>
                          )}
                        </dd>

                        {selectedMachineName && (
                          <>
                            <dt className="text-xs font-medium text-fg-subtle">
                              {t('ai.providers.runsOn')}
                            </dt>
                            <dd className="text-sm text-fg" data-provider-machine>
                              {selectedMachineName}
                            </dd>
                          </>
                        )}

                        <dt className="text-xs font-medium text-fg-subtle">
                          {t('ai.providers.address')}
                        </dt>
                        <dd className="min-w-0">
                          <code className="break-all text-xs text-fg" data-provider-address>
                            {selectedProvider.baseUrl}
                          </code>
                        </dd>
                      </dl>

                      <div className="flex flex-col gap-2 border-t border-border pt-4">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-medium text-fg-subtle">
                            {t('ai.providers.models')}
                          </h4>
                          {selectedStatus && selectedStatus.models.length > 0 && (
                            <span className="text-xs tabular-nums text-fg-subtle">
                              {selectedStatus.models.length}
                            </span>
                          )}
                        </div>
                        {!selectedStatus || selectedStatus.models.length === 0 ? (
                          <p className="text-xs text-fg-subtle">{t('ai.providers.noModels')}</p>
                        ) : (
                          <ul className="divide-y divide-border rounded-md bg-field" data-provider-models>
                            {selectedStatus.models.map((m) => (
                              <li
                                key={m.id}
                                className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                              >
                                <span className="min-w-0 truncate font-mono text-fg">{m.id}</span>
                                <Badge variant="outline" className="shrink-0">
                                  {modelKindBadgeText(m, t)}
                                </Badge>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </ScrollArea>
                ) : (
                  <div className="p-6 text-sm text-fg-muted">{t('ai.providers.empty')}</div>
                )}
              </div>
            </div>
          </div>
        </section>
      </Column>
    </SurfaceLayout>
  );
}
