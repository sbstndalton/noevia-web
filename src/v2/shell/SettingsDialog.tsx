import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, GripVertical, Monitor, Moon, RotateCcw, Sun } from 'lucide-react';
import { cn } from '../lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { Switch } from '../components/ui/switch';
import { Button, buttonVariants } from '../components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '../components/ui/alert-dialog';
import {
  AGENT_MODES, DENSITY, INSPECTOR_DEFAULT, MODE_SWITCH, RAIL_SECTIONS, SHOW_HIDE, type AgentMode,
  moveRailSection, reorderRail, setRailVisible, type Layout, type RailSectionId, type useLayout,
} from './layout';
import {
  AMBIENTS, CUSTOM_KEYS, DISPLAY_FONTS, MONO_FONTS, PRESETS, RADII, UI_FONTS,
  contrastIssues, parseHex, readPresetColors,
  type Appearance, type CustomColors, type ThemeChoice, type useTheme,
} from './theme';
import { Later, lazyNamed } from './lazy';

// Each page of Settings other than Appearance and Layout is fetched when it is first opened.
const AccountPane = lazyNamed(() => import('./SettingsPanes'), 'AccountPane');
const AdvancedPane = lazyNamed(() => import('./SettingsPanes'), 'AdvancedPane');
const EnginePane = lazyNamed(() => import('./SettingsPanes'), 'EnginePane');
const IntegrationsPane = lazyNamed(() => import('./SettingsPanes'), 'IntegrationsPane');
const PrivacyPane = lazyNamed(() => import('./SettingsPanes'), 'PrivacyPane');
const FeaturesPane = lazyNamed(() => import('./AdminPanes'), 'FeaturesPane');
const MembersPane = lazyNamed(() => import('./AdminPanes'), 'MembersPane');
const BackupsPane = lazyNamed(() => import('./BackupsPane'), 'BackupsPane');
const DevicesPane = lazyNamed(() => import('./DevicesPane'), 'DevicesPane');
const WebAddressPane = lazyNamed(() => import('./WebAddressPane'), 'WebAddressPane');
const AssistantPane = lazyNamed(() => import('./AssistantPane'), 'AssistantPane');
const DataPane = lazyNamed(() => import('./DataPane'), 'DataPane');
const MemoryPane = lazyNamed(() => import('./MemoryPane'), 'MemoryPane');
import { useSession } from '../data/session';
import { useShowUnfinished } from '../lib/unfinished';
import { surfaceListHint } from '../lib/unfinished-model';
import { useNavFacts } from './nav-facts';
import { SETTINGS_ADMIN_ONLY, SETTINGS_PAGE_LIST, searchSettings } from '../lib/settings-search';
import { Search } from 'lucide-react';
import { Input } from '../components/ui/input';
import { LAYOUT_OPTIONS, layoutDescription, useLayoutMode } from '../lib/layout-mode';

