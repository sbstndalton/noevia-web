import type { CodeApproval, CodeReview, CodeTask, PipelineCheckStatus, PipelineEvidence, PipelineTests } from '../../components/code/api';
import { cn } from '../lib/utils';
import {
  CHECK_STATUS, STAGE_STATE, acceptSentence, changedFileCount, checkName, severityWord, shortHash, shortSha, stageStrip, testsLine, verdictLine, withheldText, isPipelineCard, planView,
} from '../lib/pipeline-model';
import { plainError } from '../lib/errors';

// Pipeline tasks (C27, D9): the stage strip, the evidence for a revision and the sections behind it, the reviewer's findings and what accepting will do.
// Everything the server sends is put in as text. The test output especially is what a command printed, so it only ever goes into a text node.

const PRE = 'max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-bg p-2 font-mono text-xs';
const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="flex min-w-0 flex-col sm:flex-row sm:gap-2"><dt className="shrink-0 text-fg-subtle sm:w-28">{label}</dt><dd className="min-w-0 break-words">{children}</dd></div>;
const Sha = ({ value }: { value: string | null | undefined }) => <code title={value || undefined}>{shortSha(value)}</code>;
const Pass = ({ ok, children }: { ok: boolean | null; children: React.ReactNode }) => <strong className={cn('font-medium', ok === true && 'text-success', ok === false && 'text-danger')}>{children}</strong>;

/** The stages of a planned and audited task, in order, with how long each took. Nothing for any other task. */
export function PipelineStrip({ task }: { task: CodeTask }) {
  const stages = stageStrip(task);
  if (!stages) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <ol aria-label="Stages of this task" className="flex flex-wrap gap-1.5 text-xs">
        {stages.map((s) => (
          <li key={s.stage} aria-current={s.state === 'current' ? 'step' : undefined} data-state={s.state}
            className={cn('flex items-center gap-1 rounded-full border px-2 py-0.5', s.state === 'current' ? 'border-brand text-fg' : s.state === 'done' ? 'border-border text-fg-muted' : 'border-border text-fg-subtle', s.stage === 'blocked' && 'border-danger text-danger')}>
            <span>{s.name}</span><span className="sr-only">, {STAGE_STATE[s.state]}</span>
            {s.time && <span className="text-fg-subtle">{s.time}</span>}
          </li>
        ))}
      </ol>
      {task.revision && <p className="text-xs text-fg-subtle"><span aria-hidden>r{task.revision.n}</span><span className="sr-only">Revision {task.revision.n}</span></p>}
    </div>
  );
}

function TestsFact({ tests }: { tests: PipelineTests | null | undefined }) {
  const t = testsLine(tests);
  return <><Pass ok={t.passed}>{t.verdict}</Pass>{t.detail ? ` · ${t.detail}` : ''}</>;
}

function TestOutput({ tests }: { tests: PipelineTests }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-fg-muted">Test output</summary>
      {tests.truncated && <p className="py-1 text-fg-subtle">Only the last part of the output is kept.</p>}
      {tests.tail ? <pre tabIndex={0} aria-label="Test output" className={PRE}>{tests.tail}</pre> : <p className="py-1 text-fg-subtle">No output.</p>}
    </details>
  );
}

function Checks({ checks }: { checks: { name: string; status: PipelineCheckStatus; detail?: string }[] }) {
  return (
    <ul aria-label="Completeness checks" className="flex flex-col gap-0.5 text-xs">
      {checks.map((c) => (
        <li key={c.name} className="min-w-0 break-words"><Pass ok={c.status === 'pass' ? true : c.status === 'fail' ? false : null}>{CHECK_STATUS[c.status] ?? c.status}</Pass> {checkName(c.name)}{c.detail ? <span className="text-fg-subtle"> — {plainError(new Error(c.detail), '')}</span> : null}</li>
      ))}
    </ul>
  );
}

