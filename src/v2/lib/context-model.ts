import { latestMeasurement, newerMeter, unmeasuredTokens } from '../../shared/context-meter';
import type { ContextMeter, Message } from '../../shared/types';

// C15: how full the model's memory for one chat is. The arithmetic is classic's (ChatContext.tsx): the server's measurement,
// plus what has been written since it measured, against the limit. Pure so the thresholds are tested without a page.

/** Below WARN the chat has plenty of room; from WARN it is getting full; from FULL the next message may start summarising. */
export const WARN_AT = 80;
export const FULL_AT = 95;
/** Classic offers Compact once a chat is long enough that summarising is a real option, even with no measurement yet. */
export const COMPACTABLE_MESSAGES = 6;

export type MeterLevel = 'ok' | 'warn' | 'full';
export const levelFor = (percent: number): MeterLevel => (percent >= FULL_AT ? 'full' : percent >= WARN_AT ? 'warn' : 'ok');

export interface MeterView { meter: ContextMeter; used: number; percent: number; level: MeterLevel; live: boolean }

/** What to show, or null when there is no measurement. `fetched` is the server's latest snapshot. */
export function meterView(messages: readonly Message[], fetched: ContextMeter | null, streaming: boolean): MeterView | null {
  const meter = newerMeter(latestMeasurement(messages)?.meter ?? null, fetched, streaming);
  if (!meter) return null;
  const last = messages.at(-1);
  const live = streaming && last?.role === 'assistant' ? Math.ceil((last.reasoning?.length || 0) / 3) : 0;
  const used = (meter.used || 0) + live + unmeasuredTokens(messages, meter.historyCount);
  const percent = Math.max(0, Math.min(100, Math.round((100 * used) / meter.limit)));
  return { meter, used, percent, level: levelFor(percent), live: live > 0 };
}

/** Plain names for the parts the server lists in English (it also sends where the limit came from). */
const PART_WORDS: Record<string, string> = {
  'Messages & summary': 'Your messages and any summary',
  'Instructions, memory & sources': 'Instructions, memory and sources',
  Tools: 'Tools',
  'Thinking & answer reserve': 'Room kept for thinking and the answer',
  'Estimation safety buffer': 'Safety margin',
  'Free space': 'Free room',
};
export const partWord = (name: string): string => PART_WORDS[name] ?? name;

/** The one-line state, in words a person would use. A chat with too little in it has nothing to summarise, so it is not told to compact. */
export function meterSentence(level: MeterLevel, compactable = true): string {
  if (level === 'full') return compactable ? 'The chat memory is almost full. Compact it to keep going.' : 'The chat memory is almost full. Start a new chat to keep going.';
  if (level === 'warn') return compactable ? 'The chat memory is getting full. Older messages will be summarised soon; you can compact now.' : 'The chat memory is getting full.';
  return '';
}

export const COMPACT_CONFIRM = {
  title: 'Compact this chat?',
  body: 'Noevia replaces the older messages in its memory with a short summary, so the chat has room to keep going. Your full chat stays here and nothing is deleted. A summary can leave out small details.',
};
