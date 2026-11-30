import type { Message } from '../../shared/types';

// C16 The speed line under a reply. Classic's live stats bar (StatsBar.tsx) shows tokens per second, time to the first word, the GPU and the speed-up
// ("MTP") acceptance. v2 shows the reply's own figures in one quiet line, in plain words; the engine and GPU figures stay in the Engine page's strip. A figure
// the stream did not report is left out, never shown as zero. Pure, no React.

type Usage = { timeToFirstToken?: unknown; drafted?: unknown; accepted?: unknown };
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 0;

/** What the stream's usage event adds to a reply: seconds to the first word, and the share of speed-up guesses that were right (only when some were made). */
export function replyExtrasFromUsage(ev: Usage): Message['replyExtras'] | null {
  const first = finite(ev.timeToFirstToken) && ev.timeToFirstToken >= 0 ? ev.timeToFirstToken : null;
  const rate = count(ev.drafted) && ev.drafted > 0 && count(ev.accepted) && ev.accepted <= ev.drafted ? ev.accepted / ev.drafted : null;
  return first === null && rate === null ? null : { firstTokenSeconds: first, mtpRate: rate };
}

/** The line: speed, size, total time, then the extras. */
export function statsLine(m: Pick<Message, 'stats' | 'replyExtras'>): string {
  const s = m.stats;
  const x = m.replyExtras;
  return [
    s?.tokensPerSecond ? `${s.tokensPerSecond.toFixed(1)} tok/s` : null,
    s?.completionTokens ? `${s.completionTokens} tokens` : null,
    s?.elapsedMs ? `${(s.elapsedMs / 1000).toFixed(1)} s` : null,
    x?.firstTokenSeconds != null ? `first word in ${x.firstTokenSeconds < 10 ? x.firstTokenSeconds.toFixed(2) : x.firstTokenSeconds.toFixed(1)} s` : null,
    x?.mtpRate != null ? `speed-up guesses ${Math.round(x.mtpRate * 100)}% right` : null,
  ].filter(Boolean).join(' · ');
}
