// C11 Tools for a message: rules for the composer's tool list. Pure, no React and no network. The server's /api/toolboxes/permitted decides what an
// account may use; nothing here can make an unavailable tool available. Same rule as classic's tool catalogue (tool-catalogue.ts): a box that is
// available, not already on for the chat and not the coding harness can be added for the next message.
import type { PermittedBox } from '../../shared/tool-catalogue';

export type BoxState = 'on-for-chat' | 'can-add' | 'unavailable';

/** What a person can do with one box. The coding harness is the Task switch's, never a tool for a chat message. */
export function boxState(box: PermittedBox): BoxState {
  if (box.state !== 'available' || box.source === 'code') return 'unavailable';
  return box.active ? 'on-for-chat' : 'can-add';
}

/** Boxes worth listing: the harness is left out (it has its own switch), and a query matches a box's name, description or any of its tool names. */
export function listedBoxes(boxes: PermittedBox[], query: string): PermittedBox[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return boxes.filter((b) => b.source !== 'code').filter((b) => {
    const hay = `${b.label} ${b.description} ${b.tools.map((t) => t.name).join(' ')}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** What a toolset may do to the person's data, in words: anything that changes something always asks first. */
export function boxAccess(box: PermittedBox): string {
  const usable = box.tools.filter((t) => t.permission !== 'unavailable');
  if (usable.length === 0) return '';
  return usable.some((t) => t.write || t.permission === 'needs-approval') ? 'Anything that changes something asks you first' : 'Looks things up only';
}

/** The button's label: how many boxes were added for the next message. */
export const toolsButtonLabel = (added: number) => (added ? `Tools · ${added}` : 'Tools');

/** Added boxes that are still valid for this list (a list read again can drop one). */
export const stillAddable = (added: string[], boxes: PermittedBox[]): string[] => added.filter((id) => boxes.some((b) => b.id === id && boxState(b) === 'can-add'));

export const TOOLS_FAILURES = {
  load: 'The tool list could not be loaded right now. Try again.',
  preparing: 'The tool list is being prepared. It will be ready in a moment.',
} as const;
