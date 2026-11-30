import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Plus, X } from 'lucide-react';
import { cancelResearch, fetchResearch, proposePlan, savePartialResearch, startResearch, type ResearchJob, type ResearchState } from '../../components/research/api';
import { MarkdownPreview } from '../../shared/markdown-preview';
import { deleteProjectFile } from '../../shared/api';
import type { Project } from '../../shared/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Progress } from '../components/ui/progress';
import { Textarea } from '../components/ui/textarea';
import { ScrollArea } from '../components/ui/scroll-area';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { useWorkspace } from '../data/workspace';
import { useActivePoll } from '../lib/poll';
import { plainError } from '../lib/errors';
import {
  CANCEL_FAILED, DELETE_FAILED, MAX_PLAN_QUESTIONS, PLAN_FAILED, READ_FAILED, SAVE_FAILED, UNAVAILABLE, budgetFacts, isActiveJob, jobProblem, jobProgress, jobStatus, jobTitle, progressText, resultLine, startFailure,
} from '../lib/research-model';

const BOX = 'min-h-20 max-h-60 overflow-y-auto rounded-md border border-border px-3 py-2 text-sm focus-visible:border-brand';

/** D8: deep research for one project. Shown only for an administrator with the server's deepResearch switch on (ProjectTabs asks `useProjectGate`).
 *  One job runs per project at a time. The list is read again only while a job runs and the page is open, slowing down as it goes. */
