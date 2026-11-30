// D9 / H3: the project's Code tab and the header's active-tasks line. Pure wording and rules (no React), loaded directly by
// tests/client/v2-project-code.test.cjs and v2-code-pipeline.test.cjs.
import type { CodeAction, CodeState, CodeTask, NetworkActivity, PreparationMode } from '../../components/code/api';
import type { ActiveTask } from '../../components/code/active-tasks';
import { plainError } from './errors';
import { ACTION_LABEL } from './task-model';
import { formatSpan } from './pipeline-model';

export const ACTIVE_CODE = new Set<CodeTask['status']>(['queued', 'running', 'waiting_approval']);
export const isActiveCode = (task: { status: string }): boolean => ACTIVE_CODE.has(task.status as CodeTask['status']);

const STATUS: Record<CodeTask['status'], string> = { queued: 'Waiting to start', running: 'Running', waiting_approval: 'Waiting for you', completed: 'Finished', failed: 'Stopped with an error', cancelled: 'Stopped by you', interrupted: 'Interrupted' };
export const statusWord = (s: CodeTask['status']): string => STATUS[s];

/** A pipeline task stopped by one of its own checks is "Blocked"; a finished task whose change nobody accepted must not read as plainly finished. */
export function taskBlocked(task: CodeTask): boolean { return task.status === 'failed' && task.lifecycle === 'blocked'; }
export function taskNotAccepted(task: CodeTask): boolean {
  return task.status === 'completed' && task.review?.code !== 'no_change' && (task.result?.review ? !task.result.review.accepted : task.result?.pipeline === true && task.result.accepted === false);
}
export function taskBadge(task: CodeTask): string {
  return taskBlocked(task) ? 'Blocked' : taskNotAccepted(task) ? 'Not accepted' : statusWord(task.status);
}
export const actionName = (id: string): string => (ACTION_LABEL as Record<string, string>)[id] ?? id.replace(/_/g, ' ');

export function taskOutcome(task: CodeTask): string {
  const startedAgent = (task.stages || []).some((m) => m.to === 'implementing');
  if (task.status === 'waiting_approval') return task.approval ? `Waiting for you: ${actionName(task.approval.action)}` : 'Waiting for you';
  if (taskNotAccepted(task)) return 'Finished, but the change was not accepted';
  if (task.status === 'completed') return task.result?.tools ? `Finished after ${task.result.tools} ${task.result.tools === 1 ? 'tool call' : 'tool calls'}` : 'Finished';
  if (taskBlocked(task)) return startedAgent ? 'Blocked before it finished' : 'Blocked before the coding assistant started';
  if (task.status === 'failed') return 'Stopped with an error';
  if (task.status === 'cancelled') return 'Stopped by you';
  if (task.status === 'interrupted') return 'Interrupted before it finished';
  return task.status === 'queued' ? 'Waiting to start' : 'Working';
}
export function elapsedText(task: Pick<CodeTask, 'status' | 'createdAt' | 'updatedAt'>, now = Date.now()): string {
  const end = isActiveCode(task) ? now : task.updatedAt;
  return `${formatSpan(Math.max(0, end - task.createdAt))} elapsed`;
}
export const taskTitle = (task: CodeTask): string => task.task || task.branch || 'Task';
export const taskProblem = (task: CodeTask): string => (task.error ? plainError(new Error(task.error), task.status === 'interrupted' ? 'The server restarted while this was running.' : 'The task stopped with an error.') : '');
export const capabilityLine = (task: CodeTask): string => [task.branch, (task.capabilities ?? []).map((a) => actionName(a)).join(' · ')].filter(Boolean).join(' · ') || 'Read only';

