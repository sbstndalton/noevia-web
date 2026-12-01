import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import { Badge } from '../components/ui/badge';
import { Card, CardHeader, CardTitle } from '../components/ui/card';
import { StatusDot, type DotState } from '../components/StatusDot';
import { Sparkline } from '../components/Sparkline';
import { fetchAutoRoles, fetchStats } from '../../shared/api';
import { fetchMachines } from '../../shared/machines-api';
import { fetchAssignments } from '../../shared/models/assignments';
import { formatBinaryUnit } from '../../shared/number-format';
import { isResident } from '../../shared/model-residency';
import type { InstalledModel } from '../../shared/types';
import { fetchBudget } from '../data/engine-admin';
import { usePolled } from '../data/poll';
import { fetchDevices } from '../data/engine-devices';
import { machinesById, serverMachine, type DeviceMachine } from '../data/engine-devices-parse';
import { DeviceSection, ServerCard } from './EngineDevices';
import {
  buildCards, memoryBar, parseStats, pushReading, segmentWidths, summariseReadings,
  type ChipId, type LiveAssigned, type LiveCard, type LiveHealth, type LiveModel, type LiveRoles, type MemoryBar, type StatsReading,
} from '../data/engine-live-parse';
import { activeLocale, useT } from '../i18n';
import { formatFixed, formatSizeGB } from '../i18n/format';
import '../i18n/engine';
import '../i18n/common';

/** GiB with one decimal only when there is one ("24 GiB", "19.7 GiB"). */
const gib = (n: number) => formatBinaryUnit(n, 'GiB', activeLocale(), { max: 1 });

/** How often each reading is asked for while the section is open and the tab is visible (a hidden tab asks nothing). */
export interface LiveIntervals { stats: number; machines: number; slow: number; /** The device readings (10 s unless a test says otherwise). */ devices?: number }
export const LIVE_INTERVALS: LiveIntervals = { stats: 2000, machines: 15_000, slow: 60_000, devices: 10_000 };
/** The speed line keeps the last five minutes of readings. */
const SPARK_MINUTES = 5;
/** What a screen reader hears of the live numbers changes at most this often. */
const ANNOUNCE_MS = 10_000;

const CHIP_KEY = {
  fast: 'engine.role.fast', smart: 'engine.role.smart', code: 'engine.role.code', creative: 'engine.role.creative', vision: 'engine.role.vision',
  embedding: 'engine.live.chip.embedding', reranker: 'engine.live.chip.reranker', decision: 'engine.live.chip.decision', system: 'engine.live.chip.system',
} as const satisfies Record<ChipId, string>;
const HEALTH_KEY = { up: 'engine.live.mach.up', down: 'engine.live.mach.down', unreachable: 'engine.live.mach.unreachable', idle: 'engine.live.mach.idle' } as const;
const HEALTH_DOT: Record<LiveHealth, DotState> = { up: 'running', idle: 'idle', down: 'disconnected', unreachable: 'busy', unknown: 'idle' };

/** A status the server did not give is "not measured", said in words (the tooltip says why) and never a zero. */
function NotMeasured() {
  const t = useT();
  return <span title={t('engine.live.notMeasuredTip')} className="text-fg-muted">{t('engine.live.notMeasured')}</span>;
}

/** The most recent `value`, changing at most every `ms` (a live region that spoke on every poll would never stop). The caller throttles what the
 *  announcement says (a small key) and words it at render time, so a language arriving late still reads right. */
function useThrottled(value: string, ms: number): string {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (!value) return undefined; // nothing to say yet must not use up the first announcement's turn
    const wait = last.current + ms - Date.now();
    if (wait <= 0) { last.current = Date.now(); setShown(value); return undefined; }
    const timer = window.setTimeout(() => { last.current = Date.now(); setShown(latest.current); }, wait);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return shown;
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-surface p-3">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="flex min-w-0 flex-col gap-1 text-lg font-heading tabular-nums">{children}</dd>
    </div>
  );
}

