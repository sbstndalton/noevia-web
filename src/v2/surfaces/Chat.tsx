import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUpRight, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, Lightbulb, Pencil, PenLine, Play, RotateCcw, Server, UtensilsCrossed, Wifi, Wrench, type LucideIcon,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { Composer } from '../components/Composer';
import { AttachmentChips } from '../components/AttachmentChips';
import { ContextMeter } from '../components/ContextMeter';
import { useSkillPinOptions } from '../../shared/skill-pin-options';
import type { SkillPin } from '../../shared/api-contract';
import { ChatLinks } from '../components/ChatLinks';
import { RouteWhy } from '../components/RouteWhy';
import { statsLine } from '../lib/reply-stats';
import { TaskCard } from '../components/TaskCard';
import { ModeCaption, ModeToggle } from '../components/ModeSwitch';
import { useTaskAccess } from '../data/task-access';
import { decideDispatch, modeWithAccess, sessionMode, switchNeedsNewSession, MODE_LABELS, type ChatMode } from '../../shared/chat-mode';
import { senderLabelText } from '../../shared/chat-labels';
import { showDirectionControls } from '../../shared/visible-controls';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../components/ui/alert-dialog';
import { FrameChips } from '../components/FrameChips';
import { useChatFrame } from '../data/chat-frame';
import { useFeature } from '../data/features';
import { chatDestinations } from '../../shared/chat-frame';
import { useContextMeter } from '../data/context-meter';
import { useChatAttachments, useFileDrop } from '../data/chat-attachments';
import { pastedName } from '../lib/chat-attach';
import { NoeviaMark } from '../components/NoeviaMark';
import { Button } from '../components/ui/button';
import { ScrollArea } from '../components/ui/scroll-area';
import { Textarea } from '../components/ui/textarea';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import { Column, SurfaceLayout } from '../shell/SurfaceLayout';
import { go, useSubroute } from '../shell/routes';
import { useShell } from '../shell/shell-context';
import { SUGGESTIONS } from '../data/mock';
import { useSession } from '../data/session';
import { fetchInstalledModels } from '../../shared/api';
import { useShowUnfinished } from '../lib/unfinished';
import { useWorkspace } from '../data/workspace';
import { uid, useChat } from '../data/use-chat';
import { peekProjectChat, takeProjectChat } from '../data/new-chat';
import { answerCount, branchCount } from '../../shared/transcript-variants';
import { t } from '../../shared/i18n';
import { MarkdownPreview } from '../../shared/markdown-preview';
import { Badge } from '../components/ui/badge';
import { sourceChips } from '../../shared/source-chips';
import { GenUi, type UiEvent } from '../genui/Renderer';
import type { Message, Project, ToolCallView } from '../../shared/types';

const SUGGESTION_ICON: Record<(typeof SUGGESTIONS)[number]['icon'] | 'explain' | 'write' | 'week', LucideIcon> = {
  lab: Server, plan: UtensilsCrossed, fix: Wifi, explain: Lightbulb, write: PenLine, week: CalendarDays,
};

/** What a new person sees on the chat home: generic starters. The sample rows about one person's HomeLab, meals and Wi-Fi (data/mock.ts) come back only with "Show unfinished features". */
export const STARTERS: { id: string; icon: 'explain' | 'write' | 'week'; text: string }[] = [
  { id: 's1', icon: 'explain', text: 'Explain something simply' },
  { id: 's2', icon: 'write', text: 'Help me write a message' },
  { id: 's3', icon: 'week', text: 'Plan my week' },
];

function greeting(name: string) {
  const h = new Date().getHours();
  if (h < 5 || h >= 22) return "It's a late‑night jam session.";
  if (h < 12) return `Good morning, ${name}.`;
  if (h < 18) return `What's up next, ${name}?`;
  return `Good evening, ${name}.`;
}

