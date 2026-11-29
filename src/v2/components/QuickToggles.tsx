import { Cpu, Globe } from 'lucide-react';
import { cn } from '../lib/utils';
import { usePref } from '../lib/persist';
import { useShell } from '../shell/shell-context';
import { go } from '../shell/routes';
import { useEngineStats } from '../data/engine-status';
import { useShowUnfinished } from '../lib/unfinished';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

/**
 * Top-right quick toggles (Gemini home, 2026-11-28): two compact pills that read as floating
 * (raised shadow, full radius) without leaving the topbar's flex row, so there is no overlay or
 * stacking value. Phase 1 only remembers the state per device; Phase 2 wires them to the engine
 * and the remote-browser session.
 */
function TogglePill({ label, hint, icon: Icon, on, onChange, compact, plain }: {
  label: string; hint: string; icon: typeof Cpu; on: boolean; onChange: (v: boolean) => void; compact: boolean;
  /** A notice button, not a switch: no pressed state, the label stands alone. */
  plain?: boolean;
}) {
  const pill = (
    <button
      type="button"
      aria-pressed={plain ? undefined : on}
      aria-label={plain ? label : `${label} ${on ? 'on' : 'off'}`}
      onClick={() => onChange(!on)}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-2.5 text-xs text-fg-muted shadow-raised transition-colors duration-instant hover:text-fg',
        on && 'text-fg',
        compact && 'px-2',
      )}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
      {!compact && <span>{label}</span>}
      <span aria-hidden className={cn('size-1.5 rounded-full', plain ? 'bg-danger' : on ? 'bg-success' : 'border border-fg-subtle')} />
    </button>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>{pill}</TooltipTrigger>
      <TooltipContent side="bottom">{hint}</TooltipContent>
    </Tooltip>
  );
}

export function QuickToggles() {
  const { isMobile } = useShell();
  const stats = useEngineStats();
  const unfinished = useShowUnfinished();
  const [browser, setBrowser] = usePref('quickRemoteBrowser', false);
  // Normal view: no pills. The Remote Browser has no backend (it only remembered a choice), and the Engine page
  // has its own rail entry, so the only thing worth the top bar is a notice when the model is really down.
  if (!unfinished) {
    if (!stats || stats.up) return null;
    return (
      <div role="group" aria-label="Model status" className="flex items-center gap-1.5">
        <TogglePill label="Model offline" hint="The local model is down. Open the Engine page" icon={Cpu} on={false} onChange={() => go('engine')} compact={isMobile} plain />
      </div>
    );
  }
  return (
    <div role="group" aria-label="Quick toggles" className="flex items-center gap-1.5">
      {/* The engine pill shows the server's real state and opens the Engine page; it cannot start or stop the engine from here. */}
      <TogglePill label="Engine" hint={stats ? (stats.up ? 'Local engine is up. Open the Engine page' : 'Local engine is down. Open the Engine page') : 'Open the Engine page'} icon={Cpu} on={!!stats?.up} onChange={() => go('engine')} compact={isMobile} />
      <TogglePill label="Remote Browser" hint="Preview: remembered on this device only; agents do not use it yet" icon={Globe} on={browser} onChange={setBrowser} compact={isMobile} />
    </div>
  );
}
