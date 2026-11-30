import type { SaveFault, SaveStatus } from '../../shared/page-autosave';
import { PAGE_BYTES_MAX, PAGE_TITLE_MAX, SPACE_NAME_MAX } from '../../shared/spaces-limits';

// Spaces in v2: the plain-English wording and the small pure rules the screens share. No React and no network, so the node tests load this file directly.
// Every sentence here is fixed. A refusal from the server is read only for its stable `code` (and status); its message text is never shown (that text can
// name a route or carry a status line), the same rule as lib/errors.ts.

export const UNTITLED = 'Untitled page';
export const NO_SPACE_ACTION = 'That did not work. Try again.';

/** A fixed sentence for a refused or failed Space or page action; `fallback` for anything else. */
export function spaceActionText(e: unknown, fallback = NO_SPACE_ACTION): string {
  const code = codeOf(e);
  if (code === 'stale_revision') return 'Your Spaces changed somewhere else. The list was reloaded; try again.';
  if (code === 'space_limit') return 'You have reached the most Spaces an account can have. Delete one to make room.';
  if (code === 'page_limit') return 'This Space is full. Delete a page to make room.';
  return fallback;
}

export const codeOf = (e: unknown): string | undefined => (e && typeof e === 'object' && typeof (e as { code?: unknown }).code === 'string' ? (e as { code: string }).code : undefined);
export const statusOf = (e: unknown): number | undefined => (e && typeof e === 'object' && typeof (e as { status?: unknown }).status === 'number' ? (e as { status: number }).status : undefined);

/** Why a Space name cannot be used, or ''. */
export function spaceNameProblem(name: string): string {
  const length = [...name.trim()].length;
  if (length === 0) return 'Give the Space a name.';
  if (length > SPACE_NAME_MAX) return `Use a name of at most ${SPACE_NAME_MAX} characters.`;
  return '';
}

export const SAVE_STATUS_TEXT: Record<SaveStatus, string> = {
  saved: 'Saved', saving: 'Saving…', dirty: 'Unsaved changes', error: 'Not saved', conflict: 'Needs your decision',
};

export function bytesText(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 102.4) / 10} KB`;
  return `${Math.round(n / 104857.6) / 10} MB`;
}

/** What a failed or refused save says. The promise that the text is safe is made only when this device really kept a copy. */
export function saveFaultText(fault: SaveFault | undefined, kept: boolean): string {
  if (!fault) return '';
  const tail = kept ? ' Your text is kept on this device.' : ' This device could not keep a copy, so keep this tab open until it is saved.';
  if (fault.kind === 'problem') {
    if (fault.problem === 'title-empty') return 'Give the page a title to save it. Your text is still here.';
    if (fault.problem === 'title-long') return `Use a title of at most ${PAGE_TITLE_MAX} characters to save it. Your text is still here.`;
    return `This page is over ${bytesText(PAGE_BYTES_MAX)} and cannot be saved. Your text is still here.`;
  }
  if (fault.kind === 'timeout') return `Saving took too long.${tail}`;
  if (fault.kind === 'load-failed') return 'The newer version could not be loaded. Try again.';
  if (fault.code === 'page_too_large') return `This page is over ${bytesText(PAGE_BYTES_MAX)} and cannot be saved. Your text is still here.`;
  if (fault.code === 'not_found') return `This page was deleted somewhere else.${tail}`;
  return `The page could not be saved.${tail}`;
}

/** The word a Space page count reads as. */
export const pageCountText = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`;

/** Space ids and page ids are server-made: anything else cannot name one, so a pasted address with other text is treated as no page. */
export const SPACE_ID = /^[A-Za-z0-9_-]{1,120}$/;
export const validId = (v: string | undefined): v is string => !!v && SPACE_ID.test(v);