function Summary({ stats, failed, series, budgetGib, intervals }: { stats: StatsReading | null; failed: boolean; series: (number | null)[]; budgetGib: number | null; intervals: LiveIntervals }) {
  const t = useT();
  const spark = summariseReadings(series);
  const tok = (n: number) => t('engine.tune.tokS', { n: formatFixed(n, 1) });
  const minutes = String(SPARK_MINUTES);
  const sparkLabel = spark && spark.latest != null
    ? t('engine.live.spark', { minutes, now: tok(spark.latest), min: tok(spark.min), max: tok(spark.max) })
    : t('engine.live.sparkNone');
  // Until the first answer a tile says it is reading; after a failed first answer it says "not measured". A field the server left empty is "not measured" too.
  const missing = failed ? <span className="text-base font-medium"><NotMeasured /></span> : <span className="text-sm font-normal text-fg-muted">{t('engine.tel.reading')}</span>;
  const empty = <span className="text-base font-medium"><NotMeasured /></span>;
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label={t('engine.live.health')}>
        {stats ? <span className="flex items-center gap-2 text-base font-medium"><span aria-hidden className="flex"><StatusDot state={stats.up ? 'running' : 'disconnected'} /></span>{stats.up ? t('engine.live.up') : t('engine.live.down')}</span> : missing}
      </Tile>
      <Tile label={t('engine.live.speed')}>
        <span className="text-xl">{!stats ? missing : stats.tokPerSec != null ? tok(stats.tokPerSec) : stats.up ? <span className="text-base font-medium text-fg-muted">{t('engine.tel.idle')}</span> : empty}</span>
        <Sparkline values={series} capacity={Math.round((SPARK_MINUTES * 60_000) / intervals.stats)} label={sparkLabel} />
        {spark && <span className="text-xs font-normal text-fg-muted">{t('engine.live.sparkRange', { min: tok(spark.min), max: tok(spark.max) })}</span>}
      </Tile>
      <Tile label={t('engine.live.requests')}>
        <span className="text-xl">{!stats ? missing : stats.requests != null ? t.plural('engine.tel.requests', stats.requests) : empty}</span>
        <span className="flex flex-wrap gap-x-1 text-xs font-normal text-fg-muted"><span>{t('engine.live.waiting')}:</span><NotMeasured /></span>
      </Tile>
      <Tile label={t('engine.live.memory')}>
        <span className="text-xl">{!stats ? missing : stats.vramGib != null ? (budgetGib != null ? t('engine.live.of', { used: gib(stats.vramGib), budget: gib(budgetGib) }) : gib(stats.vramGib)) : empty}</span>
      </Tile>
    </dl>
  );
}

/** One stacked bar for the memory of the machine this server runs on: model files (an estimate from their size), the engine's other use (measured use minus
 *  those files, so also an estimate), the rest of the budget free. The words under it carry every number; the drawing is never the only key. */
