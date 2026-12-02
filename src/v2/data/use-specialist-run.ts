import { useCallback, useEffect, useReducer, useRef } from 'react';
import {
  parseAguiEvent,
  streamSseFrames,
  type AguiCustom,
  type AguiEvent,
  type AguiInterrupt,
  type AguiRunError,
  type AguiRunFinished,
  type AguiRunStarted,
  type AguiSpacePageSavedValue,
  type AguiTextMessageContent,
  type AguiThinkingTextMessageContent,
  type AguiToolCallArgs,
  type AguiToolCallResult,
  type AguiToolCallStart,
} from '../../shared/agui-sse';
import {
  cancelSpecialistRun,
  openSpecialistRunEvents,
  SpecialistRunHttpError,
  startSpecialistRun,
} from '../../shared/specialist-runs-api';
import type { ToolCallView } from '../../shared/types';

export type SpecialistRunStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'finished'
  | 'stopped'
  | 'error';

export interface SpecialistToolCall extends ToolCallView {
  toolCallId: string;
}

export interface SpecialistInterrupt {
  interruptId: string;
  toolCallId: string;
  toolCallName: string;
  reason: string;
  message?: string;
}

export interface SpecialistRunState {
  status: SpecialistRunStatus;
  runId: string | null;
  userMessage: string | null;
  text: string;
  thinking: string;
  thinkingActive: boolean;
  thinkingStartedAt: number | null;
  thinkingMs: number | undefined;
  toolCalls: SpecialistToolCall[];
  savedPages: AguiSpacePageSavedValue[];
  pendingInterrupts: SpecialistInterrupt[];
  errorCode: string | null;
  errorMessage: string | null;
  reconnecting: boolean;
}

export const INITIAL_RUN_STATE: SpecialistRunState = {
  status: 'idle',
  runId: null,
  userMessage: null,
  text: '',
  thinking: '',
  thinkingActive: false,
  thinkingStartedAt: null,
  thinkingMs: undefined,
  toolCalls: [],
  savedPages: [],
  pendingInterrupts: [],
  errorCode: null,
  errorMessage: null,
  reconnecting: false,
};

type Action =
  | { type: 'start'; userMessage: string }
  | { type: 'started'; runId: string }
  | { type: 'reconnecting'; value: boolean }
  | { type: 'stopping' }
  | { type: 'event'; event: AguiEvent }
  | { type: 'fail'; code: string | null; message: string | null };

function updateToolCall(
  calls: SpecialistToolCall[],
  toolCallId: string,
  updater: (c: SpecialistToolCall) => SpecialistToolCall,
): SpecialistToolCall[] {
  let changed = false;
  const next = calls.map((c) => {
    if (c.toolCallId !== toolCallId) return c;
    changed = true;
    return updater(c);
  });
  return changed ? next : calls;
}

