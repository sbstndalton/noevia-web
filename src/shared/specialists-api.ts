// Client for the assistant routes (sbstndalton/noevia#2446; the server side is sbstndalton/noevia-rs#445, routed
// as `specialist`). Lists answer `{revision, specialists}`, one record `{revision, specialist}`; a PATCH or DELETE
// carries the list `revision` it was based on and a mismatch is a 409 `stale_revision` with the current one.
import { apiFetch } from './api';
import { areaRequest, isObject, num, SpacesError } from './spaces-api';

export interface Specialist {
  id: string; name: string; glyph: string; tint: string; brief: string;
  /** The backing project and conversation: null until the server creates them. */
  projectId: string | null; chatId: string | null;
  spaces: string[]; defaultSpace: string | null;
  /** Allowed toolboxes. Present only when the server keeps them on the record (see src/v2/surfaces/AssistantForm.tsx). */
  toolboxes?: string[];
  createdAt: number; updatedAt: number;
}
export interface SpecialistList { revision: number; specialists: Specialist[] }
export interface SpecialistRecord { revision: number; specialist: Specialist }
/** The fields a person edits; `toolboxes` only travels when the server has it. */
export interface SpecialistFields { name: string; glyph: string; tint: string; brief: string; spaces: string[]; defaultSpace: string | null; toolboxes?: string[] }

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const orNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function parseSpecialist(v: unknown): Specialist {
  if (!isObject(v) || typeof v.id !== 'string' || typeof v.name !== 'string') throw new SpacesError('Assistant response was invalid.', 200);
  return {
    id: v.id, name: v.name, glyph: typeof v.glyph === 'string' ? v.glyph : '', tint: typeof v.tint === 'string' ? v.tint : '',
    brief: typeof v.brief === 'string' ? v.brief : '', projectId: orNull(v.projectId), chatId: orNull(v.chatId),
    spaces: strings(v.spaces), defaultSpace: orNull(v.defaultSpace),
    ...(Array.isArray(v.toolboxes) ? { toolboxes: strings(v.toolboxes) } : {}),
    createdAt: num(v.createdAt), updatedAt: num(v.updatedAt),
  };
}
export function parseSpecialistList(v: unknown): SpecialistList {
  if (!isObject(v) || !Array.isArray(v.specialists)) throw new SpacesError('Assistant list was invalid.', 200);
  return { revision: num(v.revision), specialists: v.specialists.map(parseSpecialist) };
}
export function parseSpecialistRecord(v: unknown): SpecialistRecord {
  if (!isObject(v)) throw new SpacesError('Assistant response was invalid.', 200);
  return { revision: num(v.revision), specialist: parseSpecialist(v.specialist) };
}

const call = (path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}) => areaRequest('/api/specialists', path, init);
const enc = encodeURIComponent;

export const listSpecialists = (signal?: AbortSignal) => call('', { signal }).then(parseSpecialistList);
export const readSpecialist = (id: string, signal?: AbortSignal) => call(`/${enc(id)}`, { signal }).then(parseSpecialistRecord);
/** Create takes the person's fields except the tools (the server makes the backing project and chat). */
export const createSpecialist = (fields: Omit<SpecialistFields, 'toolboxes'>) => call('', { method: 'POST', body: fields }).then(parseSpecialistRecord);
export const patchSpecialist = (id: string, revision: number, changes: Partial<SpecialistFields>) => call(`/${enc(id)}`, { method: 'PATCH', body: { revision, ...changes } }).then(parseSpecialistRecord);
export const deleteSpecialist = (id: string, revision: number) => call(`/${enc(id)}`, { method: 'DELETE', body: { revision } }).then(() => undefined);

export interface SpecialistRun {
  id: string;
  runId?: string;
  specialistId?: string;
  chatId?: string | null;
  status?: string;
}

export class SpecialistRunHttpError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = 'SpecialistRunHttpError';
  }
}

async function readRunError(res: Response, fallback: string): Promise<SpecialistRunHttpError> {
  let message = fallback;
  let code: string | undefined;
  try {
    const body = await res.json() as { error?: unknown; code?: unknown };
    if (typeof body?.error === 'string' && body.error) message = body.error;
    if (typeof body?.code === 'string' && body.code) code = body.code;
  } catch { /* keep fallback */ }
  return new SpecialistRunHttpError(message, res.status, code);
}

export async function startSpecialistRun(
  specialistId: string,
  body: { message: string; runId?: string; chatId?: string; model?: string; spaceIds?: string[] },
  signal?: AbortSignal,
): Promise<{ run: SpecialistRun; runId: string }> {
  const res = await apiFetch(`/api/specialists/${enc(specialistId)}/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await readRunError(res, `Run failed to start (${res.status})`);
  const data = await res.json() as { run?: SpecialistRun };
  const run = data?.run;
  const runId = typeof run?.id === 'string' && run.id ? run.id : typeof run?.runId === 'string' && run.runId ? run.runId : '';
  if (!run || !runId) throw new SpecialistRunHttpError('Run response was invalid.', res.status);
  return { run, runId };
}

export async function openSpecialistRunEvents(
  specialistId: string,
  runId: string,
  opts?: { lastEventId?: string | null; after?: string | null; signal?: AbortSignal },
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'text/event-stream' };
  let query = '';
  if (opts?.lastEventId) {
    headers['Last-Event-ID'] = opts.lastEventId;
  } else if (opts?.after) {
    query = `?after=${enc(opts.after)}`;
  }
  const res = await apiFetch(`/api/specialists/${enc(specialistId)}/runs/${enc(runId)}/events${query}`, {
    method: 'GET',
    headers,
    signal: opts?.signal,
  });
  if (!res.ok) throw await readRunError(res, `Run stream failed (${res.status})`);
  if (!res.body) throw new SpecialistRunHttpError('Run stream had no body.', res.status);
  return res;
}

export async function cancelSpecialistRun(specialistId: string, runId: string, reason = 'user_cancelled'): Promise<void> {
  const res = await apiFetch(`/api/specialists/${enc(specialistId)}/runs/${enc(runId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) throw await readRunError(res, `Cancel failed (${res.status})`);
}
