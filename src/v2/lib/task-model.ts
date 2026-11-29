import type { CodeApproval, CodeAction, CodeTask } from '../../components/code/api';

// C27: a coding task started from a chat ("Task" mode). Plain wording for the card; pure so it is tested without a page.

export const TASK_STATUS: Record<CodeTask['status'] | 'unreadable', string> = {
  unreadable: 'Record unreadable', queued: 'Queued', running: 'Running', waiting_approval: 'Waiting for your approval',
  completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled', interrupted: 'Interrupted',
};

/** What each kind of permission the task asks for means, in the words classic's approval card uses. */
export const ACTION_LABEL: Record<CodeAction, string> = {
  read_repository: 'Read the repository', edit_file: 'Edit files', execute_command: 'Run commands',
  install_dependency: 'Install dependencies', network: 'Reach the network', delete: 'Delete files',
  git_push: 'Push to git', open_browser: 'Open a browser', external_account: 'Use an external account', none: 'Nothing',
  review_change: 'Accept the finished change', approve_plan: 'Approve the plan',
};

/** Classic's rule: a delete, a push and a plan are asked every time, so there is no "allow for this task". */
export const hasStandingAnswer = (a: Pick<CodeApproval, 'action'>): boolean => a.action !== 'delete' && a.action !== 'git_push' && a.action !== 'approve_plan' && a.action !== 'review_change';

/** The server's own word that the task made no commits (so there is nothing to accept). */
export function isNoChange(approval: CodeApproval): boolean {
  if (approval.review?.code) return approval.review.code === 'no_change';
  const args = (approval.arguments && typeof approval.arguments === 'object' ? approval.arguments : {}) as { baseSha?: unknown; headSha?: unknown };
  return typeof args.baseSha === 'string' && args.baseSha !== '' && args.baseSha === args.headSha;
}

/** Why a task did not start, in a fixed sentence. The server's own words are never shown. */
export function startFailureText(err: unknown): string {
  const status = (err as { status?: number } | null)?.status;
  if (status === 403) return 'Only an administrator can start a coding task.';
  if (status === 409) return 'The coding harness is off on this server, so the task did not start.';
  if (status === 401) return 'You were signed out, so the task did not start. Sign in and try again.';
  return 'The task did not start. Nothing was changed. Try again.';
}

export const READ_FAILED = 'The task status is not available right now. It will keep trying.';
export const DECISION_FAILED = 'Your answer did not go through. Try again.';
export const CANCEL_FAILED = 'The task could not be cancelled. Try again.';
