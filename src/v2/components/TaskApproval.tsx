import { ShieldQuestion } from 'lucide-react';
import { Button } from './ui/button';
import type { CodeApproval } from '../../components/code/api';
import { ACTION_LABEL, hasStandingAnswer, isNoChange } from '../lib/task-model';
import { acceptLabel, isPipelineCard, planView } from '../lib/pipeline-model';
import { AcceptSummary, AcceptWhat, ReviewVerdict } from './PipelineCards';

const PRE = 'max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs';
const hasDetails = (a: unknown) => a !== null && a !== undefined && !(typeof a === 'object' && Object.keys(a as object).length === 0);
export type Decide = (decision: 'approve' | 'approve_all' | 'deny', approvalId: string) => void;

/** The plan a planner proposes, to read before anything runs. */
function PlanApproval({ approval }: { approval: CodeApproval }) {
  const plan = planView(approval.plan) ?? planView(approval.arguments);
  if (!plan) return null;
  return (
    <div aria-label="The proposed plan" role="group" className="flex flex-col gap-1.5 text-sm">
      {plan.goal && <p><strong className="font-medium">Goal:</strong> {plan.goal}</p>}
      {plan.steps.length > 0 && <ol className="flex list-decimal flex-col gap-1 pl-5">{plan.steps.map((s, i) => <li key={i} className="break-words">{s.text}{s.doneWhen && <span className="block text-xs text-fg-subtle">Done when: {s.doneWhen}</span>}</li>)}</ol>}
      {plan.constraints.length > 0 && <><p className="font-medium">Rules to keep to</p><ul className="flex list-disc flex-col gap-0.5 pl-5">{plan.constraints.map((c, i) => <li key={i} className="break-words">{c}</li>)}</ul></>}
    </div>
  );
}

/** What the task asks permission for, with the answers classic offers: Allow once, Decline and (where it applies) Allow for this task. A finished,
 *  reviewed change and a proposed plan have their own cards. The click answers the card that is on screen, by its id. */
export function TaskApproval({ approval, busy, onDecide }: { approval: CodeApproval; busy: boolean; onDecide: Decide }) {
  const id = approval.id; // bound to the card on screen, so a click answers this card and no later one
  const label = ACTION_LABEL[approval.action] ?? 'A permission';
  const review = approval.action === 'review_change';
  const plan = approval.action === 'approve_plan';
  const noChange = review && isNoChange(approval);
  const pipeline = review && isPipelineCard(approval);
  return (
    <div role="group" aria-label={review ? 'Accept the finished change' : plan ? 'Approve the plan' : 'The task is asking permission'} className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-surface p-3 text-sm">
      <p className="flex min-w-0 items-center gap-2 font-medium"><ShieldQuestion className="size-4 shrink-0" strokeWidth={1.75} aria-hidden /><span className="min-w-0 break-words">{label}{approval.title && approval.title !== label && !review && !plan ? ` — ${approval.title}` : ''}</span></p>
      {review && !noChange && approval.review && <ReviewVerdict review={approval.review} />}
      {review && !noChange && !approval.review && !pipeline && <p className="text-fg-muted">This change has not been reviewed.</p>}
      {review && !noChange && <AcceptWhat approval={approval} />}
      {review && <AcceptSummary approval={approval} />}
      {plan && <PlanApproval approval={approval} />}
      {approval.reason && !noChange && <p className="break-words text-fg-muted">{approval.reason}</p>}
      {approval.command && <pre aria-label="Command" className={PRE}>{approval.command}</pre>}
      {approval.diff && <pre aria-label={`Changes to ${approval.diff.path}`} className={PRE}>{approval.diff.newText ?? ''}</pre>}
      {hasDetails(approval.arguments) && !noChange && (pipeline || plan
        ? <details className="text-xs"><summary className="cursor-pointer text-fg-muted">Details</summary><pre tabIndex={0} aria-label="Details" className={PRE}>{JSON.stringify(approval.arguments, null, 2)}</pre></details>
        : <pre aria-label="Details" className={PRE}>{JSON.stringify(approval.arguments, null, 2)}</pre>)}
      {noChange ? (
        <>
          <p className="text-fg-muted">The task made no changes, so there is nothing to accept. Closing ends the task.</p>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="brand" disabled={busy} onClick={() => onDecide('deny', id)}>Close</Button></div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="brand" disabled={busy} onClick={() => onDecide('approve', id)}>{review ? acceptLabel(approval) : plan ? 'Approve the plan' : 'Allow once'}</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDecide('deny', id)}>Decline</Button>
          {hasStandingAnswer(approval) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide('approve_all', id)}>Allow for this task</Button>}
        </div>
      )}
      {review && !noChange && <p className="text-xs text-fg-subtle">The reviewer&rsquo;s verdict is advice. Only your answer accepts the change, one change at a time. A card left unanswered counts as a decline.</p>}
      {!hasStandingAnswer(approval) && !review && !plan && <p className="text-xs text-fg-subtle">This kind of permission is asked every time.</p>}
    </div>
  );
}
