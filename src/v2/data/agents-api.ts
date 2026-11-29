import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../api';
import type { AgentStatus, TaskLink, TaskState } from './mock';

export interface AgentsSummary {
  needsYou: number;
  unread: number;
  running: number;
  since: number;
  away: {
    finished: number;
    outputs: number;
    needs: number;
    lines: string[];
  };
  agent: {
    name: string;
    status: AgentStatus;
    last: string;
  };
}

export type ApprovalState = 'open' | 'approved' | 'rejected' | 'expired';

export interface ApiFeedItemBase {
  id: string;
  kind: 'briefing' | 'alert' | 'update' | 'approval';
  channel: string;
  createdAt: number;
  readAt?: number | null;
  dismissedAt?: number | null;
  title: string;
  run_id?: string;
  approval?: { id: string; state: ApprovalState };
  points?: string[];
  links?: TaskLink[];
  body?: string;
  source?: string;
  agent?: string;
  action?: string;
  detail?: string;
  browser?: boolean;
  diff?: { file: string; lines: { kind: 'same' | 'add' | 'del'; text: string }[] };
}

export interface AgentsFeedResponse {
  items: ApiFeedItemBase[];
  next?: string | number | null;
}

export interface ApiAgentRun {
  id: string;
  title: string;
  channel: string;
  state: TaskState;
  elapsedMs: number;
  bucket: 'today' | 'earlier';
  trigger?: string;
  archived?: boolean;
}

export interface AgentsRunsResponse {
  runs: ApiAgentRun[];
}

export class AgentsApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AgentsApiError';
    this.status = status;
    this.code = code;
  }
}

async function agentsFetch<T>(
  path: string,
  init: RequestInit & { json?: unknown; allow404?: boolean } = {},
): Promise<T | null> {
  const { json, allow404, headers: initHeaders, ...rest } = init;
  const headers = new Headers(initHeaders);
  let body = rest.body;
  if (json !== undefined) {
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    body = JSON.stringify(json);
  }
  const res = await apiFetch(path, { ...rest, headers, body });
  if (allow404 && res.status === 404) return null;

  let payload: Record<string, unknown> | null = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try {
      payload = (await res.json()) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  }
  if (!res.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : undefined;
    const msg =
      (typeof payload?.message === 'string' && payload.message) ||
      (typeof payload?.error === 'string' && payload.error) ||
      `Agents API error (${res.status})`;
    throw new AgentsApiError(msg, res.status, code);
  }
  return (payload ?? ({} as Record<string, unknown>)) as T;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export function fetchAgentsSummary(): Promise<AgentsSummary | null> {
  return agentsFetch<AgentsSummary>('/api/agents/summary', { allow404: true });
}

export function fetchAgentsFeed(params: { channel?: string; before?: string | number; limit?: number } = {}): Promise<AgentsFeedResponse> {
  return agentsFetch<AgentsFeedResponse>(
    `/api/agents/feed${buildQuery({ channel: params.channel, before: params.before, limit: params.limit ?? 50 })}`,
  ).then((r) => r ?? { items: [] });
}

export function markFeedRead(id: string): Promise<{ ok: boolean }> {
  return agentsFetch<{ ok: boolean }>(`/api/agents/feed/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    json: {},
  }).then((r) => r ?? { ok: true });
}

export function dismissFeedItem(id: string): Promise<{ ok: boolean }> {
  return agentsFetch<{ ok: boolean }>(`/api/agents/feed/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
    json: {},
  }).then((r) => r ?? { ok: true });
}

export function fetchAgentsRuns(params: { state?: string; limit?: number } = {}): Promise<AgentsRunsResponse> {
  return agentsFetch<AgentsRunsResponse>(
    `/api/agents/runs${buildQuery({ state: params.state, limit: params.limit })}`,
  ).then((r) => r ?? { runs: [] });
}

export function startBriefRun(): Promise<{ runId: string }> {
  return agentsFetch<{ runId: string }>('/api/agents/runs', {
    method: 'POST',
    json: { kind: 'brief' },
  }).then((r) => r ?? { runId: '' });
}