export function applyAguiEvent(state: SpecialistRunState, event: AguiEvent): SpecialistRunState {
  switch (event.type) {
    case 'RUN_STARTED': {
      const e = event as AguiRunStarted;
      return {
        ...state,
        status: state.status === 'stopping' ? 'stopping' : 'running',
        runId: typeof e.runId === 'string' && e.runId ? e.runId : state.runId,
        reconnecting: false,
      };
    }
    case 'TEXT_MESSAGE_CONTENT': {
      const e = event as AguiTextMessageContent;
      if (typeof e.delta !== 'string' || !e.delta) return state;
      return { ...state, text: state.text + e.delta, reconnecting: false };
    }
    case 'THINKING_START':
      return {
        ...state,
        thinkingActive: true,
        thinkingStartedAt: state.thinkingStartedAt ?? Date.now(),
        reconnecting: false,
      };
    case 'THINKING_TEXT_MESSAGE_CONTENT': {
      const e = event as AguiThinkingTextMessageContent;
      if (typeof e.delta !== 'string' || !e.delta) return state;
      return { ...state, thinking: state.thinking + e.delta, reconnecting: false };
    }
    case 'THINKING_END':
      return {
        ...state,
        thinkingActive: false,
        thinkingMs: state.thinkingStartedAt ? Math.max(1, Date.now() - state.thinkingStartedAt) : state.thinkingMs,
      };
    case 'TOOL_CALL_START': {
      const e = event as AguiToolCallStart;
      if (typeof e.toolCallId !== 'string' || typeof e.toolCallName !== 'string') return state;
      if (state.toolCalls.some((c) => c.toolCallId === e.toolCallId)) return state;
      return {
        ...state,
        reconnecting: false,
        toolCalls: [
          ...state.toolCalls,
          { toolCallId: e.toolCallId, name: e.toolCallName, args: '', status: 'running' },
        ],
      };
    }
    case 'TOOL_CALL_ARGS': {
      const e = event as AguiToolCallArgs;
      if (typeof e.toolCallId !== 'string' || typeof e.delta !== 'string') return state;
      return {
        ...state,
        toolCalls: updateToolCall(state.toolCalls, e.toolCallId, (c) => ({
          ...c,
          args: c.args + e.delta,
        })),
      };
    }
    case 'TOOL_CALL_RESULT': {
      const e = event as AguiToolCallResult;
      if (typeof e.toolCallId !== 'string') return state;
      return {
        ...state,
        toolCalls: updateToolCall(state.toolCalls, e.toolCallId, (c) => ({
          ...c,
          result: typeof e.content === 'string' ? e.content : String(e.content ?? ''),
          status: 'done',
        })),
        pendingInterrupts: state.pendingInterrupts.filter((p) => p.toolCallId !== e.toolCallId),
      };
    }
    case 'INTERRUPT': {
      const e = event as AguiInterrupt;
      if (typeof e.interruptId !== 'string' || typeof e.toolCallId !== 'string') return state;
      const mappedStatus: ToolCallView['status'] =
        e.reason === 'approval_pending' ? 'pending'
          : e.reason === 'declined' ? 'denied'
            : e.reason === 'not_run' ? 'stopped'
              : 'pending';
      const toolCalls = updateToolCall(state.toolCalls, e.toolCallId, (c) => ({
        ...c,
        status: mappedStatus,
      }));
      const pendingInterrupts =
        e.reason === 'approval_pending'
          ? (!state.pendingInterrupts.some((p) => p.interruptId === e.interruptId)
              ? [
                  ...state.pendingInterrupts,
                  {
                    interruptId: e.interruptId,
                    toolCallId: e.toolCallId,
                    toolCallName: typeof e.toolCallName === 'string' ? e.toolCallName : '',
                    reason: e.reason,
                    message: typeof e.message === 'string' ? e.message : undefined,
                  },
                ]
              : state.pendingInterrupts)
          : state.pendingInterrupts.filter((p) => p.toolCallId !== e.toolCallId);
      return { ...state, toolCalls, pendingInterrupts, reconnecting: false };
    }
    case 'CUSTOM': {
      const e = event as AguiCustom;
      if (e.name !== 'noevia.space_page_saved' || !e.value || typeof e.value !== 'object') return state;
      const v = e.value as Partial<AguiSpacePageSavedValue>;
      if (typeof v.pageId !== 'string' || typeof v.spaceId !== 'string') return state;
      if (state.savedPages.some((p) => p.pageId === v.pageId)) return state;
      return {
        ...state,
        savedPages: [
          ...state.savedPages,
          {
            pageId: v.pageId,
            spaceId: v.spaceId,
            title: typeof v.title === 'string' ? v.title : '',
            link: typeof v.link === 'string' ? v.link : '',
          },
        ],
      };
    }
    case 'RUN_FINISHED': {
      const e = event as AguiRunFinished;
      const stopped = Boolean(e.result?.stopped);
      return {
        ...state,
        status: stopped ? 'stopped' : 'finished',
        thinkingActive: false,
        reconnecting: false,
      };
    }
    case 'RUN_ERROR': {
      const e = event as AguiRunError;
      if (e.code === 'cancelled') {
        return {
          ...state,
          status: 'stopped',
          thinkingActive: false,
          reconnecting: false,
          errorCode: null,
          errorMessage: null,
          pendingInterrupts: [],
          toolCalls: state.toolCalls.map((c) =>
            c.status === 'running' || c.status === 'pending' ? { ...c, status: 'stopped' } : c,
          ),
        };
      }
      return {
        ...state,
        status: 'error',
        thinkingActive: false,
        reconnecting: false,
        errorCode: typeof e.code === 'string' ? e.code : null,
        errorMessage: typeof e.message === 'string' && e.message ? e.message : null,
        toolCalls: state.toolCalls.map((c) =>
          c.status === 'running' ? { ...c, status: 'error' } : c,
        ),
      };
    }
    default:
      return state;
  }
}

