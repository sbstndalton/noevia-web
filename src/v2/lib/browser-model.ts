// D10: browser tasks for one project. Pure wording and rules (no React), loaded directly by tests/client/v2-project-browser.test.cjs.
import type { BrowserState, BrowserTask } from '../../components/browser/api';
import { plainError } from './errors';

export const ACTIVE_TASK = new Set<BrowserTask['status']>(['queued', 'running', 'waiting_approval']);
export const isActiveTask = (task: { status: string }): boolean => ACTIVE_TASK.has(task.status as BrowserTask['status']);

export const TASK_STATUS: Record<BrowserTask['status'], string> = {
  queued: 'Waiting to start', running: 'Running', waiting_approval: 'Waiting for your answer', completed: 'Finished', failed: 'Stopped with a problem', cancelled: 'Stopped by you', interrupted: 'Interrupted',
};

/** The domains typed into the box: separated by commas, spaces or new lines; empties and repeats dropped. */
export function parseDomains(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean))];
}

/** Whether the network proxy that every browser task goes through is ready, and if not, what the person should know. */
export type Egress = { ready: true } | { ready: false; kind: 'unconfigured' | 'unavailable'; text: string; technical: string | null; advice: string | null };
export function egressOf(state: Pick<BrowserState, 'network' | 'networkState'>): Egress {
  if (state.network === true) return { ready: true };
  if (state.networkState === 'unavailable') {
    return { ready: false, kind: 'unavailable', text: 'The network proxy is not answering right now, so a browser task cannot open. This is usually a restart: wait a moment and reload this page.', technical: null,
      advice: 'If it is still not answering after a few minutes, the proxy is down rather than restarting: check that its container is running and read its log.' };
  }
  return { ready: false, kind: 'unconfigured', text: 'The network proxy is not available, so a browser task cannot open right now. It may only be restarting; if it stays unavailable, an administrator sets it up in the server configuration.', technical: 'CODE_EGRESS_PORT', advice: null };
}

export const taskTitle = (task: BrowserTask): string => (task.domains ?? []).join(', ') || 'Browser task';
export const taskProblem = (task: BrowserTask): string => (task.error ? plainError(new Error(task.error), task.status === 'interrupted' ? 'The server restarted while this was running.' : 'The browser task stopped with a problem.') : '');

export const READ_FAILED = 'Could not refresh the browser tasks. What you see may be out of date.';
export const DECISION_FAILED = 'Your answer did not go through. Try again.';
export const STALE_DECISION = 'That question already changed. Showing the new one.';
export const CANCEL_FAILED = 'The browser task could not be stopped. Try again.';
export const UNREADABLE = "This task's record can't be read, so its details can't be shown.";

export function startFailure(err: unknown): string {
  const status = (err as { status?: number } | null)?.status;
  if (status === 403) return 'Only an administrator can open a browser task.';
  if (status === 409) return 'A browser task is already open for this project. Wait for it to finish, or stop it first.';
  if (status === 401) return 'You were signed out, so the task did not open. Sign in and try again.';
  return plainError(err, 'The browser task did not open. Nothing was changed. Try again.');
}

/** What the browser is asking permission for, in a short phrase. Anything unknown is shown as the action's own name. */
const ACTION_WORDS: Record<string, string> = {
  navigate: 'Go to a page', click: 'Click something', type: 'Type text', select: 'Choose an option', press: 'Press a key', upload: 'Upload a file',
  submit: 'Send a form', extract: 'Read the page', screenshot: 'Take a picture of the page', scroll: 'Scroll', hover: 'Point at something', wait: 'Wait',
};
export const actionWords = (action: string): string => ACTION_WORDS[action] ?? action;