export function cancelAgentRun(id: string): Promise<{ ok?: boolean; state?: string }> {
  return agentsFetch<{ ok?: boolean; state?: string }>(`/api/agents/runs/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    json: {},
  }).then((r) => r ?? { ok: true });
}

export function archiveAgentRun(id: string): Promise<{ ok?: boolean; archived?: boolean }> {
  return agentsFetch<{ ok?: boolean; archived?: boolean }>(`/api/agents/runs/${encodeURIComponent(id)}/archive`, {
    method: 'POST',
    json: {},
  }).then((r) => r ?? { ok: true });
}

export function decideAgentApproval(
  id: string,
  choice: 'approve' | 'reject',
): Promise<{ state: ApprovalState }> {
  return agentsFetch<{ state: ApprovalState }>(`/api/agents/approvals/${encodeURIComponent(id)}`, {
    method: 'POST',
    json: { choice },
  }).then((r) => r ?? { state: choice === 'approve' ? 'approved' : 'rejected' });
}

export function stopAllAgents(): Promise<{ ok?: boolean }> {
  return agentsFetch<{ ok?: boolean }>('/api/agents/stop', {
    method: 'POST',
    json: {},
  }).then((r) => r ?? { ok: true });
}

const SUMMARY_POLL_MS = 30_000;

export interface AgentsBackendState {
  available: boolean;
  loading: boolean;
  error: string | null;
  summary: AgentsSummary | null;
  feed: ApiFeedItemBase[];
  runs: ApiAgentRun[];
  refresh: () => Promise<void>;
  decideApproval: (approvalId: string, choice: 'approve' | 'reject') => Promise<ApprovalState>;
  markRead: (id: string) => Promise<void>;
  dismissFeed: (id: string) => Promise<void>;
  cancelRun: (id: string) => Promise<void>;
  archiveRun: (id: string) => Promise<void>;
  startBrief: () => Promise<{ runId: string }>;
  stopAll: () => Promise<void>;
}

/**
 * Polls `/api/agents/summary` every 30 s while the Agents surface is open and visible.
 * A 404 on summary means the agents backend is off (`available: false`, no error).
 */
export function useAgentsBackend(): AgentsBackendState {
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AgentsSummary | null>(null);
  const [feed, setFeed] = useState<ApiFeedItemBase[]>([]);
  const [runs, setRuns] = useState<ApiAgentRun[]>([]);
  const availableRef = useRef<boolean | null>(null);
  const mountedRef = useRef(true);

  const loadAll = useCallback(async () => {
    try {
      const s = await fetchAgentsSummary();
      if (!mountedRef.current) return;
      if (s === null) {
        availableRef.current = false;
        setAvailable(false);
        setSummary(null);
        setFeed([]);
        setRuns([]);
        setError(null);
        return;
      }
      availableRef.current = true;
      setAvailable(true);
      setSummary(s);
      const [feedRes, runsRes] = await Promise.all([
        fetchAgentsFeed({ limit: 50 }),
        fetchAgentsRuns(),
      ]);
      if (!mountedRef.current) return;
      setFeed(feedRes.items ?? []);
      setRuns(runsRes.runs ?? []);
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Could not load agents data.');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadAll();
    const tick = () => {
      if (document.visibilityState === 'visible' && availableRef.current !== false) {
        void loadAll();
      }
    };
    const timer = window.setInterval(tick, SUMMARY_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [loadAll]);

  const decideApproval = useCallback(
    async (approvalId: string, choice: 'approve' | 'reject'): Promise<ApprovalState> => {
      const res = await decideAgentApproval(approvalId, choice);
      setFeed((prev) =>
        prev.map((item) =>
          item.approval?.id === approvalId
            ? { ...item, approval: { ...item.approval, state: res.state } }
            : item,
        ),
      );
      void loadAll();
      return res.state;
    },
    [loadAll],
  );

  const markRead = useCallback(
    async (id: string) => {
      await markFeedRead(id);
      setFeed((prev) => prev.map((item) => (item.id === id ? { ...item, readAt: Date.now() } : item)));
      void loadAll();
    },
    [loadAll],
  );

  const dismissFeed = useCallback(
    async (id: string) => {
      await dismissFeedItem(id);
      setFeed((prev) => prev.filter((item) => item.id !== id));
      void loadAll();
    },
    [loadAll],
  );

  const cancelRun = useCallback(
    async (id: string) => {
      await cancelAgentRun(id);
      await loadAll();
    },
    [loadAll],
  );

  const archiveRun = useCallback(
    async (id: string) => {
      await archiveAgentRun(id);
      await loadAll();
    },
    [loadAll],
  );

  const startBrief = useCallback(async () => {
    const res = await startBriefRun();
    await loadAll();
    return res;
  }, [loadAll]);

  const stopAll = useCallback(async () => {
    await stopAllAgents();
    await loadAll();
  }, [loadAll]);

  return {
    available,
    loading,
    error,
    summary,
    feed,
    runs,
    refresh: loadAll,
    decideApproval,
    markRead,
    dismissFeed,
    cancelRun,
    archiveRun,
    startBrief,
    stopAll,
  };
}