export function resultLine(task: CodeTask): string {
  const r = task.result;
  if (!r) return '';
  const tools = r.tools ?? 0;
  return `${tools} ${tools === 1 ? 'tool call' : 'tool calls'} · ${r.allowed ?? 0} allowed · ${r.refused ?? 0} declined by you · ${r.denied ?? 0} refused by Noevia`;
}
export function networkLines(n: NetworkActivity | undefined): { none: boolean; reached: string; refused: string } | null {
  if (!n) return null;
  if (!n.hosts.length) return { none: true, reached: '', refused: '' };
  const fmt = (list: NetworkActivity['hosts'], key: 'allowed' | 'refused') => list.filter((h) => h[key]).map((h) => `${h.host} (${h[key]})`).join(' · ');
  return { none: false, reached: fmt(n.hosts, 'allowed'), refused: fmt(n.hosts, 'refused') };
}
/** What the harness reported, in one line; the limits it did not report are listed apart. */
export function metaLine(meta: NonNullable<CodeTask['meta']>): string {
  return [
    meta.usage?.total != null ? `${meta.usage.total.toLocaleString('en-US')} tokens` : '',
    meta.context ? `context ${Math.round(meta.context.percent)}% of ${meta.context.size.toLocaleString('en-US')}` : '',
    meta.commands ? `${meta.commands} ${meta.commands === 1 ? 'command' : 'commands'}${meta.failedCommands ? `, ${meta.failedCommands} failed` : ''}` : '',
  ].filter(Boolean).join(' · ');
}
export function reviewDecision(task: CodeTask): string {
  const d = task.result?.review;
  if (!d || !task.review) return '';
  const first = d.accepted ? 'You accepted this change.' : task.review.code === 'no_change' ? 'There was no change to accept.' : d.decision === 'timeout' ? 'Nobody answered in time, so the change was not accepted.' : 'The change was not accepted.';
  return `${first} Its branch stays in the repository either way.`;
}

// ── Starting a task ──────────────────────────────────────────────────────────────────────────

export const needsNetwork = (a: CodeAction): boolean => a === 'network' || a === 'install_dependency';
export const needsDomains = (state: Pick<CodeState, 'network'>, capabilities: readonly CodeAction[]): boolean => state.network === true && capabilities.some(needsNetwork);

const PREP: Record<string, { label: string; reason: string }> = {
  direct: { label: 'Send my request as written', reason: 'Your request goes to the model as you wrote it.' },
  planner: { label: 'Plan it first', reason: 'A planner model writes a plan, the coding assistant follows it, and a reviewer checks the result before you accept it.' },
};
export function prepWords(mode: Pick<PreparationMode, 'id' | 'label' | 'reason'> | undefined): { label: string; reason: string } {
  if (!mode) return { label: '', reason: '' };
  const known = PREP[mode.id];
  return known ?? { label: plainError(new Error(mode.label), mode.id), reason: plainError(new Error(mode.reason), '') };
}
export const harnessLabel = (h: { id: string; label: string }): string => (h.id === 'pi' ? 'Coding assistant' : plainError(new Error(h.label), 'Coding assistant'));

export const START_FAILED = 'The task did not start. Nothing was changed. Try again.';
export const READ_FAILED = 'Could not refresh the tasks. What you see may be out of date.';
export const STALE_DECISION = 'That question already changed. Showing the new one.';
export const DECISION_FAILED = 'Your answer did not go through. Try again.';
export const CANCEL_FAILED = 'The task could not be stopped. Try again.';
export function startFailure(err: unknown): string {
  const status = (err as { status?: number } | null)?.status;
  if (status === 403) return 'Only an administrator can start a coding task.';
  if (status === 409) return 'A task is already running for this project, or the coding harness is off. Nothing was started.';
  if (status === 401) return 'You were signed out, so the task did not start. Sign in and try again.';
  return plainError(err, START_FAILED);
}
export function domainList(text: string): string[] { return [...new Set(text.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean))]; }

// ── The active-tasks line in the header (classic's ActiveCodeTasks) ──────────────────────────

/** The line's summary: how many tasks are active and how many wait for the person. Null when there is nothing to say. */
export function activeSummary(tasks: readonly ActiveTask[]): string | null {
  if (!tasks.length) return null;
  const waiting = tasks.filter((t) => t.status === 'waiting_approval').length;
  if (waiting) return waiting === 1 ? '1 code task needs your decision' : `${waiting} code tasks need your decision`;
  return tasks.length === 1 ? '1 code task is running' : `${tasks.length} code tasks are running`;
}
export function activeRow(task: ActiveTask): string {
  if (task.status === 'waiting_approval') return task.approvalAction ? `Waiting for you: ${actionName(task.approvalAction)}` : 'Waiting for you';
  return task.stage || (task.status === 'queued' ? 'Waiting to start' : 'Running');
}
