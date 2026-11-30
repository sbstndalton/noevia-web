import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchContextWindow, streamChat } from '../../shared/api';
import type { ContextMeter, Message } from '../../shared/types';
import { meterView, COMPACTABLE_MESSAGES, type MeterView } from '../lib/context-model';

export interface ContextState {
  view: MeterView | null;
  /** Classic's rule: shown with a measurement, or when the chat is long enough that compacting is a real option. */
  show: boolean;
  compactable: boolean;
  busy: boolean;
  status: string;
  failed: boolean;
  compact: () => Promise<void>;
}

/** C15: the server's reading of how full this chat's memory is (read when the chat opens and when a reply finishes, never on a timer),
 *  and Compact (the same `compactOnly` request classic sends). A failed read keeps the last figure and says nothing; a failed Compact
 *  says so in a fixed sentence and leaves the chat as it was. Server wording is never shown. */
export function useContextMeter(chatId: string, projectId: string | null, messages: Message[], streaming: boolean): ContextState {
  const [fetched, setFetched] = useState<ContextMeter | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const started = messages.length > 0;
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { setFetched(null); setStatus(''); setFailed(false); }, [chatId]);
  useEffect(() => {
    // A chat with no message yet has nothing the server could have measured.
    if (streaming || !started) return;
    let live = true;
    fetchContextWindow(chatId).then((m) => { if (live) setFetched(m); }).catch(() => { /* keep the last figure */ });
    return () => { live = false; };
  }, [chatId, streaming, started]);

  const history = messages;
  const compact = useCallback(async () => {
    if (busy || streaming) return;
    controller.current = new AbortController();
    setBusy(true); setFailed(false); setStatus('Compacting older messages…');
    try {
      for await (const ev of streamChat({ spaceId: projectId ? 'project' : 'free', chatId, projectId, message: '', compactOnly: true,
        history: history.filter((m) => !m.error && m.content).map((m) => ({ role: m.role, content: m.content })) }, controller.current.signal)) {
        if (ev.type === 'error') throw new Error('compact failed');
        if (ev.type === 'status' && ev.text) setStatus('Compacting older messages…');
      }
      const next = await fetchContextWindow(chatId).catch(() => null);
      if (next) setFetched(next);
      setStatus('Done. Older messages are summarised in the chat’s memory. Your full chat is kept.');
    } catch {
      if (controller.current?.signal.aborted) { setStatus(''); }
      else { setFailed(true); setStatus('Compacting did not work. Your chat is unchanged. Try again in a moment.'); }
    } finally { setBusy(false); }
  }, [busy, streaming, projectId, chatId, history]);

  const view = meterView(messages, fetched, streaming);
  const compactable = messages.length >= COMPACTABLE_MESSAGES;
  return { view, show: !!view || compactable, compactable, busy, status, failed, compact };
}
