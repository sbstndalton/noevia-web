import { useCallback, useEffect, useRef, useState } from 'react';
import { Ban, RefreshCw } from 'lucide-react';
import { PLANNER_PREPARATION, cancelTask, decideTask, fetchCode, isUnreadableTask, startTask, type CodeAction, type CodeState, type CodeTask, type UnreadableTask } from '../../components/code/api';
import { isDecisionStale } from '../../components/code/decision-guard';
import { effectivePreparationId, offeredPreparations } from '../../shared/code-panel-copy';
import type { Project } from '../../shared/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { PipelineDetails, PipelineStrip, ReviewVerdict } from '../components/PipelineCards';
import { TaskApproval } from '../components/TaskApproval';
import { useActivePoll } from '../lib/poll';
import { ACTION_LABEL } from '../lib/task-model';
import {
  CANCEL_FAILED, DECISION_FAILED, READ_FAILED, STALE_DECISION, actionName, capabilityLine, domainList, elapsedText, harnessLabel, isActiveCode, metaLine, needsDomains, needsNetwork, networkLines, prepWords,
  resultLine, reviewDecision, startFailure, taskBadge, taskBlocked, taskNotAccepted, taskOutcome, taskProblem, taskTitle,
} from '../lib/code-tab-model';
import { plainError } from '../lib/errors';
import { shortAge } from '../data/workspace';

const BOX = 'min-h-20 max-h-60 overflow-y-auto rounded-md border border-border px-3 py-2 text-sm focus-visible:border-brand';
const SELECT = 'h-control w-full min-w-0 rounded-md border border-border bg-bg px-2 text-sm focus-visible:border-brand disabled:opacity-50';

