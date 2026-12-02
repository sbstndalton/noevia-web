import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Wrench } from 'lucide-react';
import type { ToolCallView } from '../../shared/types';
import { showDirectionControls } from '../../shared/visible-controls';
import { MarkdownPreview } from '../../shared/markdown-preview';
import { useT } from '../i18n';
import '../i18n/chat';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';

const TOOL_STATUS = {
  running: 'chat.tool.running',
  pending: 'chat.tool.pending',
  done: 'chat.tool.done',
  denied: 'chat.tool.denied',
  stopped: 'chat.tool.stopped',
} as const satisfies Record<NonNullable<ToolCallView['status']>, string>;

export function ToolCalls({
  calls,
  onDecide,
}: {
  calls: ToolCallView[];
  onDecide?: (approvalId: string, d: 'approve' | 'deny' | 'approve_all') => void;
}) {
  const t = useT();
  return (
    <ul aria-label={t('chat.toolsUsed')} className="flex flex-col gap-1">
      {calls.map((c, i) => (
        <li key={`${c.name}-${i}`} className="rounded-md bg-surface text-sm">
          <Collapsible>
            <CollapsibleTrigger className="group/tool flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-fg-muted hover:text-fg">
              <Wrench className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{c.name}{c.target ? ` · ${c.target}` : ''}</span>
              <span className={cn('shrink-0 text-xs', c.status === 'pending' ? 'text-warning' : 'text-fg-subtle')}>{t(TOOL_STATUS[c.status ?? 'done'])}</span>
              <ChevronRight className="size-3.5 shrink-0 transition-transform duration-fast group-data-[state=open]/tool:rotate-90" />
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t border-border px-2.5 py-2">
              {c.args && <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">{c.args}</pre>}
              {c.result && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-fg">{c.result}</pre>}
            </CollapsibleContent>
          </Collapsible>
          {c.status === 'pending' && c.provenance?.map((p, idx) => (
            <p key={idx} role="note" data-testid="tool-approval-provenance" className="border-t border-border px-2.5 py-2 text-xs text-warning">
              {p.unchecked ? t('chat.approval.provenanceUnchecked') : t('chat.approval.provenance', { source: showDirectionControls(p.source || ''), field: showDirectionControls(p.field || '') })}
            </p>
          ))}
          {c.status === 'pending' && c.approvalId && onDecide && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border px-2.5 py-2">
              <Button size="sm" variant="brand" onClick={() => onDecide(c.approvalId!, 'approve')}>{t('chat.approval.approve')}</Button>
              {!c.once && <Button size="sm" variant="secondary" onClick={() => onDecide(c.approvalId!, 'approve_all')}>{t('chat.approval.allowChat')}</Button>}
              <Button size="sm" variant="ghost" onClick={() => onDecide(c.approvalId!, 'deny')}>{t('chat.approval.deny')}</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The model's reasoning: open while it thinks, folds itself away once the answer starts, and stays re-openable. */
export function ThinkingPanel({
  m,
  live,
}: {
  m: { content?: string; reasoning?: string; reasoningMs?: number };
  live: boolean;
}) {
  const t = useT();
  const thinking = live && !m.content;
  // Open while thinking and whenever no answer text exists (a reply that ended mid-thought shows its thoughts);
  // folded once the answer begins. The reader's own toggle wins from then on.
  const noAnswer = !m.content;
  const [open, setOpen] = useState(noAnswer);
  const touched = useRef(false);
  useEffect(() => { if (!touched.current) setOpen(noAnswer); }, [noAnswer]);
  return (
    <Collapsible open={open} onOpenChange={(v) => { touched.current = true; setOpen(v); }}>
      <CollapsibleTrigger className="group/think flex min-h-8 phone:min-h-touch items-center gap-1 text-sm text-fg-subtle hover:text-fg-muted">
        <ChevronRight className="size-3.5 transition-transform duration-fast group-data-[state=open]/think:rotate-90" />
        {thinking ? t('chat.thinking') : m.reasoningMs ? t.plural('chat.thoughtFor', Math.max(1, Math.round(m.reasoningMs / 1000))) : t('chat.thoughts')}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1 border-l border-border pl-3 text-sm text-fg-muted"><MarkdownPreview text={m.reasoning ?? ''} /></CollapsibleContent>
    </Collapsible>
  );
}
