import { sparkRuns } from '../data/engine-live-parse';
import { cn } from '../lib/utils';

/** A small hand-drawn line chart (no chart library): an svg polyline per unbroken run of readings, so a missing reading leaves a gap instead of a
 *  made-up point. `values` is the newest-last list; `capacity` is how many points a full buffer holds (a young buffer grows in from the right).
 *  The caller words `label` (latest, lowest and highest as text); the drawing carries no meaning of its own beyond it. */
export function Sparkline({ values, capacity, label, className, width = 120, height = 32 }: { values: readonly (number | null)[]; capacity: number; label: string; className?: string; width?: number; height?: number }) {
  const runs = sparkRuns(values, capacity, width, height);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className={cn('h-8 w-full text-brand', className)}>
      {runs.map((points, i) => (
        points.includes(' ')
          ? <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          : <circle key={i} cx={points.split(',')[0]} cy={points.split(',')[1]} r={1.5} fill="currentColor" />
      ))}
    </svg>
  );
}