/** One task as a card: what it is doing, who must answer, the pipeline's evidence, and what it did. The same card the chat shows, in full. */
function CodeTaskCard({ task, busy, onDecide, onStop }: { task: CodeTask | UnreadableTask; busy: string; onDecide: (task: CodeTask, d: 'approve' | 'approve_all' | 'deny', approvalId: string) => void; onStop: (task: CodeTask) => void }) {
  if (isUnreadableTask(task)) {
    return <Card data-task-id={task.id}><CardHeader><CardTitle>Task</CardTitle><Badge variant="outline">Unreadable</Badge></CardHeader><p className="text-sm text-fg-muted">This task&rsquo;s record can&rsquo;t be read, so its details can&rsquo;t be shown.</p></Card>;
  }
  const active = isActiveCode(task);
  const problem = taskProblem(task);
  const net = !active && task.result?.network ? networkLines(task.result.network) : null;
  const output = task.assistantOutput?.text?.trim();
  const steps = (task.steps ?? []).slice(-6);
  return (
    <Card aria-busy={active && !task.approval} data-status={task.status} data-task-id={task.id}>
      <CardHeader>
        <CardTitle className="min-w-0 break-words">{taskTitle(task)}</CardTitle>
        <Badge variant={task.status === 'completed' && !taskNotAccepted(task) ? 'success' : task.status === 'failed' || taskBlocked(task) ? 'destructive' : 'outline'}>{taskBadge(task)}</Badge>
      </CardHeader>
      <p className="break-words text-xs text-fg-subtle">{capabilityLine(task)}</p>
      <p className="text-xs text-fg-muted"><span role={task.status === 'waiting_approval' ? 'status' : undefined}>{taskOutcome(task)}</span> · {elapsedText(task)} · updated {shortAge(task.updatedAt)}</p>
      <PipelineStrip task={task} />
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      {task.approval && task.status === 'waiting_approval' && <TaskApproval approval={task.approval} busy={busy.startsWith('decide:')} onDecide={(d, id) => onDecide(task, d, id)} />}
      <PipelineDetails task={task} />
      {steps.length > 0 && active && <ol aria-label="Latest steps" className="flex flex-col gap-0.5 text-xs text-fg-muted">{steps.map((s) => <li key={s.id} data-status={s.status} className="min-w-0 truncate">{s.title}</li>)}</ol>}
      {task.plan && task.plan.status !== 'skipped' && task.plan.subQuestions.length > 0 && (
        <details className="text-xs"><summary className="cursor-pointer text-fg-muted">Plan it reported</summary>
          <ul className="flex list-disc flex-col gap-0.5 pt-1 pl-4">{task.plan.subQuestions.map((p, i) => <li key={i} className="break-words">{p}</li>)}</ul>
          {task.plan.truncated && <p className="pt-1 text-fg-subtle">Some of the plan text was shortened.</p>}
        </details>
      )}
      {output && (active
        ? <pre aria-label="What the assistant said" tabIndex={0} className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs">{output.length > 2000 ? `…${output.slice(-2000)}` : output}</pre>
        : <details className="text-xs"><summary className="cursor-pointer text-fg-muted">{task.assistantOutput?.truncated ? 'What the assistant said (shortened)' : 'What the assistant said'}</summary>
            <pre aria-label="What the assistant said" tabIndex={0} className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs">{output}</pre></details>)}
      {!active && task.result && <p className="text-xs text-fg-muted">{resultLine(task)}</p>}
      {net && (net.none ? <p className="text-xs text-fg-muted">Network: nothing was requested.</p> : <>
        {net.reached && <p className="break-words text-xs text-fg-muted">Reached {net.reached}</p>}
        {net.refused && <p className="break-words text-xs text-danger">Refused {net.refused}. A task reaches only the sites it names; add one to the next task if it is needed.</p>}
      </>)}
      {!active && task.review && <section aria-label="What the reviewer found" className="flex flex-col gap-1"><ReviewVerdict review={task.review} />{reviewDecision(task) && <p className="text-xs text-fg-muted">{reviewDecision(task)}</p>}</section>}
      {!active && task.meta && (
        <>
          {metaLine(task.meta) && <p className="text-xs text-fg-subtle">{metaLine(task.meta)}</p>}
          {task.meta.limitations.length > 0 && <details className="text-xs"><summary className="cursor-pointer text-fg-subtle">What this assistant did not report ({task.meta.limitations.length})</summary><ul className="flex list-disc flex-col gap-0.5 pt-1 pl-4">{task.meta.limitations.map((l) => <li key={l} className="break-words">{l}</li>)}</ul></details>}
        </>
      )}
      {active && <div className="flex"><Button size="sm" variant="secondary" disabled={!!busy} onClick={() => onStop(task)}><Ban /> Stop this task…</Button></div>}
    </Card>
  );
}

/** D9 / H3: the project's Code tab: start a coding task in a registered repository, follow it, answer its permission questions, read the plan, the audit,
 *  the evidence and the reviewer's findings, and accept or decline the finished change. Shown only to an administrator with the server's codeHarness
 *  switch on (ProjectTabs asks `useProjectGate`). One task runs per project at a time. */
export function CodeTab({ project, initial }: { project: Project; initial: CodeState }) {
  const [state, setState] = useState<CodeState>(initial);
  const [readError, setReadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState('');
  const [prompt, setPrompt] = useState('');
  const [repository, setRepository] = useState(initial.repositories[0]?.id ?? '');
  const [capabilities, setCapabilities] = useState<CodeAction[]>(initial.defaultCapabilities ?? []);
  const [domains, setDomains] = useState('');
  const [harness, setHarness] = useState(initial.harnesses[0]?.id ?? '');
  const [preparation, setPreparation] = useState('direct');
  const [reviewPlan, setReviewPlan] = useState(true);
  const [stopping, setStopping] = useState<CodeTask | null>(null);
  const live = useRef(true);
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    try { const next = await fetchCode(project.id); if (live.current) { setState(next); setReadError(''); } }
    catch { if (live.current) setReadError(READ_FAILED); }
  }, [project.id]);
  const running = state.tasks.some(isActiveCode);
  const waiting = state.tasks.some((t) => t.status === 'waiting_approval');
  useActivePoll(running, load, waiting);

  const act = async (label: string, work: () => Promise<unknown>, fallback: (e: unknown) => string, after?: () => void) => {
    if (busy) return;
    setBusy(label); setActionError('');
    try { await work(); if (live.current) { after?.(); await load(); } }
    catch (e) { if (live.current) { if ((e as { status?: number }).status === 409) await load(); setActionError(fallback(e)); } }
    finally { if (live.current) setBusy(''); }
  };
  const online = state.network === true;
  const offered = offeredPreparations(state.promptPreparation);
  const prep = effectivePreparationId(offered, preparation);
  const noRepositories = state.repositories.length === 0;
  const toggle = (a: CodeAction) => setCapabilities((list) => (list.includes(a) ? list.filter((x) => x !== a) : [...list, a]));
  const decide = (task: CodeTask, decision: 'approve' | 'approve_all' | 'deny', approvalId: string) => {
    // The click carries the card that was on screen; if the task has moved on to another question, refresh instead of answering the wrong one.
    const current = latest.current.tasks.find((t) => t.id === task.id)?.approval?.id;
    if (isDecisionStale(current, approvalId)) { setActionError(STALE_DECISION); void load(); return; }
    void act(`decide:${task.id}`, () => decideTask(project.id, task.id, approvalId, decision), () => DECISION_FAILED);
  };
  const start = () => act('start', () => startTask(project.id, {
    repository, prompt, capabilities: capabilities.filter((a) => online || !needsNetwork(a)), harness, promptPreparation: prep,
    ...(prep === PLANNER_PREPARATION && reviewPlan ? { approvePlan: true } : {}), domains: domainList(domains),
  }), startFailure, () => setPrompt(''));
  const stop = (task: CodeTask) => { setStopping(null); void act(`cancel:${task.id}`, () => cancelTask(project.id, task.id), (e) => plainError(e, CANCEL_FAILED)); };
  const error = actionError || readError;
  const waitingCount = state.tasks.filter((t) => t.status === 'waiting_approval').length;
  const activeCount = state.tasks.filter(isActiveCode).length;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Card>
        <CardHeader><CardTitle>Code</CardTitle></CardHeader>
        <p className="text-sm text-fg-muted">A coding assistant works on its own copy of a repository, on a branch of its own. Every edit, command, install, delete and push stops here for your answer first, with the details in full.</p>
        {noRepositories && <p role="status" className="text-sm text-fg-muted">No repository is registered on this server. An administrator adds them in the server configuration. <span className="text-xs text-fg-subtle">Technical name: <code>CODE_REPOS</code></span></p>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <label className="flex min-w-0 flex-col gap-1 text-sm">Repository
          <select value={repository} disabled={noRepositories || running || !!busy} onChange={(e) => setRepository(e.target.value)} aria-label="Repository" className={SELECT}>
            {state.repositories.map((r) => <option key={r.id} value={r.id}>{r.id}</option>)}
          </select>
        </label>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {state.harnesses.length > 1
            ? <label className="flex min-w-0 flex-col gap-1 text-sm">Coding assistant
                <select value={harness} disabled={running || !!busy} onChange={(e) => setHarness(e.target.value)} aria-label="Coding assistant" className={SELECT}>{state.harnesses.map((h) => <option key={h.id} value={h.id}>{harnessLabel(h)}</option>)}</select>
              </label>
            : <p className="text-sm"><span className="text-fg-subtle">Coding assistant: </span>{state.harnesses[0] ? harnessLabel(state.harnesses[0]) : 'None set up on this server'}</p>}
          {offered.length > 0 && (
            <div className="flex min-w-0 flex-col gap-1 text-sm">
              <label className="flex min-w-0 flex-col gap-1">How it prepares
                <select value={prep} disabled={running || !!busy} onChange={(e) => setPreparation(e.target.value)} aria-label="How it prepares" className={SELECT}>{offered.map((m) => <option key={m.id} value={m.id}>{prepWords(m).label}</option>)}</select>
              </label>
              <p className="text-xs text-fg-subtle">{prepWords(state.promptPreparation.find((m) => m.id === prep)).reason}</p>
              {prep === PLANNER_PREPARATION && (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reviewPlan} disabled={running || !!busy} onChange={(e) => setReviewPlan(e.target.checked)} className="size-4 accent-brand" /> Let me read the plan before it runs</label>
              )}
            </div>
          )}
        </div>
        <p className={state.sandboxed ? 'text-xs text-fg-subtle' : 'text-xs text-danger'}>
          {state.sandboxed ? (online ? 'It runs in a sandbox: no passwords or keys, and no network except the sites listed below.' : 'It runs in a sandbox: no passwords or keys, and no network at all.') : 'This server runs the coding assistant beside Noevia itself instead of in a sandbox. An administrator should move it into the code sandbox.'}
          {!state.sandboxed && <> <span className="text-fg-subtle">Technical name: <code>CODE_HARNESS_ENDPOINT</code></span></>}
        </p>
        <label className="flex flex-col gap-1 text-sm">What should it do?
          <Textarea value={prompt} maxLength={8000} rows={3} disabled={noRepositories || running || !!busy} onChange={(e) => setPrompt(e.target.value)} aria-label="What the task should do" className={BOX} placeholder="Describe the task as you would to a colleague who has the repository open." />
        </label>
        <fieldset className="flex flex-col gap-1.5 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-medium">What this task may do</legend>
          <p className="text-xs text-fg-subtle">Anything left off is refused outright, without asking you. Anything on still stops for your answer.</p>
          <div className="grid gap-1 sm:grid-cols-2">
            {state.capabilities.map((a) => {
              const unavailable = !online && needsNetwork(a);
              return (
                <label key={a} className={`flex min-w-0 items-center gap-2 text-sm ${unavailable ? 'text-fg-subtle' : ''}`}>
                  <input type="checkbox" className="size-4 accent-brand" checked={!unavailable && capabilities.includes(a)} disabled={unavailable || running || !!busy} onChange={() => toggle(a)} />
                  <span className="min-w-0 break-words">{ACTION_LABEL[a] ?? actionName(a)}</span>
                </label>
              );
            })}
          </div>
          {!online && <p className="text-xs text-fg-subtle">{state.networkState === 'unavailable'
            ? 'The network proxy is not answering right now, so reaching the network and installing things are unavailable. This is usually a restart. Until it is back, a task works offline with what the repository already has.'
            : 'Reaching the network and installing things need a network proxy, which this server does not run, so a task here works offline with what the repository already has.'}</p>}
        </fieldset>
        {needsDomains(state, capabilities) && (
          <label className="flex flex-col gap-1 text-sm">Sites it may reach
            <Input value={domains} disabled={running || !!busy} onChange={(e) => setDomains(e.target.value)} placeholder="registry.npmjs.org, pypi.org" aria-label="Sites it may reach" />
            <span className="text-xs text-fg-subtle">Separate them with commas. Everything else is blocked by the network proxy.</span>
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="brand" disabled={!prompt.trim() || !repository || running || !!busy} onClick={() => void start()}>{busy === 'start' ? 'Starting…' : 'Start task'}</Button>
        </div>
        {running && <p role="status" className="text-xs text-fg-subtle">One task runs per project at a time.</p>}
      </Card>

      <section aria-label="Coding tasks" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-medium">Tasks</h2>
            <p role="status" className="text-xs text-fg-subtle">{waitingCount > 0 ? `${waitingCount} waiting for your decision` : activeCount > 0 ? `${activeCount} in progress` : `${state.tasks.length} ${state.tasks.length === 1 ? 'task' : 'tasks'} saved`}{state.tasks.some((t) => t.status === 'failed' || t.status === 'interrupted') ? ' · Some need a look' : ''}</p>
          </div>
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void load()}><RefreshCw /> Refresh</Button>
        </div>
        {state.tasks.length === 0 && <p className="py-4 text-center text-sm text-fg-subtle">No tasks yet. Describe one above. Its branch stays in the repository when it finishes.</p>}
        {state.tasks.map((t) => <CodeTaskCard key={t.id} task={t} busy={busy} onDecide={decide} onStop={setStopping} />)}
      </section>

      <AlertDialog open={!!stopping} onOpenChange={(o) => { if (!o) setStopping(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop this task?</AlertDialogTitle>
            <AlertDialogDescription>The assistant stops now. Work it already saved on its branch stays in the repository, but anything it was doing is left unfinished, and a question waiting for your answer is refused.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it running</AlertDialogCancel>
            <AlertDialogAction onClick={() => stopping && stop(stopping)}>Stop task</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