function reducer(state: SpecialistRunState, action: Action): SpecialistRunState {
  switch (action.type) {
    case 'start':
      return { ...INITIAL_RUN_STATE, status: 'starting', userMessage: action.userMessage };
    case 'started':
      return { ...state, status: state.status === 'stopping' ? 'stopping' : 'running', runId: action.runId };
    case 'reconnecting':
      return { ...state, reconnecting: action.value };
    case 'stopping':
      return state.status === 'starting' || state.status === 'running'
        ? { ...state, status: 'stopping' }
        : state;
    case 'event':
      return applyAguiEvent(state, action.event);
    case 'fail':
      return {
        ...state,
        status: 'error',
        thinkingActive: false,
        reconnecting: false,
        errorCode: action.code,
        errorMessage: action.message,
      };
    default:
      return state;
  }
}

const BACKOFF_MS = [100, 250, 500, 1000] as const;

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

export function useSpecialistRun(specialistId: string) {
  const [state, dispatch] = useReducer(reducer, INITIAL_RUN_STATE);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef<string | null>(null);
  const stopRequestedRef = useRef(false);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, [specialistId]);

  const start = useCallback(async (message: string, opts?: { chatId?: string | null }) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    runIdRef.current = null;
    stopRequestedRef.current = false;
    dispatch({ type: 'start', userMessage: message });

    let runId = '';
    try {
      const started = await startSpecialistRun(
        specialistId,
        { message, ...(opts?.chatId ? { chatId: opts.chatId } : {}) },
        ac.signal,
      );
      if (ac.signal.aborted) return;
      runId = started.runId;
      runIdRef.current = runId;
      dispatch({ type: 'started', runId });
      if (stopRequestedRef.current) {
        void cancelSpecialistRun(specialistId, runId).catch(() => {});
      }
    } catch (err) {
      if (ac.signal.aborted) return;
      const code = err instanceof SpecialistRunHttpError ? (err.code ?? null) : null;
      const msg = err instanceof Error ? err.message : null;
      dispatch({ type: 'fail', code, message: msg });
      return;
    }

    const seenIds = new Set<string>();
    let lastEventId: string | null = null;
    let terminal = false;
    let reconnects = 0;

    while (!ac.signal.aborted && !terminal) {
      try {
        const res = await openSpecialistRunEvents(specialistId, runId, {
          lastEventId,
          signal: ac.signal,
        });
        if (ac.signal.aborted) break;
        dispatch({ type: 'reconnecting', value: false });
        await streamSseFrames(
          res.body!,
          (frame) => {
            if (ac.signal.aborted) return;
            if (frame.id) {
              if (seenIds.has(frame.id)) return;
              seenIds.add(frame.id);
              lastEventId = frame.id;
            }
            const ev = parseAguiEvent(frame);
            if (!ev) return;
            if (ev.type === 'RUN_FINISHED' || ev.type === 'RUN_ERROR') {
              terminal = true;
              runIdRef.current = null;
            }
            dispatch({ type: 'event', event: ev });
          },
          ac.signal,
        );
        if (ac.signal.aborted || terminal) break;
      } catch (err) {
        if (ac.signal.aborted || terminal) break;
        if (err instanceof SpecialistRunHttpError && [400, 401, 403, 404, 409].includes(err.status)) {
          runIdRef.current = null;
          dispatch({ type: 'fail', code: err.code ?? null, message: err.message });
          return;
        }
      }

      if (reconnects >= BACKOFF_MS.length) {
        runIdRef.current = null;
        dispatch({ type: 'fail', code: 'connection_lost', message: null });
        return;
      }
      dispatch({ type: 'reconnecting', value: true });
      await delay(BACKOFF_MS[reconnects], ac.signal);
      reconnects += 1;
    }
  }, [specialistId]);

  const stop = useCallback(async () => {
    stopRequestedRef.current = true;
    dispatch({ type: 'stopping' });
    const runId = runIdRef.current;
    if (!runId) return;
    try {
      await cancelSpecialistRun(specialistId, runId);
    } catch {
      // If cancel fails (e.g. already terminal), the stream will resolve or fail on its own.
    }
  }, [specialistId]);

  const isActive = state.status === 'starting' || state.status === 'running' || state.status === 'stopping';

  return {
    ...state,
    isActive,
    start,
    stop,
  };
}
