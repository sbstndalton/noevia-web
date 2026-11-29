import { useEffect, useMemo, useState } from 'react';
import { Wrench } from 'lucide-react';
import { fetchPermittedTools, ToolsPreparingError } from '../../api';
import { t } from '../../i18n';
import { isInAppBox, toolboxCopy } from '../../toolbox-copy';
import type { PermittedBox } from '../../tool-catalogue';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Switch } from './ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { TOOLS_FAILURES, boxState, listedBoxes, stillAddable, boxAccess, toolsButtonLabel } from '../lib/tools-model';

// C11 Tools for a message. The list is asked for only when the person opens it (a chat that never opens it sends no request for it), from the
// same route as classic (GET /api/toolboxes/permitted, shared with the Web chip). A switch adds a toolset for the next message only; a toolset
// that is already on for the chat says so; one the account may not use stays listed, dimmed, so the boundary is visible and not hidden.

export function ToolsMenu({ projectId, added, onChange, disabled }: { projectId: string | null; added: string[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [boxes, setBoxes] = useState<PermittedBox[] | null>(null);
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  // A different project or a fresh chat has its own list.
  useEffect(() => { setBoxes(null); }, [projectId]);
  useEffect(() => {
    if (!open || boxes) return;
    let live = true;
    let timer: number | undefined;
    setError(''); setPreparing(false);
    const load = (retry: boolean) => fetchPermittedTools(projectId, 'chat')
      .then((v) => { if (live) { setPreparing(false); setBoxes(v.boxes); onChange(stillAddable(added, v.boxes)); } })
      .catch((e) => {
        if (!live) return;
        // Not ready yet: wait the time the server asked for and ask once more; only a second refusal is shown.
        if (!retry && e instanceof ToolsPreparingError) { setPreparing(true); timer = window.setTimeout(() => void load(true), e.retryAfterMs); return; }
        setPreparing(false); setError(TOOLS_FAILURES.load);
      });
    void load(false);
    return () => { live = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, boxes, projectId, attempt]);
  const rows = useMemo(() => listedBoxes(boxes ?? [], query), [boxes, query]);
  const toggle = (id: string, on: boolean) => onChange(on ? [...added.filter((x) => x !== id), id] : added.filter((x) => x !== id));
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(''); }}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} aria-label={added.length ? `Tools, ${added.length} added for this message` : 'Tools for this message'}
          className={cn('inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-fg-muted transition-colors duration-instant hover:bg-hover hover:text-fg disabled:opacity-50', added.length > 0 && 'bg-selected text-fg')}>
          <Wrench className="size-4" strokeWidth={1.75} />
          <span className="hidden sm:inline">{toolsButtonLabel(added.length)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-96 max-w-(--radix-popover-content-available-width) flex-col gap-2 p-3">
        <p className="text-sm font-medium text-fg">Tools for this message</p>
        <p className="text-xs text-fg-subtle">Choose extra tools the assistant may use for your next message only. Anything that changes something still asks you first.</p>
        <Input type="search" aria-label="Find a tool" placeholder="Find a tool" value={query} onChange={(e) => setQuery(e.target.value)} />
        {!boxes && !error && <p role="status" className="text-xs text-fg-subtle">{preparing ? TOOLS_FAILURES.preparing : 'Loading…'}</p>}
        {error && <div role="alert" className="flex flex-col gap-2"><p className="text-xs text-danger">{error}</p><Button size="sm" variant="outline" className="self-start" onClick={() => { setError(''); setBoxes(null); setAttempt((n) => n + 1); }}>Try again</Button></div>}
        {boxes && rows.length === 0 && <p role="status" className="text-xs text-fg-subtle">{query ? 'No tool matches that.' : 'No extra tools are offered here.'}</p>}
        <ul className="flex min-w-0 flex-col gap-1.5" aria-label="Tools">
          {rows.map((b) => {
            const state = boxState(b);
            const copy = isInAppBox(b) ? toolboxCopy(t, b) : { label: b.label, description: b.description };
            return (
              <li key={b.id} className={cn('flex min-w-0 items-start gap-2 rounded-md border border-border p-2', state === 'unavailable' && 'opacity-60')}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm text-fg">{copy.label}</span>
                  <span className="text-xs text-fg-subtle">{state === 'unavailable' ? 'Not available to you here.' : copy.description}</span>
                  {state !== 'unavailable' && b.tools.length > 0 && <span className="truncate text-xs text-fg-subtle">{b.tools.slice(0, 3).map((x) => x.name).join(', ')}{b.tools.length > 3 ? `, and ${b.tools.length - 3} more` : ''} </span>}
                  {state !== 'unavailable' && boxAccess(b) && <span className="text-xs text-fg-subtle">{boxAccess(b)}.</span>}
                </span>
                {state === 'on-for-chat' && <span className="shrink-0 text-xs text-success">On for this chat</span>}
                {state === 'can-add' && <Switch aria-label={`Use ${copy.label} for this message`} checked={added.includes(b.id)} onCheckedChange={(on) => toggle(b.id, on)} />}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