/** G1 Chat / Agent segment: under the empty composer by default, or in the top bar (Settings → Layout). */
function ModeSegment() {
  return (
    <div role="tablist" aria-label="Mode" className="inline-flex rounded-full bg-surface p-1 text-sm shadow-raised">
      <button type="button" role="tab" aria-selected className="h-7 rounded-full bg-selected px-4 font-medium">Chat</button>
      <button type="button" role="tab" aria-selected={false} onClick={() => go('agents', 'feed')} className="h-7 rounded-full px-4 text-fg-muted hover:text-fg">Agent</button>
    </div>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button variant="ghost" size="icon-sm" aria-label={copied ? 'Copied' : label} onClick={() => {
      navigator.clipboard?.writeText(text).catch(() => {});
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }}>
      {copied ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}

/** ‹ 2 / 3 › for stored answers (Regenerate) or versions (Edit & re-run). */
function Stepper({ label, index, count, onPick, disabled }: { label: string; index: number; count: number; onPick: (n: number) => void; disabled?: boolean }) {
  if (count < 2) return null;
  return (
    <span className="inline-flex items-center text-xs text-fg-subtle" role="group" aria-label={label}>
      <Button variant="ghost" size="icon-sm" aria-label={`Previous ${label.toLowerCase()}`} disabled={disabled || index <= 0} onClick={() => onPick(index - 1)}><ChevronLeft /></Button>
      <span className="tabular-nums">{index + 1} / {count}</span>
      <Button variant="ghost" size="icon-sm" aria-label={`Next ${label.toLowerCase()}`} disabled={disabled || index >= count - 1} onClick={() => onPick(index + 1)}><ChevronRight /></Button>
    </span>
  );
}

const TOOL_STATUS: Record<NonNullable<ToolCallView['status']>, string> = { running: 'Running', pending: 'Needs your approval', done: 'Done', denied: 'Declined', stopped: 'Stopped' };

function ToolCalls({ calls, onDecide }: { calls: ToolCallView[]; onDecide: (approvalId: string, d: 'approve' | 'deny' | 'approve_all') => void }) {
  return (
    <ul aria-label="Tools used" className="flex flex-col gap-1">
      {calls.map((c, i) => (
        <li key={`${c.name}-${i}`} className="rounded-md border border-border bg-surface text-sm">
          <Collapsible>
            <CollapsibleTrigger className="group/tool flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-fg-muted hover:text-fg">
              <Wrench className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{c.name}{c.target ? ` · ${c.target}` : ''}</span>
              <span className={cn('shrink-0 text-xs', c.status === 'pending' ? 'text-warning' : 'text-fg-subtle')}>{TOOL_STATUS[c.status ?? 'done']}</span>
              <ChevronRight className="size-3.5 shrink-0 transition-transform duration-fast group-data-[state=open]/tool:rotate-90" />
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t border-border px-2.5 py-2">
              {c.args && <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">{c.args}</pre>}
              {c.result && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-fg">{c.result}</pre>}
            </CollapsibleContent>
          </Collapsible>
          {c.status === 'pending' && c.provenance?.map((p, i) => (
            <p key={i} role="note" data-testid="tool-approval-provenance" className="border-t border-border px-2.5 py-2 text-xs text-warning">
              {p.unchecked ? t('chat.approval.provenanceUnchecked') : t('chat.approval.provenance', { source: showDirectionControls(p.source || ''), field: showDirectionControls(p.field || '') })}
            </p>
          ))}
          {c.status === 'pending' && c.approvalId && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border px-2.5 py-2">
              <Button size="sm" variant="brand" onClick={() => onDecide(c.approvalId!, 'approve')}>Approve</Button>
              {!c.once && <Button size="sm" variant="secondary" onClick={() => onDecide(c.approvalId!, 'approve_all')}>Allow for this chat</Button>}
              <Button size="sm" variant="ghost" onClick={() => onDecide(c.approvalId!, 'deny')}>Deny</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** C7: the chat is waiting for an answer that was asked before a reload, or in another tab or on another device. */
function WaitingApproval({ chat }: { chat: ChatApi }) {
  const w = chat.approvalsElsewhere;
  if (!w.waiting) return null;
  return (
    <section aria-label="Waiting for your answer" className="flex flex-col gap-2">
      {w.cards.length > 0
        ? <>
            {w.cards.some((c) => c.status === 'pending') && <p role="status" className="text-sm text-fg-muted">Noevia is waiting for your answer before it carries on.</p>}
            <ToolCalls calls={w.cards} onDecide={(id, d) => void w.answer(id, d)} />
          </>
        : <p role="status" className="text-sm text-warning">{t('chat.approval.elsewhere')}</p>}
      {w.error && <p role="alert" className="text-sm text-danger">{w.error}</p>}
    </section>
  );
}

type ChatApi = ReturnType<typeof useChat>;

/** The model's reasoning: open while it thinks, folds itself away once the answer starts, and stays re-openable. */
function ThinkingPanel({ m, live }: { m: Message; live: boolean }) {
  const thinking = live && !m.content;
  // Open while thinking and whenever no answer text exists (a reply that ended mid-thought shows its thoughts);
  // folded once the answer begins. The reader's own toggle wins from then on.
  const noAnswer = !m.content;
  const [open, setOpen] = useState(noAnswer);
  const touched = useRef(false);
  useEffect(() => { if (!touched.current) setOpen(noAnswer); }, [noAnswer]);
  return (
    <Collapsible open={open} onOpenChange={(v) => { touched.current = true; setOpen(v); }}>
      <CollapsibleTrigger className="group/think flex min-h-8 items-center gap-1 text-sm text-fg-subtle hover:text-fg-muted">
        <ChevronRight className="size-3.5 transition-transform duration-fast group-data-[state=open]/think:rotate-90" />
        {thinking ? 'Thinking…' : m.reasoningMs ? `Thought for ${Math.max(1, Math.round(m.reasoningMs / 1000))} seconds` : 'Thoughts'}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1 border-l border-border pl-3 text-sm text-fg-muted"><MarkdownPreview text={m.reasoning ?? ''} /></CollapsibleContent>
    </Collapsible>
  );
}

// Interactions will POST to /api/chat/ui-events once the backend exists; until then they are logged for QA only.
const onUiEvent = (e: UiEvent) => { (window as unknown as { __uiEvents?: UiEvent[] }).__uiEvents?.push(e); };

function AssistantMessage({ m, prev, last, chat, project }: { m: Message; prev?: Message; last: boolean; chat: ChatApi; project?: Project | null }) {
  const live = last && chat.streaming;
  const cutOff = !live && last && (m.interrupted || m.stopped);
  const answers = answerCount(prev);
  const unfinished = useShowUnfinished();
  return (
    <div className="group flex flex-col gap-2" data-role="assistant">
      {m.reasoning && <ThinkingPanel m={m} live={live} />}
      {m.toolCalls && m.toolCalls.length > 0 && <ToolCalls calls={m.toolCalls} onDecide={(id, d) => void chat.decideTool(m.id, id, d).catch(() => undefined)} />}
      {m.warning && <p className="text-sm text-warning">{m.warning}</p>}
      {m.coworkTask && <TaskCard task={m.coworkTask} disabled={chat.streaming} onRetry={() => { if (prev) chat.rerunTask(prev.content, m.coworkTask!.repository); }} />}
      {m.routePending && (
        <div className="flex flex-col gap-2 rounded-md border border-warning p-3 text-sm">
          <span>This message looks sensitive. Where should it go?</span>
          <span className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => void chat.decideRouting(m.id, m.routePending!.id, 'local')}>Keep local</Button>
            <Button size="sm" variant="ghost" onClick={() => void chat.decideRouting(m.id, m.routePending!.id, 'cloud')}>Send to cloud</Button>
          </span>
        </div>
      )}
      {!live && !m.content && !m.error && !cutOff && !(m.toolCalls && m.toolCalls.length > 0) && !m.routePending && !m.paused && !m.ui && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <span className="flex-1">The reply ended without any answer text{m.reasoning ? ' (it stopped while thinking)' : ''}.</span>
          {last && <Button size="sm" variant="secondary" onClick={() => chat.retry(m.id)}><RotateCcw /> Retry</Button>}
        </div>
      )}
      {live && !m.content && !m.reasoning && <p className="text-sm text-fg-subtle animate-pulse">{m.processingStatus || 'Waiting for the model…'}</p>}
      {m.content && (m.error ? <div className="whitespace-pre-wrap break-words text-prose text-fg">{m.content}</div> : <div dir="auto" className="break-words text-prose text-fg"><MarkdownPreview text={m.content} autolink /></div>)}
      {/* The cards are a front-end preview: a click is not sent to the assistant yet (POST /api/chat/ui-events), so the normal view does not offer them. */}
      {m.ui && !m.error && !unfinished && !m.content && <p className="text-sm text-fg-muted">The assistant sent an interactive component that is not available yet.</p>}
      {m.ui && !m.error && unfinished && <GenUi uiId={m.ui.uiId} spec={m.ui.spec} fallback={m.content ? undefined : 'The assistant sent an interactive component that could not be shown.'} onEvent={onUiEvent} />}
      {project && !m.error && m.sources && m.sources.length > 0 && (
        <div role="group" aria-label="Sources" className="flex flex-wrap items-center gap-1.5 text-xs text-fg-subtle">
          <span aria-hidden>Sources</span>
          {sourceChips(m.sources, project.files).map((c) => (
            <span key={c.file} title={c.snippet ? `${c.path}\n${c.snippet}` : c.path} className={cn('rounded-full border border-border px-2 py-0.5 text-fg-muted', c.available ? '' : 'line-through')}>{c.label}</span>
          ))}
        </div>
      )}
      {m.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-danger px-3 py-2 text-sm text-danger">
          <span className="flex-1">{m.failure || m.content || 'The reply could not be finished.'}</span>
          {last && <Button size="sm" variant="secondary" onClick={() => chat.retry(m.id)}><RotateCcw /> Retry</Button>}
        </div>
      )}
      {cutOff && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <span className="flex-1">{m.stopped ? 'You stopped this reply.' : t('chat.interrupted.note')}</span>
          <Button size="sm" variant="secondary" onClick={() => chat.retry(m.id)}><RotateCcw /> {t('chat.interrupted.retry')}</Button>
          {m.content && <Button size="sm" variant="secondary" onClick={chat.continueReply}><Play /> {t('chat.interrupted.continue')}</Button>}
        </div>
      )}
      {m.routingDecision && !live && !m.error && <RouteWhy decision={m.routingDecision} />}
      {!live && (
        <div className="flex items-center gap-1 opacity-0 transition-opacity duration-fast group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 max-md:opacity-100">
          {m.content && <CopyButton text={m.content} />}
          {last && !m.error && !m.coworkTask && <Button variant="ghost" size="icon-sm" aria-label="Regenerate" onClick={() => chat.regenerate(m.id)}><RotateCcw /></Button>}
          {prev && <Stepper label="Answer" index={prev.answer ?? 0} count={answers} onPick={(n) => chat.chooseAnswer(prev.id, n)} disabled={chat.streaming} />}
          <span className="ml-1 truncate text-xs text-fg-subtle">{[m.senderLabel ? senderLabelText(t, m.senderLabel) : '', statsLine(m)].filter(Boolean).join(' · ')}</span>
        </div>
      )}
    </div>
  );
}

function UserMessage({ m, chat }: { m: Message; chat: ChatApi }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.content);
  const versions = branchCount(m);
  if (editing) {
    return (
      <div className="ml-auto flex w-full max-w-4/5 flex-col gap-2 rounded-lg bg-elevated p-3">
        <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Edit message" autoFocus rows={3}
          onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!draft.trim() || chat.streaming) return; setEditing(false); chat.editAndRerun(m.id, draft); } }} />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setDraft(m.content); }}>Cancel</Button>
          <Button size="sm" variant="brand" disabled={!draft.trim() || chat.streaming} onClick={() => { setEditing(false); chat.editAndRerun(m.id, draft); }}>Save &amp; re-run</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="group ml-auto flex max-w-4/5 flex-col items-end gap-1" data-role="user">
      <AttachmentChips names={m.files ?? []} label="Files attached to this message" />
      <div dir="auto" className="forced-outline animate-message-in whitespace-pre-wrap break-words rounded-lg bg-elevated px-4 py-2 text-base">{m.content}</div>
      <div className="flex items-center gap-1 opacity-0 transition-opacity duration-fast group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 max-md:opacity-100">
        <Stepper label="Version" index={m.branch ?? 0} count={versions} onPick={(n) => chat.chooseVersion(m.id, n)} disabled={chat.streaming} />
        <CopyButton text={m.content} />
        <Button variant="ghost" size="icon-sm" aria-label="Edit and re-run" disabled={chat.streaming} onClick={() => { setDraft(m.content); setEditing(true); }}><Pencil /></Button>
      </div>
    </div>
  );
}

