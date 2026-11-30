import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { MessageCircle, Plus, Settings as SettingsIcon } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Composer } from '../components/Composer';
import { Column, SurfaceLayout } from '../shell/SurfaceLayout';
import { go, goPath, useHashParts } from '../shell/routes';
import { useSpaceList } from '../data/spaces-data';
import { shortAge, useWorkspace } from '../data/workspace';
import { queueProjectChat } from '../data/new-chat';
import { uid } from '../data/use-chat';
import { listSpecialists, readSpecialist, type Specialist, type SpecialistList } from '../../shared/specialists-api';
import { statusOf, validId } from '../lib/spaces-model';
import { COWORKER_LOAD_FAILED, statusLine } from '../lib/coworkers-model';
import { BackLink, Notice } from './space-parts';
import { CoworkerForm, type CoworkerRecord } from './CoworkerForm';
import { CoworkerMark } from './CoworkerMark';

// Coworkers (H2): named assistants with their own instructions, tools and default Space, each with a conversation. Routes: #/coworkers (the list) and
// #/coworkers/<id> (one coworker: its settings, a box to message it, its chats and the Spaces it may write to). The server keeps the coworker's own
// conversation and a backing project; a chat started here is filed in that project, so it opens as an ordinary chat that carries the coworker's instructions.

export function CoworkersSurface() {
  const [id] = useHashParts();
  return (
    <SurfaceLayout title="Coworkers">
      <Column width="page" className="flex min-w-0 flex-col gap-6 py-10">
        {id ? (validId(id) ? <CoworkerPage key={id} id={id} /> : <Missing />) : <CoworkerList />}
      </Column>
    </SurfaceLayout>
  );
}

function Missing() {
  return <><BackLink label="All coworkers" onClick={() => goPath('coworkers')} /><Notice title="This coworker is not available" action={<Button variant="brand" onClick={() => goPath('coworkers')}>All coworkers</Button>}>It may have been deleted, or the link belongs to a different account.</Notice></>;
}

// ── The list ──────────────────────────────────────────────────────────────────────────────────

function CoworkerList() {
  const [list, setList] = useState<SpecialistList | null>(null);
  const [state, setState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const spaces = useSpaceList();
  useEffect(() => {
    const c = new AbortController();
    listSpecialists(c.signal).then((l) => { setList(l); setState('ready'); }).catch(() => { if (!c.signal.aborted) setState((s) => (s === 'ready' ? s : 'failed')); });
    return () => c.abort();
  }, [attempt]);
  const items = list?.specialists ?? [];
  const open = useCallback((id: string) => goPath('coworkers', id), []);
  const newButton = <Button variant="brand" onClick={() => setCreating(true)}><Plus /> New coworker</Button>;
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-display">Coworkers</h1>
        <p className="text-base text-fg-muted">Teammates with their own instructions, tools and Spaces. Each keeps one continuing conversation.</p>
      </div>
      {state === 'ready' && items.length > 0 && <div className="flex">{newButton}</div>}
      {state === 'loading' && <p role="status" className="text-sm text-fg-subtle">Loading your coworkers…</p>}
      {state === 'failed' && <Notice alert title={COWORKER_LOAD_FAILED} action={<Button variant="outline" onClick={() => { setState('loading'); setAttempt((n) => n + 1); }}>Try again</Button>}>Your coworkers are still there. Check the connection and try again.</Notice>}
      {state === 'ready' && items.length === 0 && <Notice title="No coworkers yet" action={newButton}>A coworker has a name, instructions and the Spaces it may write to. Create one to start.</Notice>}
      {state === 'ready' && items.length > 0 && (
        <ul aria-label="Your coworkers" className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((c) => <CoworkerCard key={c.id} coworker={c} spaces={spaces.list?.spaces ?? null} onOpen={open} />)}
        </ul>
      )}
      {creating && <CoworkerForm mode={{ kind: 'create' }} spaces={spaces.list?.spaces ?? null} onClose={() => setCreating(false)} onSaved={(r) => { setAttempt((n) => n + 1); open(r.specialist.id); }} />}
    </>
  );
}

const CoworkerCard = memo(function CoworkerCard({ coworker: c, spaces, onOpen }: { coworker: Specialist; spaces: { id: string; name: string }[] | null; onOpen: (id: string) => void }) {
  return (
    <li className="min-w-0">
      <Card className="h-full gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <CoworkerMark coworker={c} />
          <button type="button" aria-label={`Open ${c.name}`} onClick={() => onOpen(c.id)} className="min-w-0 flex-1 truncate text-left text-base font-medium text-fg outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{c.name}</button>
        </div>
        <p className="text-xs text-fg-subtle">{statusLine(c, spaces)}</p>
      </Card>
    </li>
  );
});