function MemoryBarView({ bar, machine }: { bar: MemoryBar; machine: string }) {
  const t = useT();
  const widths = segmentWidths(bar);
  const estimate = t('engine.live.estimate');
  const items: { id: string; label: string; value: string; kind?: string; swatch?: string }[] = [
    { id: 'files', label: t('engine.live.mem.files'), value: gib(bar.filesGib), kind: estimate, swatch: 'bg-seg-model' },
    { id: 'other', label: t('engine.live.mem.rest'), value: bar.otherGib != null ? gib(bar.otherGib) : t('engine.live.notMeasured'), kind: bar.otherGib != null ? estimate : undefined, swatch: 'bg-seg-kv' },
    ...(bar.budgetGib != null ? [
      { id: 'free', label: t('engine.live.mem.free'), value: gib(Math.max(0, bar.totalGib - bar.filesGib - (bar.otherGib ?? 0))), kind: estimate },
      { id: 'budget', label: t('engine.live.mem.budget'), value: gib(bar.budgetGib) },
    ] : []),
  ];
  const say = (i: (typeof items)[number]) => (i.kind ? t('engine.live.mem.itemKind', { label: i.label, value: i.value, kind: i.kind }) : t('engine.live.mem.item', { label: i.label, value: i.value }));
  return (
    <div className="flex flex-col gap-2">
      <div role="img" aria-label={t('engine.live.mem.aria', { machine, items: items.map(say).join('; ') })} className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-field">
        {widths.files > 0 && <span data-seg="files" className="h-full bg-seg-model" style={{ width: `${widths.files}%` }} />}
        {widths.other > 0 && <span data-seg="other" className="h-full bg-seg-kv" style={{ width: `${widths.other}%` }} />}
      </div>
      <ul className="flex flex-col gap-1 text-xs text-fg-muted sm:flex-row sm:flex-wrap sm:gap-x-4">
        {items.map((i) => (
          <li key={i.id} data-legend={i.id} className="flex items-center gap-1.5">
            {i.swatch && <span aria-hidden className={cn('size-2.5 shrink-0 rounded-sm', i.swatch)} />}
            <span>{say(i)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MachineCard({ card, bar, devices }: { card: LiveCard; bar: MemoryBar | null; devices: DeviceMachine | null }) {
  const t = useT();
  const name = card.name ?? t('engine.mach.thisMachine');
  return (
    <Card data-machine={card.id}>
      <CardHeader>
        <CardTitle>{name}</CardTitle>
        <span className="flex items-center gap-1.5 text-xs text-fg-muted">
          <span aria-hidden className="flex"><StatusDot state={HEALTH_DOT[card.health]} /></span>
          {card.health === 'unknown' ? <NotMeasured /> : t(HEALTH_KEY[card.health])}
        </span>
      </CardHeader>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-fg-muted">{t('engine.live.mem.title')}</h3>
        {card.builtIn
          ? (bar ? <MemoryBarView bar={bar} machine={name} /> : <p className="text-xs text-fg-muted"><NotMeasured /></p>)
          : <p className="text-xs text-fg-muted">{t('engine.live.mem.none')}</p>}
      </section>
      {devices && <DeviceSection machine={devices} name={name} />}
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-fg-muted">{t('engine.models')}</h3>
        {card.entries.length === 0 ? <p className="text-xs text-fg-muted">{t('engine.live.noModels')}</p> : (
          <ul className="flex flex-col gap-1.5">
            {card.entries.map((e) => (
              <li key={e.name} data-model={e.name} className="flex min-w-0 flex-col gap-1 rounded-lg bg-field px-3 py-2">
                <span className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium text-fg" title={e.name}>{e.name}</span>
                  {e.resident === false && <span className="shrink-0 text-xs text-fg-muted">{t('engine.live.notLoaded')}</span>}
                  {e.sizeGB != null && e.resident !== false && <span className="shrink-0 text-xs tabular-nums text-fg-muted">{formatSizeGB(e.sizeGB)}</span>}
                </span>
                {e.chips.length > 0 && (
                  <ul aria-label={t('engine.col.roles')} className="flex flex-wrap gap-1">
                    {e.chips.map((c) => <li key={c}><Badge data-chip={c} variant="default">{t(CHIP_KEY[c])}</Badge></li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}

/** A machine card shows the devices the server listed under that machine's id. The computer this app runs on has its own card, so it is never repeated on another. */
const deviceFor = (m: DeviceMachine | undefined): DeviceMachine | null => (m && m.kind !== 'server' ? m : null);
const asLiveModels = (models: readonly InstalledModel[] | null): LiveModel[] => (models ?? []).filter((m) => !m.missingFile).map((m) => ({ name: m.name, sizeGB: m.sizeGB, resident: isResident(m), system: m.system === true }));
/** The Live section of the Engine page (behind the `engineView` switch): how the engine and each machine are doing right now, from routes the
 *  server already has. It only reads. Each card has its own reading, so one route failing leaves the others as they are. */
export function EngineLive({ isAdmin, models, intervals = LIVE_INTERVALS }: { isAdmin: boolean; models: InstalledModel[] | null; intervals?: LiveIntervals }) {
  const t = useT();
  const keep = { keepRetrying: true };
  const stats = usePolled(fetchStats, intervals.stats, () => true, keep);
  // Only an administrator reads the machines (the server refuses anyone else); a member's page asks nothing here and shows this server's own card.
  const machines = usePolled(isAdmin ? () => fetchMachines({ health: true }) : () => Promise.resolve(null), intervals.machines, () => isAdmin, keep);
  const budget = usePolled(fetchBudget, intervals.slow, () => false);
  const roles = usePolled(() => fetchAutoRoles().then((r) => r.roles), intervals.slow, () => true, keep);
  const assignments = usePolled(fetchAssignments, intervals.slow, () => true, keep);
  // Device readings: a 404 (the server's switch is off, or the route is not there yet) is "not available": one request, nothing new on screen, no error and no retry.
  const devices = usePolled(fetchDevices, intervals.devices ?? LIVE_INTERVALS.devices ?? 10_000, (a) => a.available, keep);

  const reading = useMemo(() => parseStats(stats.data), [stats.data]);
  const [series, setSeries] = useState<(number | null)[]>([]);
  const points = Math.round((SPARK_MINUTES * 60_000) / intervals.stats);
  useEffect(() => { if (reading) setSeries((s) => pushReading(s, reading.tokPerSec, points)); }, [reading, points]);

  const installed = useMemo(() => asLiveModels(models), [models]);
  const assigned = useMemo<LiveAssigned>(() => {
    const out: LiveAssigned = {};
    for (const s of assignments.data?.services ?? []) {
      if ((s.id === 'embedding' || s.id === 'reranker' || s.id === 'decision' || s.id === 'sensitivity') && typeof s.model === 'string' && s.model && s.state !== 'off' && s.state !== 'missing') out[s.id] = s.model;
    }
    return out;
  }, [assignments.data]);
  const liveRoles: LiveRoles | null = roles.data ?? null;

  const view = machines.data;
  const cards = useMemo(() => buildCards({
    machines: view ? view.machines.map((m) => ({ id: m.id, builtIn: m.builtIn, name: m.name })) : [{ id: 'local', builtIn: true, name: null }],
    services: view ? view.services.map((s) => ({ id: s.id, machine: s.machine, model: s.model })) : [],
    health: view?.health?.machines ?? null, roles: liveRoles, assigned, installed,
  }), [view, liveRoles, assigned, installed]);
  const bar = useMemo(() => memoryBar({ resident: installed.filter((m) => m.resident), vramGib: reading?.vramGib ?? null, budgetGib: budget.data?.budgetGib ?? null }), [installed, reading, budget.data]);

  const deviceReading = devices.data?.available ? devices.data.reading : null;
  const byMachine = useMemo(() => machinesById(deviceReading), [deviceReading]);
  const server = useMemo(() => serverMachine(deviceReading), [deviceReading]);
  const deviceNote = devices.error !== '' && devices.data?.available !== false ? (deviceReading ? t('engine.dev.stale') : t('engine.dev.failed')) : '';
  const failedStats = stats.error !== '' && !reading;
  const machinesFailed = isAdmin && machines.error !== '' && !view;
  // What a screen reader hears: the state and the speed rounded to a whole number, changing at most every ANNOUNCE_MS. Worded here, after the throttle.
  const stateKey = useThrottled(reading ? `${reading.up ? 'up' : 'down'}|${reading.tokPerSec != null ? Math.round(reading.tokPerSec) : ''}` : '', ANNOUNCE_MS);
  const [stateUp, stateTok] = stateKey.split('|');
  const announced = !stateKey ? '' : stateUp === 'up' ? t('engine.live.srUp', { speed: stateTok ? t('engine.tune.tokS', { n: formatFixed(Number(stateTok), 0) }) : t('engine.tel.idle') }) : t('engine.live.srDown');

  return (
    <div role="region" aria-label={t('engine.live.regionAria')} data-engine-live className="flex flex-col gap-4">
      <p className="max-w-prose text-sm text-fg-muted">{isAdmin ? t('engine.live.lede') : t('engine.live.memberNote')}</p>
      <p role="status" aria-live="polite" className="sr-only">{announced}</p>
      <Summary stats={reading} failed={failedStats} series={series} budgetGib={budget.data?.budgetGib ?? null} intervals={intervals} />
      {failedStats && <p role="alert" className="rounded-lg bg-danger/10 p-3 text-sm text-danger">{stats.error}</p>}
      {stats.error !== '' && reading && <p className="text-xs text-fg-muted">{t('engine.live.stale')}</p>}
      <section aria-labelledby="v2-live-machines" className="flex flex-col gap-3">
        <h2 id="v2-live-machines" className="text-sm font-medium text-fg">{t('engine.live.machines')}</h2>
        {deviceNote && <p data-devices-note className="text-xs text-fg-muted">{deviceNote}</p>}
        {machinesFailed
          ? <p role="alert" className="rounded-lg bg-surface p-3 text-sm text-fg-muted">{t('engine.live.machinesFailed')}</p>
          : view && view.machines.length === 0 ? <p className="text-sm text-fg-muted">{t('engine.live.machinesNone')}</p>
          : (isAdmin && !view) ? <p className="px-1 py-2 text-sm text-fg-muted">{t('engine.mach.reading')}</p>
          : (
            <div className="grid gap-3 md:grid-cols-2">
              {server && <ServerCard machine={server} />}
              {cards.map((c) => <MachineCard key={c.id} card={c} bar={c.builtIn ? bar : null} devices={deviceFor(byMachine.get(c.id))} />)}
            </div>
          )}
      </section>
    </div>
  );
}
