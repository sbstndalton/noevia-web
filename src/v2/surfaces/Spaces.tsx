import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, FolderOpen, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Column, SurfaceLayout } from '../shell/SurfaceLayout';
import { goPath, useHashParts } from '../shell/routes';
import { useSpaceList } from '../data/spaces-data';
import { SpacePageEditorRoute } from './SpacePageEditor';
import { BackLink, ConfirmDelete, markFresh, NameDialog, Notice } from './space-parts';
import { codeOf, pageCountText, spaceActionText, statusOf, UNTITLED, validId } from '../lib/spaces-model';
import { bytesText } from '../lib/spaces-model';
import { createPage, createSpace, deleteSpace, listPages, renameSpace, type PageRow, type Space } from '../../shared/spaces-api';
import { PAGE_LIST_LIMIT, PAGE_SEARCH_MAX, searchQuery } from '../../shared/spaces-limits';
import { pageName, relativeTime } from '../../shared/spaces-format';

// Spaces (H1): folders of pages that you and your coworkers can write in. Routes: #/spaces (the library), #/spaces/<space> (its pages), #/spaces/<space>/<page> (the editor).
// The data modules (spaces-api, spaces-limits, spaces-format) are classic's pure ones; every screen and every sentence is v2's own.

const SEARCH_DELAY_MS = 300;
const when = (ts: number) => relativeTime(ts, undefined);

export function SpacesSurface() {
  const [spaceId, pageId] = useHashParts();
  const spaces = useSpaceList();
  const space = validId(spaceId) ? spaces.list?.spaces.find((s) => s.id === spaceId) : undefined;
  const openSpace = useCallback((id: string) => goPath('spaces', id), []);
  const library = useCallback(() => goPath('spaces'), []);

  let body;
  if (!spaceId) body = <Library state={spaces} onOpen={openSpace} />;
  else if (spaces.status === 'loading') body = <p role="status" className="py-6 text-sm text-fg-subtle">Loading your Spaces…</p>;
  else if (spaces.status === 'failed') body = <Notice alert title="Spaces could not be loaded" action={<Button variant="outline" onClick={spaces.reload}>Try again</Button>}>Your Spaces are still there. Check the connection and try again.</Notice>;
  else if (!space) body = <Notice title="This Space is not available" action={<Button variant="brand" onClick={library}>All Spaces</Button>}>It may have been deleted, or the link belongs to a different account.</Notice>;
  else if (pageId && validId(pageId)) body = <SpacePageEditorRoute key={`${space.id}/${pageId}`} space={space} pageId={pageId} />;
  else body = <SpacePages key={space.id} space={space} revision={spaces.list?.revision ?? 0} reloadSpaces={spaces.reload} />;

  return (
    <SurfaceLayout title="Spaces">
      <Column width="page" className="flex min-w-0 flex-col gap-6 py-10">{body}</Column>
    </SurfaceLayout>
  );
}

// ── The library ───────────────────────────────────────────────────────────────────────────────

function Library({ state, onOpen }: { state: ReturnType<typeof useSpaceList>; onOpen: (id: string) => void }) {
  const [creating, setCreating] = useState(false);
  const spaces = state.list?.spaces ?? [];
  const create = async (name: string) => {
    try { const made = await createSpace(name); state.reload(); onOpen(made.id); }
    catch (e) { throw new Error(spaceActionText(e)); }
  };
  const newButton = <Button variant="brand" onClick={() => setCreating(true)}><Plus /> New Space</Button>;
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-display">Spaces</h1>
        <p className="text-base text-fg-muted">Folders of pages that you and your coworkers can write in.</p>
      </div>
      {state.status === 'ready' && spaces.length > 0 && <div className="flex">{newButton}</div>}
      {state.status === 'loading' && <p role="status" className="text-sm text-fg-subtle">Loading your Spaces…</p>}
      {state.status === 'failed' && <Notice alert title="Spaces could not be loaded" action={<Button variant="outline" onClick={state.reload}>Try again</Button>}>Your Spaces are still there. Check the connection and try again.</Notice>}
      {state.status === 'ready' && spaces.length === 0 && <Notice title="No Spaces yet" action={newButton}>A Space is a folder of pages. Create one to start writing.</Notice>}
      {state.status === 'ready' && spaces.length > 0 && (
        <ul aria-label="Your Spaces" className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {spaces.map((s) => <SpaceCard key={s.id} space={s} revision={state.list?.revision ?? 0} reload={state.reload} onOpen={onOpen} />)}
        </ul>
      )}
      {creating && <NameDialog title="New Space" confirmLabel="Create Space" initial="" onSubmit={create} onClose={() => setCreating(false)} />}
    </>
  );
}