// ── One coworker ──────────────────────────────────────────────────────────────────────────────

function CoworkerPage({ id }: { id: string }) {
  const [record, setRecord] = useState<CoworkerRecord | null>(null);
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const spaces = useSpaceList();
  const { projects } = useWorkspace();
  useEffect(() => {
    const c = new AbortController();
    setProblem(null);
    readSpecialist(id, c.signal).then(setRecord).catch((e: unknown) => { if (!c.signal.aborted) setProblem(statusOf(e) === 404 ? 'missing' : 'failed'); });
    return () => c.abort();
  }, [id, attempt]);

  const c = record?.specialist ?? null;
  const project = useMemo(() => (c?.projectId ? projects.find((p) => p.id === c.projectId) ?? null : null), [c?.projectId, projects]);
  const chats = useMemo(() => [...(project?.chats ?? [])].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 12), [project]);
  const grants = useMemo(() => (c ? c.spaces.map((sid) => ({ id: sid, name: spaces.list?.spaces.find((s) => s.id === sid)?.name })) : []), [c, spaces.list]);

  if (problem === 'missing') return <Missing />;
  if (problem === 'failed') return <><BackLink label="All coworkers" onClick={() => goPath('coworkers')} /><Notice alert title={COWORKER_LOAD_FAILED} action={<Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>Your coworker is still there. Check the connection and try again.</Notice></>;
  if (!c || !record) return <p role="status" className="py-6 text-sm text-fg-subtle">Loading the coworker…</p>;

  const projectId = c.projectId;
  return (
    <>
      <BackLink label="All coworkers" onClick={() => goPath('coworkers')} />
      <header className="flex min-w-0 flex-wrap items-center gap-3">
        <CoworkerMark coworker={c} large />
        <div className="min-w-0 flex-1">
          <h1 className="break-words font-display text-display">{c.name}</h1>
          <p className="text-sm text-fg-muted">{statusLine(c, spaces.list?.spaces ?? null)}</p>
        </div>
        <Button variant="outline" aria-label={`Settings for ${c.name}`} onClick={() => setEditing(true)}><SettingsIcon /> Settings</Button>
      </header>
      <p className="line-clamp-4 break-words text-sm text-fg-muted">{c.brief || 'No instructions yet. Open Settings to tell this coworker how to work.'}</p>

      <section aria-label={`Message ${c.name}`} className="flex min-w-0 flex-col gap-2">
        <h2 className="text-sm font-medium text-fg">Message {c.name}</h2>
        {projectId ? (
          <>
            <Composer placeholder={`Ask ${c.name}…`} project={project} onSend={(text) => { const chatId = uid(); queueProjectChat({ chatId, projectId, text }); go('chat', chatId); }} />
            {c.chatId && <div><Button variant="outline" size="sm" onClick={() => go('chat', c.chatId!)}><MessageCircle /> Open the ongoing conversation</Button></div>}
          </>
        ) : <Notice title="The conversation is not ready yet">The conversation with this coworker is made by the server. Its settings are saved and will be used then.</Notice>}
      </section>

      {chats.length > 0 && (
        <section aria-label={`Chats with ${c.name}`} className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-medium text-fg">Chats with {c.name}</h2>
          <ul className="flex min-w-0 flex-col gap-1">
            {chats.map((chat) => (
              <li key={chat.id} className="min-w-0">
                <button type="button" onClick={() => go('chat', chat.id)} className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm text-fg outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0 flex-1 truncate">{chat.title || 'Untitled chat'}</span>
                  <span className="shrink-0 text-xs text-fg-subtle">{shortAge(chat.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {grants.length > 0 && (
        <section aria-label="Spaces it may write to" className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-medium text-fg">Spaces it may write to</h2>
          <ul className="flex min-w-0 flex-wrap gap-2">
            {grants.map((g) => (
              <li key={g.id} className="min-w-0 max-w-full">
                {g.name ? <Button variant="outline" size="sm" className="max-w-full" onClick={() => goPath('spaces', g.id)}><span className="truncate">{g.name}</span></Button> : <span className="text-sm text-fg-subtle">A Space that is no longer there</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing && <CoworkerForm mode={{ kind: 'edit', record }} spaces={spaces.list?.spaces ?? null} onClose={() => setEditing(false)} onSaved={setRecord} onDeleted={() => goPath('coworkers')} />}
    </>
  );
}