const CATEGORIES = SETTINGS_PAGE_LIST;
/** Only an administrator is offered these (the panes also render nothing for anyone else). */
const ADMIN_ONLY = SETTINGS_ADMIN_ONLY;
const COLOR_LABELS: Record<(typeof CUSTOM_KEYS)[number], string> = { bg: 'Background', surface: 'Surface', text: 'Text', accent: 'Accent' };

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-medium text-fg">{title}</h3>
        {hint && <p className="text-xs text-fg-subtle">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-fg-muted">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-lg border border-border bg-surface p-1">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            onClick={() => onChange(o.id)}
            className={cn(
              'flex h-8 flex-1 items-center justify-center whitespace-nowrap rounded-md px-3 text-sm text-fg-muted transition-colors duration-fast hover:text-fg',
              value === o.id && 'bg-elevated font-medium text-fg shadow-raised',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="flex items-center gap-3 rounded-lg border border-border bg-surface p-2">
      <input
        type="color"
        aria-label={`${label} colour`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="size-8 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs text-fg-muted">{label}</span>
        <input
          aria-label={`${label} hex value`}
          value={draft}
          spellCheck={false}
          onChange={(e) => {
            setDraft(e.target.value);
            const v = e.target.value.trim();
            if (parseHex(v)) onChange((v.startsWith('#') ? v : `#${v}`).toLowerCase());
          }}
          onBlur={() => setDraft(value)}
          className="w-full bg-transparent font-mono text-sm text-fg outline-none"
        />
      </span>
    </label>
  );
}

function PresetCard({ id, label, mode, active, onPick }: { id: string; label: string; mode: 'light' | 'dark'; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onPick}
      className={cn('group flex flex-col gap-2 rounded-lg border border-border p-2 text-left text-sm hover:bg-hover', active && 'border-brand')}
    >
      {/* The preview resolves the preset's own tokens: tokens.css [data-theme][data-preset] blocks match any element. */}
      <span data-theme={mode} data-preset={id} className="flex h-16 w-full flex-col gap-1.5 overflow-hidden rounded-md border border-border bg-bg p-2">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-brand" />
          <span className="h-1.5 w-10 rounded-full bg-fg" />
        </span>
        <span className="h-1.5 w-16 rounded-full bg-fg-muted" />
        <span className="mt-auto flex items-center justify-between rounded-sm bg-surface px-1.5 py-1">
          <span className="h-1 w-8 rounded-full bg-fg-subtle" />
          <span className="h-2 w-4 rounded-sm bg-brand" />
        </span>
      </span>
      <span className="flex items-center justify-between gap-2 px-0.5">
        <span className="truncate">{label}</span>
        {active && <Check className="size-3.5 shrink-0 text-brand" strokeWidth={2} />}
      </span>
    </button>
  );
}

/** A5: Automatic, Phone layout or Desktop layout, saved in this browser (the same choice classic keeps). */
function ScreenLayout() {
  const { mode, device, set } = useLayoutMode();
  return (
    <Section title="Screen layout" hint={layoutDescription(device)}>
      <Segmented label="Screen layout" options={LAYOUT_OPTIONS.map(([id, label]) => ({ id, label: id === 'auto' ? `${label} · ${device === 'mobile' ? 'this is a phone' : 'this is a computer'}` : label }))} value={mode} onChange={set} />
    </Section>
  );
}

function AppearancePane({ themeState }: { themeState: ReturnType<typeof useTheme> }) {
  const { theme, setTheme, appearance, setAppearance, mode } = themeState;
  const set = <K extends keyof Appearance>(key: K, v: Appearance[K]) => setAppearance({ ...appearance, [key]: v });
  const custom = appearance.custom;
  const current: CustomColors | null = custom ?? readPresetColors(appearance.preset, mode);
  const issues = custom ? contrastIssues(custom) : [];
  const editColor = (key: keyof CustomColors, hex: string) => {
    const base = custom ?? current;
    if (base) setAppearance({ ...appearance, custom: { ...base, [key]: hex } });
  };

  return (
    <>
      <Section title="Mode" hint={custom ? 'Custom colours choose light or dark from your background.' : undefined}>
        <div className="grid grid-cols-3 gap-3">
          {([
            ['system', 'System', Monitor],
            ['light', 'Light', Sun],
            ['dark', 'Dark', Moon],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={theme === id}
              onClick={() => {
                if (custom) setAppearance({ ...appearance, custom: null });
                setTheme(id as ThemeChoice);
              }}
              className={cn(
                'flex flex-col items-center gap-2 rounded-lg border border-border p-4 text-sm hover:bg-hover',
                theme === id && custom === null && 'border-brand',
              )}
            >
              <Icon className="size-5 text-fg-muted" strokeWidth={1.75} />
              {label}
            </button>
          ))}
        </div>
      </Section>

      <ScreenLayout />

      <Section title="Theme" hint="Each preset has a light and a dark version, and follows the mode above.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {PRESETS.map((p) => (
            <PresetCard
              key={p.id}
              id={p.id}
              label={p.label}
              mode={mode}
              active={custom === null && appearance.preset === p.id}
              onPick={() => setAppearance({ ...appearance, preset: p.id, custom: null })}
            />
          ))}
        </div>
      </Section>

      <Section title="Theme Studio" hint="Pick four colours; borders, raised surfaces, secondary text and the glow are derived.">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CUSTOM_KEYS.map((k) => (
            <ColorField key={k} label={COLOR_LABELS[k]} value={current?.[k] ?? ''} onChange={(hex) => editColor(k, hex)} />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {custom ? (
            issues.length ? (
              <span role="status" className="inline-flex items-center gap-1.5 rounded-full border border-warning px-2.5 py-0.5 text-xs text-warning">
                <AlertTriangle className="size-3.5" strokeWidth={2} />
                Low contrast: {issues.map((i) => `${i.label.toLowerCase()} ${i.ratio.toFixed(1)}:1 (needs ${i.floor}:1)`).join(' · ')}
              </span>
            ) : (
              <span role="status" className="inline-flex items-center gap-1.5 rounded-full border border-success px-2.5 py-0.5 text-xs text-success">
                <Check className="size-3.5" strokeWidth={2} /> Readable contrast
              </span>
            )
          ) : (
            <span className="text-xs text-fg-subtle">Showing {PRESETS.find((p) => p.id === appearance.preset)?.label}. Change a colour to start a custom theme.</span>
          )}
          <button
            type="button"
            disabled={!custom}
            onClick={() => set('custom', null)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-sm text-fg-muted hover:bg-hover hover:text-fg disabled:pointer-events-none disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" strokeWidth={1.75} /> Reset to preset
          </button>
        </div>
      </Section>

      <Section title="Typography">
        <Segmented label="UI font" options={UI_FONTS} value={appearance.fontUi} onChange={(v) => set('fontUi', v)} />
        <Segmented label="Display and Diary font" options={DISPLAY_FONTS} value={appearance.fontDisplay} onChange={(v) => set('fontDisplay', v)} />
        <Segmented label="Code font" options={MONO_FONTS} value={appearance.fontMono} onChange={(v) => set('fontMono', v)} />
      </Section>

      <Section title="Surface">
        <Segmented label="Ambient glow" options={AMBIENTS} value={appearance.ambient} onChange={(v) => set('ambient', v)} />
        <Segmented label="Corner radius" options={RADII} value={appearance.radius} onChange={(v) => set('radius', v)} />
      </Section>

      <label className="flex min-h-touch cursor-pointer items-center justify-between gap-4 text-sm">
        <span>
          Reduce motion
          <span className="block text-xs text-fg-subtle">Follows your system setting until you switch it on</span>
        </span>
        <Switch aria-label="Reduce motion" checked={appearance.reduceMotion} onCheckedChange={(v) => set('reduceMotion', v)} />
      </label>
    </>
  );
}

/** Always-visible way back to stock: confirms first, then resets theme, appearance and layout. */
function ResetUiButton({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" className="self-start border-danger text-danger hover:bg-hover">
            <RotateCcw strokeWidth={1.75} /> Reset UI to default
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset UI to default?</AlertDialogTitle>
            <AlertDialogDescription>
              This puts the theme, custom colours, fonts, glow, corner radius and the modular layout (rail order, hidden
              sections, workspace modules, density and inspector) back to Noevia&apos;s stock defaults on this device. Your
              chats, projects and Diary are not touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={onReset}>Reset UI</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p className="text-xs text-fg-subtle">Restores the stock look and layout. You can&apos;t undo this.</p>
    </div>
  );
}

/** Tiny schematic of each Agent Workspace Mode, drawn with tokens only (no images). */
function AgentModeSketch({ mode }: { mode: AgentMode }) {
  const bar = 'rounded-sm bg-border';
  if (mode === 'stream') {
    return (
      <div aria-hidden className="flex h-16 flex-col justify-end gap-1 rounded-md bg-bg p-2">
        <span className="flex gap-1 self-end"><span className="size-1 rounded-full bg-success" /><span className="size-1 rounded-full bg-warning" /><span className="size-1 rounded-full bg-fg-subtle" /></span>
        <span className={cn(bar, 'h-1.5 w-3/4')} />
        <span className={cn(bar, 'h-1.5 w-1/2 self-end')} />
        <span className="h-2.5 rounded-sm border border-border" />
      </div>
    );
  }
  if (mode === 'console') {
    return (
      <div aria-hidden className="grid h-16 grid-cols-3 gap-1 rounded-md bg-bg p-2">
        <span className="flex flex-col gap-1"><span className={cn(bar, 'h-1.5')} /><span className={cn(bar, 'h-1.5')} /><span className={cn(bar, 'h-1.5 w-2/3')} /></span>
        <span className="flex flex-col gap-1 border-x border-border px-1"><span className={cn(bar, 'h-1.5 w-2/3')} /><span className={cn(bar, 'ml-1 h-1.5 w-2/3')} /><span className={cn(bar, 'ml-2 h-1.5 w-1/2')} /></span>
        <span className="flex flex-col gap-1"><span className={cn(bar, 'h-1.5 w-1/2')} /><span className="flex-1 rounded-sm border border-border" /></span>
      </div>
    );
  }
  return (
    <div aria-hidden className="flex h-16 flex-col gap-1 rounded-md bg-bg p-2">
      <span className="h-3 rounded-sm border border-brand" />
      <span className="flex gap-1"><span className="h-1.5 w-6 rounded-full bg-selected" /><span className="h-1.5 w-6 rounded-full bg-border" /><span className="h-1.5 w-6 rounded-full bg-border" /></span>
      <span className="h-3 rounded-sm border border-warning" />
    </div>
  );
}

function AgentModePicker({ value, onChange }: { value: AgentMode; onChange: (m: AgentMode) => void }) {
  return (
    <div role="radiogroup" aria-label="Agent workspace mode" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {AGENT_MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={value === m.id}
          onClick={() => onChange(m.id)}
          className={cn(
            'flex flex-col gap-2 rounded-lg border p-2 text-left transition-colors duration-fast hover:bg-hover',
            value === m.id ? 'border-brand' : 'border-border',
          )}
        >
          <AgentModeSketch mode={m.id} />
          <span className="flex items-center gap-1.5 text-sm font-medium">
            {m.label}
            {value === m.id && <Check className="size-3.5 text-brand" strokeWidth={2} />}
          </span>
          <span className="text-xs text-fg-subtle">{m.hint}</span>
        </button>
      ))}
    </div>
  );
}

