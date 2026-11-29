import { apiFetch } from '../../api';

// Engine tabs on the existing routes (the classic Models page proves them): download jobs
// (/api/model-manager/downloads, administrators), auto-tune status (/api/models/autotune) and the
// inference machines (/api/models/machines, administrators). Reads only here; changes stay in the
// classic Models page until v2 gets its own confirm flows.

export class EngineAccessError extends Error {
  constructor(readonly status: number) { super(status === 403 || status === 401 ? 'Only administrators can see this.' : `The server answered ${status}.`); }
}

async function readJson(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const r = await apiFetch(path, init);
  const v = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw typeof v.error === 'string' && r.status !== 403 && r.status !== 401 ? new Error(v.error) : new EngineAccessError(r.status);
  return v;
}

export interface DownloadJob { id: string; repo: string; filename: string; status: string; error: string | null; pct: number; speedH: string; etaH: string }

export async function fetchDownloadJobs(): Promise<DownloadJob[]> {
  const v = await readJson('/api/model-manager/downloads');
  const jobs = Array.isArray(v.jobs) ? v.jobs : [];
  return jobs.filter((j): j is Record<string, unknown> => !!j && typeof j === 'object').map((j) => ({
    id: String(j.id ?? ''), repo: String(j.repo ?? ''), filename: String(j.filename ?? ''), status: String(j.status ?? ''),
    error: typeof j.error === 'string' ? j.error : null, pct: typeof j.pct === 'number' ? j.pct : 0,
    speedH: typeof j.speedH === 'string' ? j.speedH : '', etaH: typeof j.etaH === 'string' ? j.etaH : '',
  })).filter((j) => j.id);
}

export async function cancelDownloadJob(id: string): Promise<void> {
  await readJson(`/api/model-manager/downloads/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}

export interface TuneStep { id: string; label: string; status: string }
export interface TuneStatus {
  job: { model: string; status: string; phase: string; error: string; steps: TuneStep[] } | null;
  history: { at: number; specLabel: string; generation: number | null }[];
}

export async function fetchAutotuneStatus(model: string): Promise<TuneStatus> {
  const v = await readJson(`/api/models/autotune?model=${encodeURIComponent(model)}`);
  const j = v.job && typeof v.job === 'object' ? (v.job as Record<string, unknown>) : null;
  const steps = j && Array.isArray(j.steps) ? (j.steps as Record<string, unknown>[]) : [];
  const history = Array.isArray(v.history) ? (v.history as Record<string, unknown>[]) : [];
  return {
    job: j ? {
      model: String(j.model ?? ''), status: String(j.status ?? ''), phase: String(j.phase ?? ''), error: typeof j.error === 'string' ? j.error : '',
      steps: steps.map((s) => ({ id: String(s.id ?? s.label ?? ''), label: String(s.label ?? ''), status: String(s.status ?? '') })).filter((s) => s.label),
    } : null,
    history: history.map((h) => ({ at: typeof h.at === 'number' ? h.at : 0, specLabel: String(h.specLabel ?? ''), generation: typeof h.generation === 'number' ? h.generation : null })),
  };
}
