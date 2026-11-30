// C27 / D9: the pieces of a planned, audited coding task in plain words: the stage strip, the evidence for a revision, the auditor's checks, the
// reviewer's findings and what accepting a change will do. Pure (no React), loaded directly by tests/client/v2-code-pipeline.test.cjs.
// The server's own text (a gap, a note, the reason a merge is withheld) is shown only where plainError says it reads like a sentence.
import type { CodeApproval, CodeTask, PipelineCheckStatus, PipelineLifecycle, PipelineTests } from '../../components/code/api';
import { plainError } from './errors';

export const MAIN_STAGES: PipelineLifecycle[] = ['planned', 'implementing', 'verifying', 'reviewing', 'changes_requested', 'merged'];
export const STAGE_NAME: Record<PipelineLifecycle, string> = {
  planned: 'Planned', implementing: 'Writing the change', verifying: 'Running the tests', reviewing: 'Being reviewed', changes_requested: 'Changes requested', merged: 'Merged', blocked: 'Blocked',
};
export const STAGE_STATE = { done: 'done', current: 'current', pending: 'not reached' } as const;

export const shortSha = (sha: string | null | undefined): string => (sha ? sha.slice(0, 7) : '—');
export const shortHash = (hash: string | null | undefined): string => (hash ? hash.slice(0, 12) : '—');