export function ResearchTab({ project, initial }: { project: Project; initial: ResearchState }) {
  const { refresh } = useWorkspace();
  const [state, setState] = useState<ResearchState>(initial);
  const [readError, setReadError] = useState('');
  const [actionError, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [question, setQuestion] = useState('');
  const [plan, setPlan] = useState<string[] | null>(null);
  const [edited, setEdited] = useState(false);
  const [stopping, setStopping] = useState<ResearchJob | null>(null);
  const [reading, setReading] = useState<ResearchJob | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const live = useRef(true);
  const saved = useRef(initial.jobs.reduce((n, j) => n + j.artifacts.length, 0));
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const publish = (next: ResearchState) => {
    setState(next);
    const count = next.jobs.reduce((n, j) => n + j.artifacts.length, 0);
    // A saved report is a file in the project: tell the Files card when one appears.
    if (count > saved.current) void refresh();
    saved.current = count;
  };
  /** One job changed (started, stopped, saved): put it first without losing a newer list that arrived meanwhile. */
  const putJob = (job: ResearchJob) => setState((prev) => ({ ...prev, jobs: [job, ...prev.jobs.filter((j) => j.id !== job.id)] }));
  const load = useCallback(async () => {
    try { const next = await fetchResearch(project.id); if (live.current) { publish(next); setReadError(''); } }
    catch { if (live.current) setReadError(READ_FAILED); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- publish only touches state and refs
  }, [project.id]);
  const running = state.jobs.some(isActiveJob);
  useActivePoll(running, load);

  const act = async (label: string, work: () => Promise<void>, fallback: (e: unknown) => string) => {
    if (busy) return;
    setBusy(label); setError('');
    try { await work(); }
    catch (e) { if (live.current) setError(fallback(e)); }
    finally { if (live.current) setBusy(''); }
  };
  const start = (withPlan: boolean) => act('start', async () => {
    const job = await startResearch(project.id, withPlan && plan ? { question, plan: edited ? 'edited' : 'proposed', subQuestions: plan.map((p) => p.trim()).filter(Boolean) } : { question, plan: 'skipped' });
    setQuestion(''); setPlan(null); setEdited(false);
    putJob(job);
  }, startFailure);
  const draftPlan = () => act('plan', async () => { setPlan(await proposePlan(project.id, question)); setEdited(false); }, (e) => plainError(e, PLAN_FAILED));
  const stop = (job: ResearchJob) => { setStopping(null); void act(`cancel:${job.id}`, async () => { putJob(await cancelResearch(project.id, job.id)); await load(); }, (e) => plainError(e, CANCEL_FAILED)); };
  const keepPartial = (job: ResearchJob) => act(`save:${job.id}`, async () => { putJob(await savePartialResearch(project.id, job.id)); await load(); }, (e) => plainError(e, SAVE_FAILED));
  const removeReport = async () => {
    const name = deleting; setDeleting(null);
    if (!name) return;
    await act(`delete:${name}`, async () => { await deleteProjectFile(project.id, name); await refresh(); await load(); }, (e) => plainError(e, DELETE_FAILED));
  };
  const fileNames = new Set((project.files || []).map((f) => f.name));
  const planEdit = (next: string[]) => { setPlan(next); setEdited(true); };
  const hasQuestion = !!question.trim();
  const canStart = hasQuestion && !busy && !running && state.available && (!plan || plan.some((p) => p.trim()));

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Card>
        <CardHeader><CardTitle>Deep research</CardTitle></CardHeader>
        <p className="text-sm text-fg-muted">Noevia plans an investigation, reads web results and this project&rsquo;s files, and saves a report with its sources. Web pages are treated as facts to read, never as orders.</p>
        <ul aria-label="Limits for one job" className="flex flex-wrap gap-1.5">{budgetFacts(state.budget).map((f) => <li key={f}><Badge variant="outline">{f}</Badge></li>)}</ul>
        {!state.available && <p role="status" className="text-sm text-fg-muted">{plainError(new Error(state.reason || ''), UNAVAILABLE)}</p>}
        {(actionError || readError) && <p role="alert" className="text-sm text-danger">{actionError || readError}</p>}
        <label className="flex flex-col gap-1 text-sm">What do you want to find out?
          <Textarea value={question} maxLength={2000} rows={3} disabled={!!busy || running} onChange={(e) => setQuestion(e.target.value)} aria-label="Research question" className={BOX} placeholder="For example: Which home backup tools work best with Unraid?" />
        </label>
        {plan && (
          <fieldset className="flex flex-col gap-2 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">The plan · {plan.length} {plan.length === 1 ? 'question' : 'questions'}</legend>
            <p className="text-xs text-fg-subtle">Noevia will answer these one by one. Change, remove or add questions first.</p>
            <ol className="flex flex-col gap-2">
              {plan.map((item, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Input value={item} maxLength={200} aria-label={`Plan question ${i + 1}`} onChange={(e) => planEdit(plan.map((p, j) => (j === i ? e.target.value : p)))} />
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove question ${i + 1}`} disabled={plan.length <= 1} onClick={() => planEdit(plan.filter((_, j) => j !== i))}><X /></Button>
                </li>
              ))}
            </ol>
            <span className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={plan.length >= MAX_PLAN_QUESTIONS} onClick={() => planEdit([...plan, ''])}><Plus /> Add a question</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => { setPlan(null); setEdited(false); }}>Discard the plan</Button>
            </span>
          </fieldset>
        )}
        <div className="flex flex-wrap gap-2">
          {!plan && <Button variant="secondary" disabled={!hasQuestion || !!busy || running || !state.available} onClick={() => void draftPlan()}>{busy === 'plan' ? 'Drafting…' : 'Draft a plan first'}</Button>}
          <Button variant="brand" disabled={!canStart} onClick={() => void start(!!plan)}>{busy === 'start' ? 'Starting…' : plan ? 'Start research' : 'Start without a plan'}</Button>
        </div>
        {running && <p role="status" className="text-xs text-fg-subtle">One research job runs per project at a time.</p>}
      </Card>

      <section aria-label="Research jobs" className="flex flex-col gap-3">
        {state.jobs.length === 0 && <p className="py-4 text-center text-sm text-fg-subtle">No research yet. Ask a question above. A finished report is saved with this project&rsquo;s files.</p>}
        {state.jobs.map((job) => {
          const active = isActiveJob(job);
          const { done, total } = jobProgress(job);
          const problem = jobProblem(job);
          return (
            <Card key={job.id} aria-busy={active} data-status={job.status}>
              <CardHeader>
                <CardTitle className="min-w-0 break-words">{jobTitle(job)}</CardTitle>
                <Badge variant={job.status === 'completed' ? 'success' : job.status === 'failed' ? 'destructive' : 'outline'}>{jobStatus(job)}</Badge>
              </CardHeader>
              {active && <>
                <Progress value={(done / total) * 100} aria-label={`${done} of ${total} questions researched`} />
                <p className="text-xs text-fg-subtle">{progressText(job)}</p>
              </>}
              {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
              {job.result && <p className="text-xs text-fg-muted">{resultLine(job)}</p>}
              {job.artifacts.length > 0 && (
                <ul aria-label="Saved report files" className="flex flex-col">
                  {job.artifacts.map((name) => (
                    <li key={name} className="flex items-center gap-2 border-t border-border py-2 text-sm first:border-t-0">
                      <FileText className="size-4 shrink-0 text-fg-subtle" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
                      {fileNames.has(name) && <Button size="sm" variant="ghost" disabled={!!busy} aria-label={`Delete ${name}`} onClick={() => setDeleting(name)}>Delete</Button>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                {job.result?.markdown && <Button size="sm" variant="secondary" onClick={() => setReading(job)}>Read the report</Button>}
                {job.canSavePartial && <Button size="sm" variant="brand" disabled={!!busy} onClick={() => void keepPartial(job)}>Save what it found so far</Button>}
                {active && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setStopping(job)}>Stop research…</Button>}
              </div>
            </Card>
          );
        })}
      </section>

      <AlertDialog open={!!stopping} onOpenChange={(o) => { if (!o) setStopping(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop this research?</AlertDialogTitle>
            <AlertDialogDescription>The job ends now. Nothing found so far is kept unless it offers to save a partial report first. You can start it again later.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep running</AlertDialogCancel>
            <AlertDialogAction onClick={() => stopping && stop(stopping)}>Stop research</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!deleting} onOpenChange={(o) => { if (!o) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting}”?</AlertDialogTitle>
            <AlertDialogDescription>The report file is deleted from this project and from storage. Chats that used it keep what they already said. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void removeReport()}>Delete report</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={!!reading} onOpenChange={(o) => { if (!o) setReading(null); }}>
        <DialogContent className="max-w-chat">
          <DialogHeader><DialogTitle className="break-words">{reading ? jobTitle(reading) : ''}</DialogTitle><DialogDescription>The saved report. Sources are named in the text.</DialogDescription></DialogHeader>
          <ScrollArea className="max-h-96"><div className="break-words pr-3 text-sm">{reading?.result?.markdown ? <MarkdownPreview text={reading.result.markdown} /> : null}</div></ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
}