const SpaceCard = memo(function SpaceCard({ space, revision, reload, onOpen }: { space: Space; revision: number; reload: () => void; onOpen: (id: string) => void }) {
  return (
    <li className="min-w-0">
      <Card className="h-full gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <FolderOpen className="mt-0.5 size-5 shrink-0 text-brand" strokeWidth={1.75} aria-hidden />
          <button type="button" aria-label={`Open ${space.name}`} onClick={() => onOpen(space.id)} className="min-w-0 flex-1 break-words text-left text-base font-medium text-fg outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{space.name}</button>
        </div>
        <p className="text-xs text-fg-subtle">Updated {when(space.updatedAt)}</p>
        <SpaceActions space={space} revision={revision} reload={reload} />
      </Card>
    </li>
  );
});

/** Rename and delete for one Space. A delete of a Space that still holds pages says so first and sends `withPages`; a write answered 409 `stale_revision`
 *  reloads the list and says so (nothing is lost: the person tries again on the fresh list). */
function SpaceActions({ space, revision, reload, onDeleted }: { space: Space; revision: number; reload: () => void; onDeleted?: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState<null | { withPages: boolean }>(null);
  const [message, setMessage] = useState('');
  const refused = (e: unknown): string => { if (codeOf(e) === 'stale_revision') reload(); return spaceActionText(e); };
  const askDelete = async () => {
    setMessage('');
    try { setConfirm({ withPages: (await listPages(space.id, { limit: 1 })).pages.length > 0 }); }
    catch (e) { setMessage(refused(e)); }
  };
  const remove = async () => {
    const withPages = confirm?.withPages ?? false;
    setConfirm(null);
    try { await deleteSpace(space.id, revision, withPages); onDeleted?.(); reload(); }
    catch (e) {
      // The Space gained a page since we looked: ask again, now with the pages in the question.
      if (statusOf(e) === 409 && codeOf(e) !== 'stale_revision' && !withPages) { setConfirm({ withPages: true }); return; }
      setMessage(refused(e));
    }
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" aria-label={`Rename ${space.name}`} onClick={() => setRenaming(true)}><Pencil /> Rename</Button>
        <Button size="sm" variant="ghost" aria-label={`Delete ${space.name}`} onClick={() => void askDelete()}><Trash2 /> Delete</Button>
      </div>
      {message && <p role="alert" className="text-sm text-danger">{message}</p>}
      {renaming && <NameDialog title="Rename Space" confirmLabel="Save name" initial={space.name} onClose={() => setRenaming(false)}
        onSubmit={async (name) => { try { await renameSpace(space.id, name, revision); reload(); } catch (e) { throw new Error(refused(e)); } }} />}
      {confirm && <ConfirmDelete title={`Delete “${space.name}”?`} confirmLabel="Delete Space" onCancel={() => setConfirm(null)} onConfirm={() => void remove()}
        body={confirm.withPages ? 'This Space still has pages. Deleting it deletes them too, and that cannot be undone.' : 'This Space has no pages. It will be deleted.'} />}
    </>
  );
}

// ── One Space's pages ─────────────────────────────────────────────────────────────────────────

function SpacePages({ space, revision, reloadSpaces }: { space: Space; revision: number; reloadSpaces: () => void }) {
  const [raw, setRaw] = useState('');
  const [typed, setTyped] = useState('');
  const [rows, setRows] = useState<PageRow[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [failed, setFailed] = useState<'load' | 'search' | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const search = searchQuery(typed);
  const q = search.kind === 'ok' ? search.q : '';

  useEffect(() => { heading.current?.focus(); }, [space.id]);
  // The box is debounced; the request follows the debounced text, so typing sends one request, not one per key.
  useEffect(() => { const id = setTimeout(() => setTyped(raw), SEARCH_DELAY_MS); return () => clearTimeout(id); }, [raw]);
  useEffect(() => {
    // Over the limit nothing is sent: the server would refuse it and the screen would read that as "no match".
    if (search.kind === 'too-long') { setFailed(null); return; }
    const controller = new AbortController();
    setFailed(null);
    listPages(space.id, { q: q || undefined, limit: PAGE_LIST_LIMIT, signal: controller.signal })
      .then((r) => { setRows(r.pages); setTruncated(r.truncated); })
      .catch(() => { if (!controller.signal.aborted) setFailed(q ? 'search' : 'load'); });
    return () => controller.abort();
  }, [space.id, q, search.kind, attempt]);

  const openPage = useCallback((id: string) => goPath('spaces', space.id, id), [space.id]);
  const newPage = async () => {
    setCreating(true); setCreateError('');
    try { const page = await createPage(space.id, UNTITLED); markFresh(page.id); openPage(page.id); }
    catch (e) { setCreateError(spaceActionText(e)); setCreating(false); }
  };

  const searching = search.kind !== 'none';
  const shown = useMemo(() => (search.kind === 'too-long' ? [] : rows ?? []), [rows, search.kind]);
  const loading = rows === null && failed === null && search.kind !== 'too-long';
  const newButton = <Button variant="brand" disabled={creating} onClick={() => void newPage()}><Plus /> New page</Button>;

  return (
    <>
      <BackLink label="All Spaces" onClick={() => goPath('spaces')} />
      <div className="flex flex-col gap-2">
        <h1 ref={heading} tabIndex={-1} className="break-words font-display text-display outline-none">{space.name}</h1>
        <SpaceActions space={space} revision={revision} reload={reloadSpaces} onDeleted={() => goPath('spaces')} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-control min-w-0 flex-1 items-center gap-2 rounded-md border border-border px-3 focus-within:border-brand">
          <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden />
          <Input type="search" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="Search pages" aria-label="Search pages" aria-invalid={search.kind === 'too-long'} className="h-auto min-w-0 border-0 px-0" />
        </label>
        {newButton}
      </div>
      {search.kind === 'too-long' && <p role="alert" className="text-sm text-danger">Search for at most {PAGE_SEARCH_MAX} characters.</p>}
      {createError && <p role="alert" className="text-sm text-danger">{createError}</p>}
      {failed === 'search' && <p role="alert" className="text-sm text-danger">The search did not work. Try again.</p>}
      {truncated && <p role="status" className="text-sm text-fg-muted">{searching ? 'Only the first matches are shown. Narrow the search to see the rest.' : `Showing the first ${shown.length} pages. Use search to find the rest.`}</p>}

      {failed === 'load' && rows === null ? (
        <Notice alert title="Pages could not be loaded" action={<Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>Your pages are still there. Check the connection and try again.</Notice>
      ) : loading ? (
        <p role="status" className="text-sm text-fg-subtle">Loading pages…</p>
      ) : search.kind === 'too-long' ? null : shown.length === 0 ? (
        searching
          ? <Notice title="No matching pages" action={<Button variant="outline" onClick={() => { setRaw(''); setTyped(''); }}>Clear search</Button>}>Nothing in this Space matches “{q}”.</Notice>
          : <Notice title="No pages yet" action={newButton}>Create the first page in this Space.</Notice>
      ) : (
        <section aria-label={searching ? 'Matching pages' : 'Pages'} className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-medium text-fg-muted">{searching ? 'Matching pages' : 'Pages'} · {pageCountText(shown.length)}</h2>
          <ul className="flex min-w-0 flex-col gap-2">
            {shown.map((p) => <PageItem key={p.id} page={p} onOpen={openPage} />)}
          </ul>
        </section>
      )}
    </>
  );
}

const PageItem = memo(function PageItem({ page, onOpen }: { page: PageRow; onOpen: (id: string) => void }) {
  return (
    <li className="min-w-0">
      <button type="button" onClick={() => onOpen(page.id)} className="flex w-full min-w-0 flex-col items-start gap-1 rounded-lg border border-border bg-surface p-3 text-left outline-none transition-colors duration-instant hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex w-full min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden /><span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{pageName(page.title, UNTITLED)}</span></span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
          <span>Edited {when(page.updatedAt)}</span><span>{bytesText(page.bytes)}</span>
          {page.savedBy !== 'you' && <Badge variant="outline">Written by a coworker</Badge>}
        </span>
      </button>
    </li>
  );
});
