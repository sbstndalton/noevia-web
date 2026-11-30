import type { Space } from '../../shared/spaces-api';
import type { Specialist } from '../../shared/specialists-api';
import { COWORKER_BRIEF_MAX, COWORKER_GLYPH_MAX, COWORKER_NAME_MAX, type FormProblem } from '../../shared/coworker-form';

// Coworkers in v2: fixed wording and small pure rules, no React and no network. As in lib/spaces-model.ts, a server refusal is read only for its stable code.

export const COWORKER_SAVE_FAILED = 'That did not save. Your edits are still here; try again.';
export const COWORKER_DELETE_FAILED = 'The coworker could not be deleted. Try again.';
export const COWORKER_LOAD_FAILED = 'Your coworkers could not be loaded.';

export function formProblemText(p: FormProblem): string {
  switch (p) {
    case 'name-empty': return 'Give the coworker a name.';
    case 'name-long': return `Use a name of at most ${COWORKER_NAME_MAX} characters.`;
    case 'brief-long': return `The instructions are over ${COWORKER_BRIEF_MAX} characters. Shorten them to save.`;
    case 'glyph-long': return `Use a symbol of at most ${COWORKER_GLYPH_MAX} characters.`;
  }
}

export function saveFailureText(code: string | undefined): string {
  return code === 'specialist_limit' ? 'You have reached the most coworkers an account can have. Delete one to make room.' : COWORKER_SAVE_FAILED;
}

/** The colours a person can pick. A coworker saved earlier with another tint still shows, in the nearest of these. */
export const TINT_CHOICES = [
  { id: 'primary', label: 'Accent' },
  { id: 'secondary', label: 'Neutral' },
  { id: 'success', label: 'Green' },
  { id: 'warning', label: 'Amber' },
] as const;

/** Colour classes for a coworker's mark (design tokens only). */
export function tintClasses(tint: string): string {
  switch (tint) {
    case 'primary': case 'info': return 'bg-selected text-brand';
    case 'success': return 'bg-selected text-success';
    case 'warning': case 'tertiary': return 'bg-selected text-warning';
    default: return 'bg-selected text-fg-muted';
  }
}

/** What a coworker may do, in one line: the Spaces it can write to and the default one. */
export function statusLine(c: Pick<Specialist, 'spaces' | 'defaultSpace'>, spaces: readonly Pick<Space, 'id' | 'name'>[] | null): string {
  if (c.spaces.length === 0) return 'Cannot write to any Space yet';
  const base = `Can write to ${c.spaces.length} ${c.spaces.length === 1 ? 'Space' : 'Spaces'}`;
  const name = c.defaultSpace ? spaces?.find((s) => s.id === c.defaultSpace)?.name : undefined;
  return name ? `${base} · Default: ${name}` : base;
}
