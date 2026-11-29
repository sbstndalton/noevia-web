import { useCallback, useEffect, useRef, useState } from 'react';
import { Ban, ShieldQuestion } from 'lucide-react';
import { Button } from './ui/button';
import { cancelTask, decideTask, fetchTask, type CodeApproval, type CodeTask, type UnreadableTask } from '../../components/code/api';
import { isDecisionStale } from '../../components/code/decision-guard';
import { TASK_FINAL } from '../../chat-mode';
import type { CoworkTaskRef } from '../../types';
import { plainError } from '../lib/errors';
import { ACTION_LABEL, CANCEL_FAILED, DECISION_FAILED, READ_FAILED, TASK_STATUS, hasStandingAnswer, isNoChange } from '../lib/task-model';

const hasDetails = (a: unknown) => a !== null && a !== undefined && !(typeof a === 'object' && Object.keys(a as object).length === 0);

/** What the task asks permission for, with the three answers classic offers (Allow once, Decline, Allow for this task). */
function Approval({ approval, busy, onDecide }: { approval: CodeApproval; busy: boolean; onDecide: (d: 'approve' | 'approve_all' | 'deny', approvalId: string) => void }) {
  const id = approval.id; // bound to the card on screen, so a click answers this card and no later one
  const label = ACTION_LABEL[approval.action] ?? 'A permission';
  const review = approval.action === 'review_change';
  const plan = approval.action === 'approve_plan';
  const noChange = review && isNoChange(approval);
  return (
    <div role="group" aria-label={review ? 'Accept the finished change' : 'The task is asking permission'} className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 text-sm">
      <p className="flex min-w-0 items-center gap-2 font-medium"><ShieldQuestion className="size-4 shrink-0" strokeWidth={1.75} aria-hidden /><span className="min-w-0 break-words">{label}{approval.title && approval.title !== label ? ` — ${approval.title}` : ''}</span></p>
      {review && !noChange && approval.review?.status === 'completed' && (
        <p className="text-fg-muted">{approval.review.verdict === 'approve' ? 'The reviewer suggests accepting this change.' : 'The reviewer asks for changes.'}{approval.review.summary ? ` ${approval.review.summary}` : ''}</p>
      )}
      {review && !noChange && approval.review?.status !== 'completed' && <p className="text-fg-muted">This change has not been reviewed.</p>}
      {approval.reason && !noChange && <p className="text-fg-muted">{approval.reason}</p>}
      {approval.command && <pre aria-label="Command" className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs">{approval.command}</pre>}
      {approval.diff && <pre aria-label={`Changes to ${approval.diff.path}`} className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs">{approval.diff.newText ?? ''}</pre>}
      {hasDetails(approval.arguments) && !noChange && (
        <pre aria-label="Details" className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs">{JSON.stringify(approval.arguments, null, 2)}</pre>
      )}
      {noChange ? (
        <>
          <p className="text-fg-muted">The task made no changes, so there is nothing to accept.</p>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="brand" disabled={busy} onClick={() => onDecide('deny', id)}>Close</Button></div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="brand" disabled={busy} onClick={() => onDecide('approve', id)}>{review ? 'Accept the change' : plan ? 'Approve the plan' : 'Allow once'}</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDecide('deny', id)}>Decline</Button>
          {hasStandingAnswer(approval) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide('approve_all', id)}>Allow for this task</Button>}
        </div>
      )}
      {!hasStandingAnswer(approval) && !review && !plan && <p className="text-xs text-fg-subtle">This kind of permission is asked every time.</p>}
    </div>
  );
}

/** C27: a coding task inside the chat: its status, latest steps and output, the permission question (all three answers), Cancel while it
 *  runs and "Retry as a new task" once it failed or stopped. It follows the task by asking its own address every two seconds; nothing here
 *  decides for the person. Every failure is a fixed sentence (never the server's words or a route). */
export function TaskCard({ task: ref, onRetry, disabled }: { task: CoworkTaskRef; onRetry: () => void; disabled: boolean }) {
  const [task, setTask] = useState<CodeTask | UnreadableTask | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef<CodeTask | UnreadableTask | null>(null);
  const load = useCallback(async () => {
    try { const next = await fetchTask(ref.projectId, ref.taskId); live.current = next; setTask(next); setError(''); return next; }
    catch { setError(READ_FAILED); return null; }
  }, [ref.projectId, ref.taskId]);
  useEffect(() => {
    let stop = false; let timer = 0;
    const tick = async () => {
      const next = await load();
      if (!stop && !(next && (next.status === 'unreadable' || TASK_FINAL.has(next.status)))) timer = window.setTimeout(tick, 2000);
    };
    void tick();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [load]);
  const decide = async (decision: 'approve' | 'approve_all' | 'deny', approvalId: string) => {
    // The click carries the card that was on screen; if the task has moved on to another question, refresh instead of answering the wrong one.
    if (isDecisionStale(live.current?.approval?.id ?? null, approvalId)) { setError('That question already changed. Showing the new one.'); void load(); return; }
    setBusy(true);
    try { await decideTask(ref.projectId, ref.taskId, approvalId, decision); setError(''); }
    catch { setError(DECISION_FAILED); }
    finally { setBusy(false); void load(); }
  };
  const cancel = async () => {
    setBusy(true);
    try { setTask(await cancelTask(ref.projectId, ref.taskId)); setError(''); }
    catch { setError(CANCEL_FAILED); }
    finally { setBusy(false); }
  };
  const unreadable = task?.status === 'unreadable';
  const final = !!task && (unreadable || TASK_FINAL.has(task.status));
  const full = task && !unreadable ? (task as CodeTask) : null;
  const output = full?.assistantOutput?.text?.trim() ?? '';
  return (
    <section aria-label={`Task in ${ref.repository}`} aria-busy={!final} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-elevated p-3 text-sm">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 truncate font-medium">Task · {ref.repository}</span>
        <span role="status" data-status={task?.status ?? 'loading'} className="shrink-0 text-xs text-fg-muted">{task ? TASK_STATUS[task.status] : 'Loading…'}</span>
      </header>
      {full?.stage && !final && <p className="text-xs text-fg-muted">{full.stage}</p>}
      {full && (full.steps ?? []).length > 0 && (
        <ol aria-label="Latest steps" className="flex flex-col gap-0.5 text-xs text-fg-muted">
          {full.steps.slice(-5).map((s) => <li key={s.id} data-status={s.status} className="min-w-0 truncate">{s.title}</li>)}
        </ol>
      )}
      {output && <pre aria-label="Task output" className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs">{output.length > 1200 ? `…${output.slice(-1200)}` : output}</pre>}
      {full?.approval && full.status === 'waiting_approval' && <Approval approval={full.approval} busy={busy} onDecide={(d, id) => void decide(d, id)} />}
      {full?.error && <p role="alert" className="text-xs text-danger">{plainError(new Error(full.error), 'The task stopped with an error.')}</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {task && !final && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void cancel()}><Ban /> Cancel task</Button>}
        {task && final && task.status !== 'completed' && !unreadable && <Button size="sm" variant="secondary" disabled={disabled} onClick={onRetry}>Retry as a new task</Button>}
        {full?.branch && <span className="min-w-0 break-all text-xs text-fg-muted">Branch <code>{full.branch}</code></span>}
      </div>
    </section>
  );
}