function EvidenceFacts({ evidence }: { evidence: PipelineEvidence }) {
  const r = evidence.review;
  return (
    <dl className="flex flex-col gap-1 text-xs">
      <Fact label="Latest commit"><Sha value={evidence.headSha} /></Fact>
      <Fact label="Started from"><Sha value={evidence.baseSha} /></Fact>
      <Fact label="Plan"><code title={evidence.planHash || undefined}>{shortHash(evidence.planHash)}</code></Fact>
      <Fact label="Tests"><TestsFact tests={evidence.tests} /></Fact>
      <Fact label="Review">{r ? verdictLine(r.verdict, r.summary) : 'Not reviewed yet.'}</Fact>
    </dl>
  );
}

/** The evidence for the current revision and the sections behind it: the planner's plan, the auditor's report and earlier revisions. */
export function PipelineDetails({ task }: { task: CodeTask }) {
  const pipeline = task.pipeline;
  if (!pipeline) return null;
  const n = task.revision?.n ?? (pipeline.evidence.length ? Math.max(...pipeline.evidence.map((e) => e.revision)) : 1);
  const evidence = pipeline.evidence.find((e) => e.revision === n);
  const earlier = pipeline.evidence.filter((e) => e.revision < n).sort((a, b) => b.revision - a.revision);
  const audit = pipeline.audit;
  const plan = planView(pipeline.plan?.plan);
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm">
      <section aria-label={`Evidence for revision ${n}`} className="flex flex-col gap-1.5 rounded-md border border-border p-2.5">
        <h4 className="text-xs font-medium">Evidence for revision r{n}</h4>
        {evidence ? <>
          <EvidenceFacts evidence={evidence} />
          {evidence.tests && <TestOutput tests={evidence.tests} />}
          {audit && audit.revision === n && <><h5 className="pt-1 text-xs font-medium">Completeness checks</h5><Checks checks={audit.checks} /></>}
        </> : <p className="text-xs text-fg-subtle">No evidence has been recorded for this revision yet.</p>}
      </section>
      {plan && (
        <details className="rounded-md border border-border p-2.5 text-xs">
          <summary className="cursor-pointer font-medium">The plan</summary>
          <div className="flex flex-col gap-1.5 pt-1.5">
            {plan.goal && <p><strong className="font-medium">Goal:</strong> {plan.goal}</p>}
            {plan.steps.length > 0 && <ol className="flex list-decimal flex-col gap-1 pl-4">{plan.steps.map((s, i) => <li key={i}>{s.text}{s.doneWhen && <span className="block text-fg-subtle">Done when: {s.doneWhen}</span>}</li>)}</ol>}
            {plan.constraints.length > 0 && <><h5 className="font-medium">Rules to keep to</h5><ul className="flex list-disc flex-col gap-0.5 pl-4">{plan.constraints.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
          </div>
        </details>
      )}
      <details className="rounded-md border border-border p-2.5 text-xs">
        <summary className="cursor-pointer font-medium">The audit</summary>
        <div className="flex flex-col gap-1.5 pt-1.5">
          {audit ? <>
            <p><Pass ok={audit.overall === 'complete'}>{audit.overall === 'complete' ? 'Complete' : 'Incomplete'}</Pass> · revision r{audit.revision} · <Sha value={audit.headSha} /></p>
            {audit.writeUp?.summary && <p className="break-words">{audit.writeUp.summary}</p>}
            <Checks checks={audit.checks} />
            {!!audit.writeUp?.gaps?.length && <><h5 className="font-medium">What is missing</h5><ul className="flex list-disc flex-col gap-0.5 pl-4">{audit.writeUp.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></>}
            {!!audit.writeUp?.evidence?.length && <><h5 className="font-medium">What it looked at</h5><ul className="flex list-disc flex-col gap-0.5 pl-4">{audit.writeUp.evidence.map((e, i) => <li key={i} className="break-words"><code>{e.source}</code>: {e.note}</li>)}</ul></>}
          </> : <p className="text-fg-subtle">No audit report yet.</p>}
        </div>
      </details>
      {earlier.length > 0 && (
        <details className="rounded-md border border-border p-2.5 text-xs">
          <summary className="cursor-pointer font-medium">Earlier revisions ({earlier.length})</summary>
          <div className="flex flex-col gap-2 pt-1.5">
            {earlier.map((e) => <section key={e.revision} aria-label={`Revision ${e.revision}`} className="flex flex-col gap-1"><h5 className="font-medium">Revision r{e.revision}</h5><EvidenceFacts evidence={e} />{e.tests && <TestOutput tests={e.tests} />}</section>)}
          </div>
        </details>
      )}
    </div>
  );
}

/** The reviewer's verdict with each finding, or why there is none. It is advice: only the person's answer accepts a change. */
export function ReviewVerdict({ review }: { review: CodeReview }) {
  if (review.status !== 'completed') {
    return <p className="text-sm text-fg-muted">{review.reason ? `Not reviewed: ${plainError(new Error(review.reason), 'the review did not run.')}` : 'This change has not been reviewed.'}</p>;
  }
  const findings = review.findings || [];
  return (
    <>
      <p className={cn('text-sm', review.verdict === 'approve' ? 'text-success' : 'text-warning')}>{verdictLine(review.verdict, review.summary)}</p>
      {findings.length > 0 && (
        <ul aria-label="What the reviewer found" className="flex flex-col gap-1 text-xs">
          {findings.map((f, i) => <li key={i} className="min-w-0 break-words"><strong className="font-medium">{severityWord(f.severity)}</strong>{f.file ? <> · <code>{f.file}</code></> : null}: {f.message}</li>)}
        </ul>
      )}
    </>
  );
}

/** What a planned and audited task's accept card adds: the verdict, the audit and the evidence. Nothing for any other card. */
export function AcceptSummary({ approval }: { approval: CodeApproval }) {
  const { verdict, audit, evidence } = approval;
  if (!verdict && !audit && !evidence) return null;
  return (
    <dl className="flex flex-col gap-1.5 text-xs">
      {verdict && !approval.review && <Fact label="Review">{verdictLine(verdict.verdict, verdict.summary)}{typeof verdict.findings === 'number' && verdict.findings > 0 ? ` · ${verdict.findings} ${verdict.findings === 1 ? 'finding' : 'findings'}` : ''}</Fact>}
      {audit && <Fact label="Audit"><Pass ok={audit.overall === 'complete'}>{audit.overall === 'complete' ? 'Complete' : 'Incomplete'}</Pass>{audit.writeUp?.summary ? ` — ${audit.writeUp.summary}` : ''}<Checks checks={audit.checks} /></Fact>}
      {evidence && <Fact label="Evidence">r{evidence.revision} · <Sha value={evidence.headSha} /> · <TestsFact tests={evidence.tests} /></Fact>}
    </dl>
  );
}

/** What accepting will do, in words, with the branch, the reviewed commit and (when there is one) why merging is not offered. */
export function AcceptWhat({ approval }: { approval: CodeApproval }) {
  if (!isPipelineCard(approval)) return null;
  const args = (approval.arguments && typeof approval.arguments === 'object' ? approval.arguments : {}) as { branch?: string; baseSha?: string; headSha?: string };
  const files = changedFileCount(approval);
  const failing = (approval.audit?.checks || []).filter((c) => c.status !== 'pass');
  const withheld = approval.mergeWithheld;
  return (
    <>
      <p className="text-sm">{acceptSentence(approval)}</p>
      <dl className="flex flex-col gap-1 text-xs">
        <Fact label="Branch"><code>{args.branch || '—'}</code>{approval.merge ? <> → <code>{approval.merge.into}</code></> : null}</Fact>
        <Fact label="Reviewed commit"><Sha value={args.headSha} /></Fact>
        <Fact label="Started from"><Sha value={args.baseSha} /></Fact>
        {files > 0 && <Fact label="Changed files">{files}</Fact>}
      </dl>
      {withheld && (
        <div role="group" aria-label="Why merging is not offered" className="flex flex-col gap-1 rounded-sm border border-border p-2 text-xs">
          <p className="font-medium">Why merging is not offered</p>
          {withheld.code === 'audit_incomplete' && failing.length > 0
            ? <ul className="flex flex-col gap-0.5">{failing.map((c) => <li key={c.name}>{checkName(c.name)}: {(CHECK_STATUS[c.status] ?? c.status).toLowerCase()}</li>)}</ul>
            : <p>{withheldText(withheld)}</p>}
        </div>
      )}
    </>
  );
}

