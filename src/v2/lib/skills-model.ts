// D11: a project's instruction skills (Markdown files the person reviews and switches on). Pure wording and rules, loaded directly by
// tests/client/v2-project-skills.test.cjs. The server decides what a skill is; this only turns its record into plain words.
import type { SkillManifest } from '../../shared/api-contract';
import { plainError } from './errors';

export type SkillStatus = 'review' | 'updated' | 'enabled' | 'disabled' | 'invalid';
export interface ProjectSkill {
  file: string; hash: string; content: string; name: string; description: string; version: string; valid: boolean; error: string; status: SkillStatus; missingTools: string[];
  origin?: SkillManifest['origin']; scripts?: string[];
}

/** The server's per-file limit for an instruction skill (server/instruction-skills.cjs MAX_BODY, 32768 bytes). */
export const SKILL_LIMIT = '32 KB';
export const SKILL_EXAMPLE = '---\nname: Weekly review\ndescription: Review decisions and next actions\nversion: 1\n---\nRead selected notes and draft a review with source names.';

const WORDS: Record<SkillStatus, string> = { review: 'Needs your review', updated: 'Changed, needs your review', enabled: 'On', disabled: 'Off', invalid: 'Needs fixing' };
export function skillStatus(skill: ProjectSkill): string {
  if (skill.status === 'enabled' && skill.scripts?.length) return "Can't be used in chat (it has scripts)";
  return WORDS[skill.status];
}
export const needsReview = (skills: readonly ProjectSkill[]): boolean => skills.some((s) => s.status === 'review' || s.status === 'updated');
export const isOn = (skill: ProjectSkill): boolean => skill.status === 'enabled';

/** A skill with scripts cannot be turned on (chat never runs a skill's scripts); an invalid one cannot either. */
export const canToggle = (skill: ProjectSkill, recoveryNeeded: boolean): boolean => skill.valid && !recoveryNeeded && !(skill.status !== 'enabled' && !!skill.scripts?.length);

export function originText(origin: ProjectSkill['origin']): string {
  if (!origin) return '';
  if (origin.kind === 'attached-folder') return 'From a folder attached to this project';
  if (origin.kind !== 'published') return 'Uploaded to this project';
  const who = origin.publisher || 'an outside source';
  const path = origin.sourcePath ? ` (${origin.sourcePath})` : '';
  const day = origin.retrievedAt && !Number.isNaN(Date.parse(origin.retrievedAt)) ? ` on ${origin.retrievedAt.slice(0, 10)}` : '';
  return `Published by ${who}${path}, copied${day}`;
}

export const toolsNote = (tools: readonly string[]): string => `Works best with these toolboxes selected in the chat box's Tools menu: ${tools.join(', ')}.`;
export const problemText = (skill: ProjectSkill): string => (skill.error ? plainError(new Error(skill.error), 'This file is not a usable skill yet. Check the lines at the top of the file.') : '');

export const LOAD_FAILED = 'Could not load the skills. The rest of the project still works.';
export const UPDATE_FAILED = 'Could not change that skill. Nothing was changed. Try again.';
export const CHANGED = 'That file changed while you were looking. The current version is shown now. Read it again before turning it on.';
export const CHANGED_RELOAD_FAILED = 'That file changed, and the current version could not be loaded. Reload it before turning anything on.';
