import type { AutoRoles } from '../../shared/api';
import type { InstalledModel } from '../../shared/types';
import { chatGenerationModels } from '../../shared/model-kind';
import { isSystemModel } from '../../shared/model-system';

// The rules behind Settings > Models & routing > Automatic roles. Pure, so the whole-body save (the part that is easy to get
// wrong) is tested without a screen. The server rejects the WHOLE save when any role still names a model it does not serve, and
// Fast and Smart cannot be empty: one save therefore has to replace or clear every gone role at once.

export const ROLE_ORDER = ['fast', 'smart', 'code', 'creative', 'vision'] as const;
export type RoleId = (typeof ROLE_ORDER)[number];
/** Fast and Smart must always hold a model; the other three can be left to Automatic. */
export const REQUIRED_ROLES: readonly RoleId[] = ['fast', 'smart'];
export const isRequiredRole = (role: RoleId): boolean => REQUIRED_ROLES.includes(role);

/** The five roles as the editor holds them: a model name, or '' for "not set". */
export type RolesDraft = Record<RoleId, string>;

/** What GET /api/auto-roles said, kept to the fields this editor reads. Unknown or missing fields are ignored. */
export interface RolesReply {
  configured: boolean;
  roles: RolesDraft;
  /** Roles the server itself reported as naming a model it does not serve. */
  missing: Partial<Record<RoleId, string>>;
  /** Roles another inference machine serves: shown read-only and sent back unchanged. */
  machine: Partial<Record<RoleId, { model: string; machine: string }>>;
}

const isRole = (v: unknown): v is RoleId => typeof v === 'string' && (ROLE_ORDER as readonly string[]).includes(v);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function emptyDraft(): RolesDraft {
  return { fast: '', smart: '', code: '', creative: '', vision: '' };
}

/** Reads the reply defensively: a field that is absent or the wrong shape is skipped, never an error (older and newer servers differ). */
export function parseRolesReply(raw: unknown): RolesReply {
  const src = isRecord(raw) ? raw : {};
  const roles = emptyDraft();
  if (isRecord(src.roles)) for (const r of ROLE_ORDER) { const v = src.roles[r]; if (typeof v === 'string') roles[r] = v; }
  const missing: RolesReply['missing'] = {};
  if (Array.isArray(src.missing)) for (const m of src.missing) if (isRecord(m) && isRole(m.role) && typeof m.model === 'string') missing[m.role] = m.model;
  const machine: RolesReply['machine'] = {};
  if (Array.isArray(src.machineModels)) {
    for (const mm of src.machineModels) {
      if (!isRecord(mm) || typeof mm.model !== 'string' || !Array.isArray(mm.roles)) continue;
      const name = isRecord(mm.machine) && typeof mm.machine.name === 'string' ? mm.machine.name : '';
      for (const r of mm.roles) if (isRole(r) && roles[r] === mm.model) machine[r] = { model: mm.model, machine: name };
    }
  }
  return { configured: src.configured === true, roles, missing, machine };
}

/** The installed models a role can hold: the same rule the Engine page uses for "Use it for". Vision lists vision models first. */
export function roleChoices(rows: readonly InstalledModel[], role?: RoleId): InstalledModel[] {
  const served = chatGenerationModels(rows.filter((m) => !m.system && !m.failed && !m.missingFile && !m.servedElsewhere && !m.sidecarProtected && !isSystemModel(m.name))) ?? [];
  if (role !== 'vision') return served;
  const sees = (m: InstalledModel) => m.labels.some((l) => /^vision$/i.test(l));
  return [...served.filter(sees), ...served.filter((m) => !sees(m))];
}

export type RoleState = 'ok' | 'unset' | 'gone' | 'machine';

/** Whether a role's value is usable. `choices` null means the model list could not be read: nothing is called gone then. */
export function roleState(role: RoleId, value: string, reply: RolesReply, choices: readonly InstalledModel[] | null): RoleState {
  if (!value) return 'unset';
  if (reply.machine[role]?.model === value) return 'machine';
  if (!choices) return 'ok';
  if (reply.missing[role] === value) return 'gone';
  return choices.some((m) => m.name === value) ? 'ok' : 'gone';
}

/** Which other role's model a gone role borrows first, nearest first (same order as the server's own fallback). */
const NEAREST: Record<RoleId, readonly RoleId[]> = {
  fast: ['smart', 'code', 'creative', 'vision'],
  smart: ['code', 'creative', 'fast', 'vision'],
  code: ['smart', 'creative', 'fast', 'vision'],
  creative: ['smart', 'fast', 'code', 'vision'],
  vision: ['smart', 'fast', 'code', 'creative'],
};

/** A sensible installed model for a gone role: a vision model for Vision, else the nearest role that still works, else the first loaded chat model. Null when none is installed. */
export function suggestFor(role: RoleId, draft: RolesDraft, reply: RolesReply, rows: readonly InstalledModel[]): string | null {
  const choices = roleChoices(rows, role);
  if (!choices.length) return null;
  if (role === 'vision' && choices[0].labels.some((l) => /^vision$/i.test(l))) return choices[0].name;
  for (const other of NEAREST[role]) {
    const v = draft[other];
    if (v && roleState(other, v, reply, choices) === 'ok') return v;
  }
  return (choices.find((m) => m.loaded) ?? choices[0]).name;
}

export interface RolesPlan {
  /** The whole PUT body: all five keys, '' for an unset optional role. */
  body: AutoRoles & { code: string; creative: string; vision: string };
  /** Required roles that are empty or gone: the save is blocked until the person picks a model. */
  unresolved: RoleId[];
  /** Optional roles that were gone and are sent as '' (Automatic), so the server does not reject the whole save. */
  cleared: RoleId[];
}

/** One save that replaces or clears every gone role at once. */
export function buildRolesBody(draft: RolesDraft, reply: RolesReply, choices: readonly InstalledModel[] | null): RolesPlan {
  const out = emptyDraft();
  const unresolved: RoleId[] = [];
  const cleared: RoleId[] = [];
  for (const role of ROLE_ORDER) {
    const value = draft[role];
    const state = roleState(role, value, reply, choices);
    if (state === 'ok' || state === 'machine') out[role] = value;
    else if (isRequiredRole(role)) unresolved.push(role);
    else if (state === 'gone') cleared.push(role);
  }
  return { body: out, unresolved, cleared };
}

export const sameDraft = (a: RolesDraft, b: RolesDraft): boolean => ROLE_ORDER.every((r) => a[r] === b[r]);

/** The translated key for a failed save: fixed plain sentences, keyed on the server's stable code (or the status), never its own text. */
export function saveFailureKey(e: unknown): 'settings.engine.roles.errForbidden' | 'settings.engine.roles.errStale' | 'settings.engine.roles.errRejected' | 'settings.engine.roles.errGeneric' {
  const err = (e && typeof e === 'object' ? e : {}) as { code?: unknown; status?: unknown };
  if (err.code === 'auto_roles_stale') return 'settings.engine.roles.errStale';
  if (err.status === 403) return 'settings.engine.roles.errForbidden';
  if (err.status === 400 || err.status === 409 || err.status === 422) return 'settings.engine.roles.errRejected';
  return 'settings.engine.roles.errGeneric';
}
