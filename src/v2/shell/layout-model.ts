// Modular layout (Settings → Layout, 2026-11-28): pure data + helpers, no React, so the unit tests
// in tests/client/ui-v2-shell.test.cjs can load this file directly. Each option's English label and hint
// are fallbacks; the Settings UI renders labelKey / hintKey through useT() instead. Persisted as `noevia.v2.layout`.

export const RAIL_SECTIONS = [
  { id: 'quick', label: 'Quick actions', hint: 'New chat, Scheduled, Daily brief', labelKey: 'settings.layout.rail.quick', hintKey: 'settings.layout.rail.quickHint' },
  { id: 'surfaces', label: 'Surfaces', hint: 'Chat, Agents, Projects, Diary, Engine', labelKey: 'settings.layout.rail.surfaces', hintKey: 'settings.layout.rail.surfacesHint' },
  { id: 'projects', label: 'Projects', hint: 'New project and pinned projects', labelKey: 'settings.layout.rail.projects', hintKey: 'settings.layout.rail.projectsHint' },
  { id: 'recents', label: 'Recents', hint: 'All chats and the active filter', labelKey: 'settings.layout.rail.recents', hintKey: 'settings.layout.rail.recentsHint' },
] as const;
export type RailSectionId = (typeof RAIL_SECTIONS)[number]['id'];
export type RailEntry = { id: RailSectionId; visible: boolean };

export const MODE_SWITCH = [
  { id: 'composer', label: 'Below composer', labelKey: 'settings.layout.mode.composer' },
  { id: 'topbar', label: 'Top bar', labelKey: 'settings.layout.mode.topbar' },
  { id: 'hidden', label: 'Hidden', labelKey: 'settings.layout.mode.hidden' },
] as const;
export const SHOW_HIDE = [
  { id: 'show', label: 'Show', labelKey: 'settings.layout.show' },
  { id: 'hide', label: 'Hide', labelKey: 'settings.layout.hide' },
] as const;
export const INSPECTOR_DEFAULT = [
  { id: 'auto', label: 'Auto', labelKey: 'settings.layout.inspector.auto' },
  { id: 'pinned', label: 'Pinned open', labelKey: 'settings.layout.inspector.pinned' },
  { id: 'collapsed', label: 'Collapsed', labelKey: 'settings.layout.inspector.collapsed' },
] as const;
export const DENSITY = [
  { id: 'comfortable', label: 'Comfortable', labelKey: 'settings.layout.density.comfortable' },
  { id: 'compact', label: 'Compact', labelKey: 'settings.layout.density.compact' },
] as const;

/** Agent Workspace Mode: how the Agents surface is laid out (choose-your-own-style preset). */
export const AGENT_MODES = [
  { id: 'briefing', label: 'Briefing Hub', hint: 'Opens with what matters: away summary, approvals, channels and task chips', labelKey: 'settings.layout.agent.briefing', hintKey: 'settings.layout.agent.briefingHint' },
  { id: 'stream', label: 'Minimal Stream', hint: 'One quiet stream; background work shows as small status dots', labelKey: 'settings.layout.agent.stream', hintKey: 'settings.layout.agent.streamHint' },
  { id: 'console', label: 'Operator Console', hint: 'Three panes: sessions, the live subagent run tree, workspace files with previews', labelKey: 'settings.layout.agent.console', hintKey: 'settings.layout.agent.consoleHint' },
] as const;
export type AgentMode = (typeof AGENT_MODES)[number]['id'];

export type Layout = {
  rail: RailEntry[];
  modeSwitch: (typeof MODE_SWITCH)[number]['id'];
  suggestions: (typeof SHOW_HIDE)[number]['id'];
  quickPills: (typeof SHOW_HIDE)[number]['id'];
  inspector: (typeof INSPECTOR_DEFAULT)[number]['id'];
  density: (typeof DENSITY)[number]['id'];
  agentMode: AgentMode;
};

export const DEFAULT_LAYOUT: Layout = {
  rail: RAIL_SECTIONS.map((s) => ({ id: s.id, visible: true })),
  modeSwitch: 'composer',
  suggestions: 'show',
  quickPills: 'show',
  inspector: 'auto',
  density: 'comfortable',
  agentMode: 'briefing',
};

const pick = <T extends string>(options: readonly { id: T }[], value: unknown, fallback: T): T =>
  options.some((o) => o.id === value) ? (value as T) : fallback;

/** A stored layout made safe: unknown values fall back, duplicate or unknown rail ids drop, missing ones append visible. */
export function normalizeLayout(stored: unknown): Layout {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<Record<keyof Layout, unknown>>;
  const ids = RAIL_SECTIONS.map((r) => r.id) as string[];
  const seen = new Set<string>();
  const rail: RailEntry[] = [];
  for (const e of Array.isArray(s.rail) ? s.rail : []) {
    const id = (e as RailEntry | null)?.id;
    if (typeof id !== 'string' || !ids.includes(id) || seen.has(id)) continue;
    seen.add(id);
    rail.push({ id: id as RailSectionId, visible: (e as RailEntry).visible !== false });
  }
  for (const id of ids) if (!seen.has(id)) rail.push({ id: id as RailSectionId, visible: true });
  return {
    rail,
    modeSwitch: pick(MODE_SWITCH, s.modeSwitch, DEFAULT_LAYOUT.modeSwitch),
    suggestions: pick(SHOW_HIDE, s.suggestions, DEFAULT_LAYOUT.suggestions),
    quickPills: pick(SHOW_HIDE, s.quickPills, DEFAULT_LAYOUT.quickPills),
    inspector: pick(INSPECTOR_DEFAULT, s.inspector, DEFAULT_LAYOUT.inspector),
    density: pick(DENSITY, s.density, DEFAULT_LAYOUT.density),
    agentMode: pick(AGENT_MODES, s.agentMode, DEFAULT_LAYOUT.agentMode),
  };
}

/** Move the section at `from` to index `to` (drag and drop); out-of-range indexes leave the order alone. */
export function reorderRail(rail: RailEntry[], from: number, to: number): RailEntry[] {
  if (from === to || from < 0 || to < 0 || from >= rail.length || to >= rail.length) return rail;
  const next = rail.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Move Up (-1) / Move Down (+1). */
export function moveRailSection(rail: RailEntry[], id: RailSectionId, delta: -1 | 1): RailEntry[] {
  const i = rail.findIndex((e) => e.id === id);
  return i < 0 ? rail : reorderRail(rail, i, i + delta);
}

export function setRailVisible(rail: RailEntry[], id: RailSectionId, visible: boolean): RailEntry[] {
  return rail.map((e) => (e.id === id ? { ...e, visible } : e));
}

/** The sections the rail draws, in order. Collapsed rails only draw the icon sections. */
export function visibleRailSections(rail: RailEntry[], collapsed = false): RailSectionId[] {
  return rail.filter((e) => e.visible && (!collapsed || e.id === 'quick' || e.id === 'surfaces')).map((e) => e.id);
}

/** Everything "Reset UI to default" clears (keys under the noevia.v2. prefix). */
export const RESET_PREF_KEYS = ['appearance', 'layout', 'theme', 'railCollapsed', 'inspectorOpen'] as const;

export function clearUiPrefs(storage: Pick<Storage, 'removeItem'>, prefix = 'noevia.v2.'): void {
  for (const k of RESET_PREF_KEYS) {
    try {
      storage.removeItem(prefix + k);
    } catch {
      /* storage can be unavailable (private mode) */
    }
  }
}
