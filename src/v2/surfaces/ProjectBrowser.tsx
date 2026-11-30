import { useCallback, useEffect, useRef, useState } from 'react';
import { Ban, ShieldQuestion } from 'lucide-react';
import { cancelBrowserTask, decideBrowserTask, fetchBrowser, isUnreadableBrowserTask, startBrowserTask, type BrowserApproval, type BrowserState, type BrowserTask } from '../../components/browser/api';
import { isDecisionStale } from '../../components/code/decision-guard';
import type { Project } from '../../shared/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { useActivePoll } from '../lib/poll';
import { plainError } from '../lib/errors';
import {
  CANCEL_FAILED, DECISION_FAILED, READ_FAILED, STALE_DECISION, TASK_STATUS, UNREADABLE, actionWords, egressOf, isActiveTask, parseDomains, startFailure, taskProblem, taskTitle,
} from '../lib/browser-model';

const PRE = 'max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs';

/** The gate, drawn from the same card data classic draws: where it happens, the element as it is, the text that would be typed (the server masks it),
 *  the page's picture. Only Allow once and Decline: every action is asked again, so there is no standing answer. */
function ApprovalCard({ approval, busy, onDecide }: { approval: BrowserApproval; busy: boolean; onDecide: (d: 'approve' | 'deny', approvalId: string) => void }) {
  const id = approval.id; // bound to the card on screen, so a click answers this card and no later one
  return (
    <div role="group" aria-label="The browser is asking permission" className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-surface p-3 text-sm">
      <p className="flex min-w-0 items-center gap-2 font-medium"><ShieldQuestion className="size-4 shrink-0" strokeWidth={1.75} aria-hidden /><span className="min-w-0 break-words">{actionWords(approval.action)}{approval.origin ? ` — ${approval.origin}` : ''}</span></p>
      {approval.reason && <p className="break-words text-fg-muted">{plainError(new Error(approval.reason), 'The browser wants to do this next.')}</p>}
      {approval.element?.text && <><span className="text-xs text-fg-subtle">What it would act on</span><pre aria-label="What it would act on" className={PRE}>{approval.element.text}</pre></>}
      {approval.typed !== null && approval.typed !== undefined && <><span className="text-xs text-fg-subtle">Text it would type</span><pre aria-label="Text it would type" className={PRE}>{approval.typed}</pre></>}
      {approval.url && <><span className="text-xs text-fg-subtle">Address it would go to</span><pre aria-label="Address it would go to" className={PRE}>{approval.url}</pre></>}
      {approval.file && <p className="break-all text-xs text-fg-muted">File: {approval.file}</p>}
      {approval.screenshotOmitted
        ? <p className="text-xs text-fg-subtle">No picture of the page was kept for this step.</p>
        : approval.screenshot && <img alt="The page at the moment of this step" src={`data:image/png;base64,${approval.screenshot}`} className="max-h-64 w-full rounded-sm border border-border object-contain object-top" />}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="brand" disabled={busy} onClick={() => onDecide('approve', id)}>Allow once</Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDecide('deny', id)}>Decline</Button>
      </div>
      <p className="text-xs text-fg-subtle">Every step like this is asked again. Declining stops only this step.</p>
    </div>
  );
}

/** D10: browser tasks for one project. Shown only for an administrator with the server's browserExecutor switch on (ProjectTabs asks `useProjectGate`).
 *  A task opens one isolated browser limited to the domains typed here; anything it sends, submits or leaves the site for stops for an answer. */
