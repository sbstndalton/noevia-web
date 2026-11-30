import { Cpu, Globe } from 'lucide-react';
import { cn } from '../lib/utils';
import { usePref } from '../lib/persist';
import { useShell } from '../shell/shell-context';
import { go } from '../shell/routes';
import { useEngineStats } from '../data/engine-status';
import { useT } from '../../i18n';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

/**
 * Top-right quick toggles (Gemini home, 2026-11-28): two compact pills that read as floating
 * (raised shadow, full radius) without leaving the topbar's flex row, so there is no overlay or
 * stacking value. Phase 1 only remembers the state per device; Phase 2 wires them to the engine
 * and the remote-browser session.
 */
function TogglePill({ label, hint, icon: Icon, on, onChange, compact }: {
  label: string; hint: string; icon: typeof Cpu; on: boolean; onChange: (v: boolean) => void; compact: boolean;
}) {
  const t = useT();
  const pill = (
    <button
      type="button"
      aria-pressed={on}
      aria-label={t(on ? 'quickToggles.stateOn' : 'quickToggles.stateOff', { label })}
      onClick={() => onChange(!on)}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-2.5 text-xs text-fg-muted shadow-raised transition-colors duration-instant hover:text-fg',
        on && 'text-fg',
        compact && 'px-2',
      )}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
      {!compact && <span>{label}</span>}
      <span aria-hidden className={cn('size-1.5 rounded-full', on ? 'bg-success' : 'border border-fg-subtle')} />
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
  const t = useT();
  const { isMobile } = useShell();
  const stats = useEngineStats();
  const [browser, setBrowser] = usePref('quickRemoteBrowser', false);
  return (
    <div role="group" aria-label={t('quickToggles.group')} className="flex items-center gap-1.5">
      {/* The engine pill shows the server's real state and opens the Engine page; it cannot start or stop the engine from here. */}
      <TogglePill label={t('quickToggles.engine')} hint={stats ? (stats.up ? t('quickToggles.engineUp') : t('quickToggles.engineDown')) : t('quickToggles.openEngine')} icon={Cpu} on={!!stats?.up} onChange={() => go('engine')} compact={isMobile} />
      <TogglePill label={t('quickToggles.remoteBrowser')} hint={t('quickToggles.remoteBrowserHint')} icon={Globe} on={browser} onChange={setBrowser} compact={isMobile} />
    </div>
  );
}
