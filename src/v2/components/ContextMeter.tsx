import { useState } from 'react';
import { Minimize2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from './ui/alert-dialog';
import { formatCompact, formatPercent } from '../../number-format';
import { appLocale } from '../../user-preferences';
import type { ContextState } from '../data/context-meter';
import { COMPACT_CONFIRM, meterSentence, partWord } from '../lib/context-model';

const fmt = (n: number) => formatCompact(Math.round(n), appLocale());

/** C15: a thin gauge of how full the chat's memory is, the warning when it nears full, and Compact (asks first). */
export function ContextMeter({ state, disabled }: { state: ContextState; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  const { view, show, compactable, busy, status, failed } = state;
  if (!show) return null;
  const warn = view ? meterSentence(view.level) : '';
  const tone = view?.level === 'full' ? 'bg-danger' : view?.level === 'warn' ? 'bg-warning' : 'bg-brand';
  const canCompact = compactable && !busy && !disabled;
  return (
    <section aria-label="Chat memory" className="mb-2 flex flex-col gap-1.5 px-1 text-xs text-fg-muted">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="inline-flex min-h-8 min-w-0 items-center gap-2 rounded-md px-1.5 text-left hover:bg-hover hover:text-fg" aria-label={view ? `Chat memory ${view.percent} percent full. Show details` : 'Chat memory. Show details'}>
              <span>Chat memory</span>
              {view && (
                <>
                  <span role="meter" aria-label="Chat memory used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={view.percent} className="relative h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-selected">
                    <span className={cn('absolute inset-y-0 left-0 rounded-full transition-width duration-base', tone)} style={{ width: `${view.percent}%` }} />
                  </span>
                  <span className="tabular-nums">{formatPercent(view.percent, appLocale(), 0)} full</span>
                </>
              )}
              {!view && <span>not measured yet</span>}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 max-w-(--radix-popover-content-available-width) text-sm">
            {view ? (
              <div className="flex flex-col gap-2">
                <p className="text-fg">About {fmt(view.used)} of {fmt(view.meter.limit)} tokens used ({formatPercent(view.percent, appLocale(), 0)}).</p>
                <dl className="flex flex-col gap-1 text-xs">
                  {[...view.meter.parts, { name: 'Thinking & answer reserve', tokens: view.meter.reserve }, { name: 'Estimation safety buffer', tokens: view.meter.safety },
                    { name: 'Free space', tokens: Math.max(0, view.meter.limit - view.used - view.meter.reserve - view.meter.safety) }].map((p) => (
                    <div key={p.name} className="flex items-baseline justify-between gap-3"><dt className="min-w-0">{partWord(p.name)}</dt><dd className="shrink-0 tabular-nums">~{fmt(p.tokens)}</dd></div>
                  ))}
                </dl>
                <p className="text-xs text-fg-subtle">These are estimates for the next message. When memory passes about {formatPercent(Math.round((view.meter.threshold / view.meter.limit) * 100), appLocale(), 0)}, Noevia summarises older messages by itself.</p>
                {view.meter.compactedAt && view.meter.covered > 0 && <p className="text-xs text-fg-subtle">{view.meter.covered} older {view.meter.covered === 1 ? 'message is' : 'messages are'} summarised. Your full chat is kept.</p>}
              </div>
            ) : <p>Noevia measures how full the memory is the next time you send a message. You can compact a long chat now.</p>}
          </PopoverContent>
        </Popover>
        {(view?.level === 'warn' || view?.level === 'full' || compactable) && (
          <Button type="button" size="sm" variant={view && view.level !== 'ok' ? 'secondary' : 'ghost'} disabled={!canCompact} onClick={() => setAsking(true)}>
            <Minimize2 /> {busy ? 'Compacting…' : 'Compact'}
          </Button>
        )}
      </div>
      {warn && <p role="status" className={cn(view?.level === 'full' ? 'text-danger' : 'text-warning')}>{warn}</p>}
      {status && <p role="status" className={cn(failed && 'text-danger')}>{status}</p>}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{COMPACT_CONFIRM.title}</AlertDialogTitle>
            <AlertDialogDescription>{COMPACT_CONFIRM.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={() => void state.compact()}>Compact</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
