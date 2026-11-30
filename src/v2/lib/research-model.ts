// D8: deep research for one project. Pure wording and rules (no React), so tests/client/v2-project-research.test.cjs loads it directly.
// Every failure is a fixed sentence; the server's own words are shown only when plainError says they read like a sentence for a person.
import type { ResearchJob } from '../../components/research/api';
import { plainError } from './errors';

export const ACTIVE_JOB = new Set<ResearchJob['status']>(['queued', 'running']);
export const isActiveJob = (job: Pick<ResearchJob, 'status'>): boolean => ACTIVE_JOB.has(job.status);

const STATUS: Record<ResearchJob['status'], string> = {
  queued: 'Waiting to start', running: 'Researching', completed: 'Report saved', failed: 'Stopped with a problem', cancelled: 'Stopped by you', interrupted: 'Interrupted',
};
export function jobStatus(job: ResearchJob): string {
  return job.status === 'completed' && job.result?.partial ? 'Partial report saved' : STATUS[job.status];
}

export const jobTitle = (job: ResearchJob): string => job.result?.question || job.plan?.question || 'Research';

/** How far along a running job is, in questions. */
export function jobProgress(job: ResearchJob): { done: number; total: number } {
  const total = Math.max(1, job.plan?.subQuestions.length || job.result?.questions || 1);
  const done = Math.min(total, job.checkpoint?.step || job.result?.sections || 0);
  return { done, total };
}
export const progressText = (job: ResearchJob): string => {
  const { done, total } = jobProgress(job);
  return job.status === 'queued' ? 'Waiting for its turn.' : `Question ${Math.min(total, done + 1)} of ${total}.`;
};

/** What a finished report is made of, in words. */
export function resultLine(job: ResearchJob): string {
  const r = job.result;
  if (!r) return '';
  const bits = [
    `${r.sections} of ${r.questions} questions answered`,
    `${r.webCalls} web ${r.webCalls === 1 ? 'search' : 'searches'}`,
    `${r.citations} ${r.citations === 1 ? 'source cited' : 'sources cited'}, ${Math.round(r.citationValidity * 100)}% checked`,
  ];
  if (r.claims && (r.claims.dropped > 0 || r.claims.flagged > 0)) bits.push(`${r.claims.dropped} unsupported ${r.claims.dropped === 1 ? 'claim' : 'claims'} left out, ${r.claims.flagged} marked for checking`);
  return `${bits.join(' · ')}.`;
}

export const budgetFacts = (b: { maxWebCalls: number; maxMs: number; resultsPerQuery: number }): string[] => [
  `${b.maxWebCalls} web searches`, `${Math.max(1, Math.round(b.maxMs / 60000))} minutes at most`, `${b.resultsPerQuery} sources per question`,
];

export const MAX_PLAN_QUESTIONS = 7;

export const READ_FAILED = 'Could not refresh the research. What you see may be out of date.';
export const CANCEL_FAILED = 'Could not stop the research. Try again.';
export const SAVE_FAILED = 'Could not save the partial report. Try again.';
export const PLAN_FAILED = 'Could not draft a plan. You can start without one, or try again.';
export const DELETE_FAILED = 'Could not delete that report. Try again.';
export const UNAVAILABLE = 'Research cannot start right now.';

/** Why research did not start, as a fixed sentence (the server's own text is only used when it already reads as plain words). */
export function startFailure(err: unknown): string {
  const status = (err as { status?: number } | null)?.status;
  if (status === 403) return 'Only an administrator can run research.';
  if (status === 409) return 'A research job is already running for this project. Wait for it to finish, or stop it first.';
  if (status === 401) return 'You were signed out, so the research did not start. Sign in and try again.';
  return plainError(err, 'The research did not start. Nothing was changed. Try again.');
}

/** A job's own error line, only when it reads as words for a person. */
export const jobProblem = (job: ResearchJob): string => (job.error ? plainError(new Error(job.error), job.status === 'interrupted' ? 'The server restarted while this was running.' : 'The research stopped before it finished.') : '');