export function BrowserTab({ project, initial }: { project: Project; initial: BrowserState }) {
  const [state, setState] = useState<BrowserState>(initial);
  const [readError, setReadError] = useState('');
  const [actionError, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [domains, setDomains] = useState('');
  const [stopping, setStopping] = useState<string | null>(null);
  const live = useRef(true);
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    try { const next = await fetchBrowser(project.id); if (live.current) { setState(next); setReadError(''); } }
    catch { if (live.current) setReadError(READ_FAILED); }
  }, [project.id]);
  const running = state.tasks.some(isActiveTask);
  const waiting = state.tasks.some((t) => t.status === 'waiting_approval');
  useActivePoll(running, load, waiting);

  const act = async (label: string, work: () => Promise<unknown>, fallback: (e: unknown) => string, after?: () => void) => {
    if (busy) return;
    setBusy(label); setError('');
    try { await work(); if (live.current) { after?.(); await load(); } }
    catch (e) { if (live.current) { if ((e as { status?: number }).status === 409) await load(); setError(fallback(e)); } }
    finally { if (live.current) setBusy(''); }
  };
  const decide = (task: BrowserTask, decision: 'approve' | 'deny', approvalId: string) => {
    // The click carries the card that was on screen; if the task has moved on to another question, refresh instead of answering the wrong one.
    const current = latest.current.tasks.find((t) => t.id === task.id)?.approval?.id;
    if (isDecisionStale(current, approvalId)) { setError(STALE_DECISION); void load(); return; }
    void act(`decide:${task.id}`, () => decideBrowserTask(project.id, task.id, approvalId, decision), () => DECISION_FAILED);
  };
  const egress = egressOf(state);
  const list = parseDomains(domains);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Card>
        <CardHeader><CardTitle>Browser</CardTitle></CardHeader>
        <p className="text-sm text-fg-muted">Opens a private web browser that can only reach the sites you list. Anything it sends, submits or leaves the site for stops here and waits for your answer.</p>
        {!egress.ready && (
          <div role="status" className="flex flex-col gap-1 text-sm text-danger">
            <p>{egress.text}</p>
            {egress.technical && <p className="text-xs text-fg-subtle">Technical name: <code>{egress.technical}</code></p>}
            {egress.advice && <p data-note="egress-still-down" className="text-xs text-fg-subtle">{egress.advice}</p>}
          </div>
        )}
        {(actionError || readError) && <p role="alert" className="text-sm text-danger">{actionError || readError}</p>}
        <label className="flex flex-col gap-1 text-sm">Sites it may reach
          <Input value={domains} disabled={running || !!busy} onChange={(e) => setDomains(e.target.value)} placeholder="shop.example.com, docs.example.com" aria-label="Sites it may reach" />
        </label>
        <p className="text-xs text-fg-subtle">Separate them with commas. Everything else is blocked by the network proxy, not just discouraged.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="brand" disabled={!egress.ready || list.length === 0 || running || !!busy} onClick={() => void act('start', () => startBrowserTask(project.id, list), startFailure, () => setDomains(''))}>{busy === 'start' ? 'Opening…' : 'Open a browser task'}</Button>
        </div>
        {running && <p role="status" className="text-xs text-fg-subtle">One browser task runs per project at a time.</p>}
      </Card>

      <section aria-label="Browser tasks" className="flex flex-col gap-3">
        {state.tasks.length === 0 && <p className="py-4 text-center text-sm text-fg-subtle">No browser tasks yet. Open one above. It keeps one private browser until it finishes, is stopped or runs out of time.</p>}
        {state.tasks.map((task) => {
          if (isUnreadableBrowserTask(task)) {
            return <Card key={task.id} data-task-id={task.id}><CardHeader><CardTitle>Task</CardTitle><Badge variant="outline">Unreadable</Badge></CardHeader><p className="text-sm text-fg-muted">{UNREADABLE}</p></Card>;
          }
          const active = isActiveTask(task);
          const problem = taskProblem(task);
          return (
            <Card key={task.id} aria-busy={active && !task.approval} data-status={task.status}>
              <CardHeader>
                <CardTitle className="min-w-0 break-words">{taskTitle(task)}</CardTitle>
                <Badge variant={task.status === 'completed' ? 'success' : task.status === 'failed' ? 'destructive' : 'outline'}>{TASK_STATUS[task.status]}</Badge>
              </CardHeader>
              {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
              {task.approval && <ApprovalCard approval={task.approval} busy={busy.startsWith('decide:')} onDecide={(d, id) => decide(task, d, id)} />}
              {active && <div className="flex"><Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setStopping(task.id)}><Ban /> Stop this task…</Button></div>}
            </Card>
          );
        })}
      </section>

      <AlertDialog open={!!stopping} onOpenChange={(o) => { if (!o) setStopping(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop this browser task?</AlertDialogTitle>
            <AlertDialogDescription>The browser closes right away. Anything it was in the middle of is left as it was, and a step still waiting for your answer is refused, not carried out.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it open</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const id = stopping; setStopping(null); if (id) void act(`cancel:${id}`, () => cancelBrowserTask(project.id, id), (e) => plainError(e, CANCEL_FAILED)); }}>Stop task</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