export function ChatSurface() {
  const { layout, isMobile } = useShell();
  const { user } = useSession();
  const { chats, projects, loaded, refresh, patchChat } = useWorkspace();
  const sub = useSubroute();
  const [freshId, setFreshId] = useState(uid);
  // C27: a new session started from a chat that had messages (to switch Chat/Task) keeps the project and mode it was started for.
  const [fresh, setFresh] = useState<{ chatId: string; projectId: string | null; mode: ChatMode } | null>(null);
  const keepFresh = useRef(false);
  useEffect(() => { if (!sub) { if (keepFresh.current) keepFresh.current = false; else setFreshId(uid()); } }, [sub]);
  const chatId = sub || freshId;
  const freshHere = fresh && fresh.chatId === chatId ? fresh : null;
  // C23: a new chat that has no address yet keeps its half-typed message under one shared key.
  const draftKey = sub || 'new-chat';
  const row = chats.find((c) => c.id === chatId) ?? null;
  // A chat started from a project page is filed in that project from its first message.
  const [started] = useState(() => peekProjectChat(chatId));
  const chat = useChat(chatId, row, !!sub && !started, started?.projectId ?? freshHere?.projectId ?? null);
  // C17: chat organising (suggested project and tags) is the server's switch; off means no request of its own.
  const framing = useFeature('chatFraming').on;
  const frame = useChatFrame(framing);
  const sendRef = useRef(chat.send);
  sendRef.current = chat.send;
  const suggestRef = useRef(frame.suggest);
  suggestRef.current = frame.suggest;
  useEffect(() => { const s = takeProjectChat(chatId); if (s) { void suggestRef.current(chatId, s.text, s.projectId); void sendRef.current(s.text); } }, [chatId]);
  const project = projects.find((p) => p.id === row?.projectId) ?? null;
  // Files attached to a message: into the open project, or (free chat) the chat's own storage. A chat started from a project page is already in it.
  const attachProject = project ?? projects.find((p) => p.id === (started?.projectId ?? freshHere?.projectId)) ?? null;
  const attachments = useChatAttachments(chatId, attachProject, refresh);
  const drop = useFileDrop((files) => void attachments.addFiles(files.map((f) => { const n = pastedName(f); return n === f.name ? f : new File([f], n, { type: f.type }); })), chat.streaming || attachments.busy);
  // The top bar has no centre slot on phones, so the segment stays under the composer there.
  // The Chat | Agent segment is only a link to Agents, not a mode: it belongs to the unfinished features.
  const unfinished = useShowUnfinished();
  const segmentInTopbar = unfinished && layout.modeSwitch === 'topbar' && !isMobile;
  const { messages } = chat;
  // C28: a skill pinned to the next message. Reset when the chat or its project changes, after a send, and when the skill is no longer offered.
  const [skillPin, setSkillPin] = useState('');
  const skillOptions = useSkillPinOptions(project?.id ?? null, `${project?.updatedAt ?? ''}:${chat.streaming}`, true);
  useEffect(() => { setSkillPin(''); }, [chatId, project?.id]);
  useEffect(() => { if (skillPin && !skillOptions.some((o) => o.value === skillPin)) setSkillPin(''); }, [skillOptions, skillPin]);
  // C27: Chat or Task for the next message (administrators, code harness on, inside a project).
  const taskProjectId = row?.projectId ?? started?.projectId ?? freshHere?.projectId ?? null;
  const access = useTaskAccess(taskProjectId);
  const [askedMode, setAskedMode] = useState<ChatMode | undefined>(undefined);
  useEffect(() => { setAskedMode(undefined); }, [chatId]);
  const mode = modeWithAccess(sessionMode(row?.mode, askedMode ?? freshHere?.mode), access);
  const [repoChoice, setRepoChoice] = useState<string | null>(null);
  const repository = repoChoice && access.repositories.includes(repoChoice) ? repoChoice : access.repositories[0] ?? null;
  const [confirmMode, setConfirmMode] = useState<ChatMode | null>(null);
  const chooseMode = (next: ChatMode) => {
    if (next === mode) return;
    if (switchNeedsNewSession(messages.length, mode, next)) { setConfirmMode(next); return; }
    setAskedMode(next);
    if (row) void patchChat(row, { mode: next }).catch(() => undefined);
  };
  const startNewSession = (next: ChatMode) => {
    setConfirmMode(null);
    const id = uid();
    keepFresh.current = true;
    setFresh({ chatId: id, projectId: taskProjectId, mode: next });
    setFreshId(id);
    go('chat');
  };
  const context = useContextMeter(chatId, project?.id ?? null, messages, chat.streaming);

  const viewport = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  const stick = useRef(true);
  const onScroll = () => {
    const el = viewport.current;
    if (!el) return;
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = end;
    setAtEnd(end);
  };
  const jump = () => { viewport.current?.scrollTo({ top: viewport.current.scrollHeight, behavior: 'smooth' }); stick.current = true; };
  useEffect(() => { if (stick.current && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight; }, [messages]);
  useEffect(() => { stick.current = true; setAtEnd(true); }, [chatId]);
  // Something in the transcript grows after it was drawn (a task card loading its status, an image): stay at the end if the reader was there.
  useEffect(() => {
    const el = viewport.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight; });
    for (const child of Array.from(el.children)) watch.observe(child);
    return () => watch.disconnect();
  }, [messages.length === 0, chat.loading]);
  // A rotation or window resize rewraps the text: stay at the end if the reader was there.
  useEffect(() => {
    const onResize = () => { if (stick.current && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight; };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const send = (text: string, turn?: { files: string[]; turnImageIds: string[]; toolboxes?: string[] }) => {
    // A new chat gets its address now, without a remount, so its reply keeps streaming.
    if (!sub) window.history.replaceState(null, '', `#/chat/${chatId}`);
    stick.current = true;
    // C27: a Task starts a coding task in the chosen repository instead of a chat reply. A Task that cannot run is sent as Chat, with a note.
    const decision = decideDispatch({ mode, harnessEnabled: access.harnessEnabled, canUseCode: access.canUseCode, projectId: taskProjectId, repository });
    if (decision.harness === 'cowork' && repository && taskProjectId) { void chat.sendTask(text, repository, taskProjectId); return; }
    // C17: a new chat's first message also asks for a suggested project and tags; it never delays the reply.
    if (messages.length === 0) void frame.suggest(chatId, text, project?.id ?? started?.projectId ?? null);
    void chat.send(text, undefined, { ...turn, ...(skillPin ? { skill: skillPin as SkillPin } : {}), ...(decision.notice ? { notice: decision.notice } : {}) });
    setSkillPin('');
  };

  const empty = messages.length === 0 && !chat.loading;
  // C31: a server with no model installed says why a first reply cannot start, once and plainly (a failed read says nothing).
  const [noModel, setNoModel] = useState(false);
  useEffect(() => {
    if (!empty) return;
    let live = true;
    fetchInstalledModels().then((rows) => { if (live) setNoModel(Array.isArray(rows) && rows.length === 0); }).catch(() => { if (live) setNoModel(false); });
    return () => { live = false; };
  }, [empty]);
  const missing = !!sub && loaded && !row && !chat.loading && messages.length === 0;
  const transcript = () => messages.map((m) => `**${m.role === 'user' ? 'You' : `Noevia${m.senderLabel ? ` (${m.senderLabel})` : ''}`}**\n\n${m.content}`).join('\n\n');
  // Pin, rename, export and move live in the chat's rail menu; the header keeps only Copy chat.
  const chatActions = messages.length === 0 ? null : <>{framing && row && <ChatLinks chat={row} chats={chats} onOpen={(id) => go('chat', id)} />}<CopyButton text={transcript()} label="Copy chat" /></>;
  const title = row?.title || (empty ? 'New chat' : messages.find((m) => m.role === 'user')?.content.slice(0, 60) || 'Chat');

  return (
    <SurfaceLayout title={title} actions={chatActions} center={segmentInTopbar ? <ModeSegment /> : undefined} bare>
      <div className="relative flex min-h-0 flex-1 flex-col" data-drop={drop.over || undefined} {...(missing ? {} : drop.dropProps)}>
      {missing ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-fg-muted">
          <p>This chat is not in your lists (it may have been deleted).</p>
          <Button variant="secondary" onClick={() => go('chat')}>Start a new chat</Button>
        </div>
      ) : empty ? (
        <ScrollArea className="flex-1">
          <div className="relative flex flex-col items-center px-4 pt-greeting pb-8">
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-ambient" />
            <Column width="composer" className="relative flex flex-col items-center gap-5 px-0">
              <NoeviaMark className="size-9 text-fg" />
              <h1 className="-mt-2 text-center text-balance font-display font-display-greeting text-display text-fg">{greeting(user.displayName || user.username)}</h1>
              {noModel && (
                <p role="status" className="-mt-2 text-center text-sm text-fg-muted">
                  No model is installed on this server yet, so replies cannot start.{' '}
                  {user.role === 'admin'
                    ? <button type="button" className="underline underline-offset-2 hover:text-fg" onClick={() => go('engine')}>Open Engine to add one</button>
                    : 'Ask an administrator to add one.'}
                </p>
              )}
              <Composer placeholder="How can I help you today?" onSend={send} project={project} attachments={attachments} tools={mode === 'chat' ? { projectId: project?.id ?? null } : undefined} draftKey={draftKey} skillPin={{ options: skillOptions, value: skillPin, onChange: setSkillPin }} chips={<ModeToggle mode={mode} access={access} projectId={taskProjectId} disabled={chat.streaming || context.busy} onChoose={chooseMode} />} inline={<ModeCaption mode={mode} access={access} projectId={taskProjectId} repository={repository} disabled={chat.streaming} onRepository={setRepoChoice} />} />
              {unfinished && layout.modeSwitch !== 'hidden' && !segmentInTopbar && <ModeSegment />}
              {layout.suggestions === 'show' && <ul aria-label="Suggestions" className="flex w-full flex-col gap-0.5 px-1 pt-2">
                {(unfinished ? SUGGESTIONS : STARTERS).map((g) => {
                  const Icon = SUGGESTION_ICON[g.icon];
                  return (
                    <li key={g.id}>
                      <button
                        type="button"
                        onClick={() => send(g.text)}
                        className="group flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-base text-fg-muted transition-colors duration-instant hover:bg-hover hover:text-fg"
                      >
                        <Icon className="size-4 shrink-0 text-fg-subtle transition-colors duration-instant group-hover:text-fg-muted" strokeWidth={1.75} />
                        <span className="min-w-0 flex-1">{g.text}</span>
                        {unfinished && <Badge variant="outline">Sample</Badge>}
                        <ArrowUpRight className="size-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity duration-fast group-hover:opacity-100" strokeWidth={1.75} />
                      </button>
                    </li>
                  );
                })}
              </ul>}
            </Column>
          </div>
        </ScrollArea>
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <h1 className="sr-only">{title}</h1>
            <ScrollArea className="flex-1" viewportRef={viewport} onViewportScroll={onScroll}>
              <Column className="flex flex-col gap-6 py-8">
                {chat.loading && <p className="text-sm text-fg-subtle">Loading chat…</p>}
                {messages.map((m, i) => m.role === 'user' ? (
                  <div key={m.id} className="flex flex-col gap-3">
                    <UserMessage m={m} chat={chat} />
                    {i === 0 && framing && frame.drafts[chatId] && (
                      <FrameChips draft={frame.drafts[chatId]} projects={chatDestinations(projects).map((p) => ({ id: p.id, name: p.name }))}
                        onAction={(a) => frame.act(chatId, a)} onAccept={(tagText) => { const d = frame.drafts[chatId]; if (d) void frame.accept(chatId, d, tagText); }} />
                    )}
                  </div>
                ) : (
                  <AssistantMessage key={m.id} m={m} prev={messages[i - 1]?.role === 'user' ? messages[i - 1] : undefined} last={i === messages.length - 1} chat={chat} project={project} />
                ))}
                <WaitingApproval chat={chat} />
              </Column>
            </ScrollArea>
            {!atEnd && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
                <Button variant="secondary" size="sm" className="pointer-events-auto rounded-full shadow-raised" onClick={jump}><ArrowDown /> {t('chat.jumpToLatest')}</Button>
              </div>
            )}
          </div>
          {chat.saveError && <p role="status" className="px-4 pb-1 text-center text-xs text-danger">{chat.saveError}</p>}
          <Column width="composer" className="pb-4 print:hidden"><ContextMeter state={context} /><Composer onSend={send} streaming={chat.streaming} onStop={chat.stop} busy={context.busy} project={project} attachments={attachments} tools={mode === 'chat' ? { projectId: project?.id ?? null } : undefined} draftKey={draftKey} skillPin={{ options: skillOptions, value: skillPin, onChange: setSkillPin }} chips={<ModeToggle mode={mode} access={access} projectId={taskProjectId} disabled={chat.streaming || context.busy} onChoose={chooseMode} />} inline={<ModeCaption mode={mode} access={access} projectId={taskProjectId} repository={repository} disabled={chat.streaming} onRepository={setRepoChoice} />} /></Column>
        </>
      )}
      {drop.over && (
        <div aria-hidden className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border border-dashed border-brand bg-surface/80 text-sm text-fg">
          Drop files or pictures to attach them to your next message
        </div>
      )}
      </div>
      <AlertDialog open={confirmMode !== null} onOpenChange={(o) => { if (!o) setConfirmMode(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start a new {confirmMode ? MODE_LABELS[confirmMode].label : ''} session?</AlertDialogTitle>
            <AlertDialogDescription>{confirmMode ? MODE_LABELS[confirmMode].label : ''} runs differently from {MODE_LABELS[mode].label}, so it cannot carry on this conversation. A new session starts empty in the same project; this conversation stays as it is.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep {MODE_LABELS[mode].label}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmMode) startNewSession(confirmMode); }}>Start new session</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SurfaceLayout>
  );
}