/** A span in words: at most two units ("3 min 4 s", "2 h 5 min"). */
export function formatSpan(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 1) return 'under 1 s';
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  if (s < 86400) return `${Math.floor(s / 3600)} h${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)} min` : ''}`;
  return `${Math.floor(s / 86400)} d${Math.floor((s % 86400) / 3600) ? ` ${Math.floor((s % 86400) / 3600)} h` : ''}`;
}

/** Time spent in each stage, from the authoritative moves: a stage lasts until the next move; the last one until `updatedAt`. */
export function stageDurations(task: Pick<CodeTask, 'stages' | 'createdAt' | 'updatedAt'>): { spent: Partial<Record<PipelineLifecycle, number>>; visited: Set<PipelineLifecycle> } {
  const moves = task.stages || [];
  const spent: Partial<Record<PipelineLifecycle, number>> = {};
  const visited = new Set<PipelineLifecycle>();
  const add = (stage: PipelineLifecycle, ms: number) => { spent[stage] = (spent[stage] || 0) + Math.max(0, ms); };
  moves.forEach((move, index) => {
    if (index === 0 && move.from) { visited.add(move.from); add(move.from, move.at - task.createdAt); }
    visited.add(move.to);
    add(move.to, (moves[index + 1]?.at ?? task.updatedAt) - move.at);
  });
  return { spent, visited };
}

export interface StripStage { stage: PipelineLifecycle; name: string; state: 'done' | 'current' | 'pending'; time: string }
/** The stage strip of a pipeline task, or null for any other task. `blocked` is added only when the task is or was blocked. */
export function stageStrip(task: CodeTask): StripStage[] | null {
  if (!task.pipeline) return null;
  const moves = task.stages || [];
  const current = task.lifecycle ?? moves[moves.length - 1]?.to ?? 'planned';
  const { spent, visited } = stageDurations(task);
  const stages: PipelineLifecycle[] = current === 'blocked' || visited.has('blocked') ? [...MAIN_STAGES, 'blocked'] : MAIN_STAGES;
  return stages.map((stage) => {
    const state = stage === current ? 'current' : visited.has(stage) ? 'done' : 'pending';
    const ms = spent[stage];
    return { stage, name: STAGE_NAME[stage], state, time: state !== 'pending' && stage !== 'blocked' && ms !== undefined ? formatSpan(ms) : '' };
  });
}

export const CHECK_NAME: Record<string, string> = {
  'revision-bound': 'Tied to this revision', 'plan-recorded': 'Plan recorded', 'tests-measured': 'Tests were run and measured', 'completeness-gate': 'Completeness gate',
  'review-bound': 'Review is of this exact commit', 'head-unchanged': 'Commit has not changed', 'nothing-unresolved': 'Nothing left unresolved',
};
export const CHECK_STATUS: Record<PipelineCheckStatus, string> = { pass: 'Pass', fail: 'Fail', unknown: 'Unknown' };
export const checkName = (name: string): string => CHECK_NAME[name] ?? name.replace(/[-_]/g, ' ');

export function testsLine(tests: PipelineTests | null | undefined): { verdict: string; passed: boolean | null; detail: string } {
  if (!tests) return { verdict: 'Not run', passed: null, detail: '' };
  const verdict = tests.passed ? 'Passed' : tests.timedOut ? 'Timed out' : 'Failed';
  const bits = [typeof tests.exitCode === 'number' ? `exit code ${tests.exitCode}` : '', typeof tests.durationMs === 'number' ? formatSpan(tests.durationMs) : ''].filter(Boolean);
  return { verdict, passed: tests.passed, detail: bits.join(' · ') };
}

export const SEVERITY: Record<string, string> = { blocker: 'Blocker', major: 'Major', minor: 'Minor', note: 'Note' };
export const severityWord = (s: string): string => SEVERITY[s] ?? s;

export const verdictLine = (verdict: 'approve' | 'request_changes' | undefined, summary?: string): string =>
  `${verdict === 'approve' ? 'The reviewer suggests accepting this change' : 'The reviewer asks for changes'}${summary ? `: ${summary}` : '.'}`;

export const isPipelineCard = (a: Pick<CodeApproval, 'audit' | 'evidence' | 'verdict'>): boolean => !!(a.audit || a.evidence || a.verdict);

/** The accept button's words: merging into the base branch, or accepting without a merge. */
export function acceptLabel(a: CodeApproval): string {
  if (!isPipelineCard(a)) return 'Accept the change';
  return a.merge ? `Accept and merge into ${a.merge.into}` : 'Accept without merging';
}

/** Why an offered merge is not on this card, in a sentence the person can act on. */
export function withheldText(withheld: NonNullable<CodeApproval['mergeWithheld']>): string {
  const KNOWN: Record<string, string> = {
    audit_incomplete: 'The completeness checks are not all passing, so merging is not offered.',
    checked_out: 'The base branch is open in the repository right now, so Noevia will not move it.',
    base_moved: 'The base branch has moved on since the review, so nothing is merged. Accepting only records the reviewed commit.',
  };
  return KNOWN[withheld.code] ?? plainError(new Error(withheld.reason), 'Merging is not offered for this change.');
}

/** What accepting will do, in one sentence. */
export function acceptSentence(a: CodeApproval): string {
  const args = (a.arguments && typeof a.arguments === 'object' ? a.arguments : {}) as { branch?: string; headSha?: string };
  const branch = args.branch || 'the task branch';
  return a.merge
    ? `Accepting moves ${a.merge.into} forward to ${shortSha(args.headSha)}, the reviewed commit of ${branch}. Nothing is merged if ${a.merge.into} has moved on.`
    : `Accepting records ${shortSha(args.headSha)} on ${branch} as accepted. Nothing is merged.`;
}
export const changedFileCount = (a: CodeApproval): number => {
  const args = (a.arguments && typeof a.arguments === 'object' ? a.arguments : {}) as { files?: unknown[] };
  return Array.isArray(args.files) ? args.files.length : 0;
};

/** The plan a planner wrote, as sentences. Anything that is not the plan's shape is ignored. */
export interface PlanView { goal: string; steps: { text: string; doneWhen: string }[]; constraints: string[] }
export function planView(plan: unknown): PlanView | null {
  const p = plan && typeof plan === 'object' ? (plan as { goal?: unknown; steps?: unknown; constraints?: unknown; plan?: unknown }) : null;
  const inner = p && p.plan && typeof p.plan === 'object' ? (p.plan as typeof p) : p;
  if (!inner) return null;
  const steps = Array.isArray(inner.steps) ? (inner.steps as { do?: unknown; done_when?: unknown }[]).filter((s) => s && typeof s.do === 'string').map((s) => ({ text: String(s.do), doneWhen: typeof s.done_when === 'string' ? s.done_when : '' })) : [];
  const constraints = Array.isArray(inner.constraints) ? (inner.constraints as unknown[]).filter((c): c is string => typeof c === 'string') : [];
  const goal = typeof inner.goal === 'string' ? inner.goal : '';
  return goal || steps.length || constraints.length ? { goal, steps, constraints } : null;
}