function LayoutPane({ layoutState }: { layoutState: ReturnType<typeof useLayout> }) {
  const { layout, setLayout } = layoutState;
  const unfinished = useShowUnfinished();
  const set = <K extends keyof Layout>(key: K, v: Layout[K]) => setLayout({ ...layout, [key]: v });
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  // A move button that reaches the end of the list becomes disabled; hand focus to its twin so keyboard users are not dropped on <body>.
  const moveRail = (id: RailSectionId, dir: -1 | 1) => {
    set('rail', moveRailSection(layout.rail, id, dir));
    requestAnimationFrame(() => {
      // The dialog's focus scope may already have parked focus on a container, so test the pressed button, not activeElement.
      const pressed = document.querySelector<HTMLButtonElement>(`[data-rail-move="${id}:${dir === -1 ? 'up' : 'down'}"]`);
      if (pressed && !pressed.disabled) return;
      document.querySelector<HTMLButtonElement>(`[data-rail-move="${id}:${dir === -1 ? 'down' : 'up'}"]`)?.focus();
    });
  };
  const facts = useNavFacts();
  // The Surfaces line names only the surfaces this person can open (the rail's own rule), not a fixed list.
  const meta = (id: string) => { const m = RAIL_SECTIONS.find((r) => r.id === id); return m && id === 'surfaces' ? { ...m, hint: surfaceListHint(facts) } : m; };

  return (
    <>
      {unfinished && (
        <Section title="Agent workspace mode" hint="How the Agents surface looks. Switch any time; it is also in the Agents header.">
          <AgentModePicker value={layout.agentMode} onChange={(v) => set('agentMode', v)} />
        </Section>
      )}

      <Section title="Left rail" hint="Reorder with the arrows or by dragging; switch a section off to hide it.">
        <ol aria-label="Rail sections" className="flex flex-col gap-1.5">
          {layout.rail.map((entry, i) => {
            const m = meta(entry.id);
            return (
              <li
                key={entry.id}
                draggable
                onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; }}
                onDragOver={(e) => { if (dragFrom !== null) e.preventDefault(); }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragFrom !== null) set('rail', reorderRail(layout.rail, dragFrom, i));
                  setDragFrom(null);
                }}
                onDragEnd={() => setDragFrom(null)}
                className={cn(
                  'flex min-h-touch items-center gap-2 rounded-lg border border-border bg-surface p-2 transition-colors duration-fast',
                  dragFrom === i && 'border-brand',
                  entry.visible === false && 'text-fg-subtle',
                )}
              >
                <GripVertical aria-hidden className="size-4 shrink-0 cursor-grab text-fg-subtle" strokeWidth={1.75} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{m?.label}</span>
                  <span className="truncate text-xs text-fg-subtle">{m?.hint}</span>
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${m?.label} up`}
                  disabled={i === 0}
                  data-rail-move={`${entry.id}:up`}
                  onClick={() => moveRail(entry.id, -1)}
                >
                  <ArrowUp strokeWidth={1.75} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${m?.label} down`}
                  disabled={i === layout.rail.length - 1}
                  data-rail-move={`${entry.id}:down`}
                  onClick={() => moveRail(entry.id, 1)}
                >
                  <ArrowDown strokeWidth={1.75} />
                </Button>
                <Switch
                  aria-label={`Show ${m?.label}`}
                  checked={entry.visible}
                  onCheckedChange={(v) => set('rail', setRailVisible(layout.rail, entry.id, v))}
                />
              </li>
            );
          })}
        </ol>
      </Section>

      <Section title="Workspace">
        {unfinished && <Segmented label="Chat | Agent switcher" options={MODE_SWITCH} value={layout.modeSwitch} onChange={(v) => set('modeSwitch', v)} />}
        <Segmented label="Home suggestion prompts" options={SHOW_HIDE} value={layout.suggestions} onChange={(v) => set('suggestions', v)} />
        <Segmented label={unfinished ? 'Top-right Engine pill' : 'Top-right model status'} options={SHOW_HIDE} value={layout.quickPills} onChange={(v) => set('quickPills', v)} />
        <Segmented label="Right inspector default" options={INSPECTOR_DEFAULT} value={layout.inspector} onChange={(v) => set('inspector', v)} />
        <Segmented label="Interface density" options={DENSITY} value={layout.density} onChange={(v) => set('density', v)} />
      </Section>
    </>
  );
}

// Settings is a dialog (C6), not a route: no Settings-to-detour loops.
export function SettingsDialog({
  open, category, onOpenChange, themeState, layoutState, onResetUi,
}: {
  open: boolean; category?: string; onOpenChange: (o: boolean) => void; themeState: ReturnType<typeof useTheme>;
  layoutState: ReturnType<typeof useLayout>; onResetUi: () => void;
}) {
  const [chosen, setCat] = useState<(typeof CATEGORIES)[number]>('Appearance');
  // Something outside Settings can open it on a named category (the composer's "Tools and connections").
  useEffect(() => { if (open && category && (CATEGORIES as readonly string[]).includes(category)) setCat(category as (typeof CATEGORIES)[number]); }, [open, category]);
  // Members, Features, Backups, Web address and Advanced (the unfinished-features switch) are for administrators only.
  const isAdmin = useSession().user.role === 'admin';
  const categories = CATEGORIES.filter((c) => isAdmin || !(ADMIN_ONLY as readonly string[]).includes(c));
  // A page that is not offered to this person (a stored or requested administrator page) falls back to the first one.
  const cat = categories.includes(chosen) ? chosen : categories[0];
  // A16: find a page by what you want to do. The page you are on stays open whatever is typed.
  const [query, setQuery] = useState('');
  const matches = searchSettings(categories, query);
  useEffect(() => { if (!open) setQuery(''); }, [open]);
  const search = (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" strokeWidth={1.75} />
      <Input
        type="search"
        aria-label="Search settings"
        placeholder="Search settings"
        value={query}
        className="pl-8"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { e.preventDefault(); setCat(matches[0].id as (typeof CATEGORIES)[number]); } }}
      />
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-sheet max-w-3xl gap-0 overflow-hidden p-0 h-dialog">
        <div className="flex min-h-0 flex-1 flex-col md:min-h-96 md:flex-row">
          {/* Phones: one labelled list of every page (native, so touch and keyboard both reach all of them) with room kept
              on the right for the dialog's Close button. Wider screens: the vertical page list. */}
          <div className="flex shrink-0 flex-col gap-2 bg-surface p-2 pr-14 md:hidden">
            {search}
            <label className="flex flex-col gap-1 text-xs text-fg-subtle">
              Settings page
              <select
                aria-label="Settings page"
                value={cat}
                onChange={(e) => setCat(e.target.value as (typeof CATEGORIES)[number])}
                className="min-h-touch w-full rounded-md border border-border bg-elevated px-2 text-sm text-fg outline-none focus-visible:border-brand"
              >
                {matches.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
                {!matches.some((m) => m.id === cat) && <option value={cat}>{cat}</option>}
              </select>
            </label>
            {query.trim() && matches.length === 0 && <p role="status" className="text-xs text-fg-subtle">No page matches that. Try another word, such as backup or password.</p>}
          </div>
          <nav aria-label="Settings pages" className="hidden shrink-0 flex-col gap-0.5 overflow-y-auto bg-surface p-2 md:flex md:w-48">
            <div className="pb-1.5">{search}</div>
            {matches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setCat(m.id as (typeof CATEGORIES)[number])}
                aria-current={cat === m.id ? 'page' : undefined}
                aria-describedby={m.via ? `settings-match-${m.id}` : undefined}
                className={cn('flex min-h-row flex-col justify-center rounded-md px-2 py-1 text-left text-sm text-fg-muted hover:bg-hover hover:text-fg', cat === m.id && 'bg-selected font-medium text-fg')}
              >
                {m.id}
                {m.via && <span id={`settings-match-${m.id}`} aria-hidden className="text-xs font-normal text-fg-subtle">matches “{m.via}”</span>}
              </button>
            ))}
            {query.trim() && matches.length === 0 && (
              <div role="status" className="flex flex-col gap-2 p-2 text-xs text-fg-subtle">
                <span>No page matches that. Try another word, such as backup or password.</span>
                <Button size="sm" variant="outline" className="self-start" onClick={() => setQuery('')}>Clear search</Button>
              </div>
            )}
          </nav>
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6">
            <DialogTitle>{cat}</DialogTitle>
            <DialogDescription className="sr-only">{cat} settings</DialogDescription>
            {cat === 'Appearance' || cat === 'Layout' ? (
              <>
                {cat === 'Appearance' ? <AppearancePane themeState={themeState} /> : <LayoutPane layoutState={layoutState} />}
                <ResetUiButton onReset={onResetUi} />
              </>
            ) : <Later>{cat === 'Account' ? <AccountPane />
              : cat === 'Devices' ? <DevicesPane />
              : cat === 'Assistant' ? <AssistantPane />
              : cat === 'Memory' ? <MemoryPane />
              : cat === 'Integrations' ? <IntegrationsPane />
              : cat === 'Privacy' ? <PrivacyPane onOpenData={() => setCat('Your data')} />
              : cat === 'Your data' ? <DataPane />
              : cat === 'Members' ? <MembersPane />
              : cat === 'Features' ? <FeaturesPane />
              : cat === 'Backups' ? <BackupsPane />
              : cat === 'Web address' ? <WebAddressPane />
              : cat === 'Advanced' ? <AdvancedPane />
              : <EnginePane />}</Later>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
