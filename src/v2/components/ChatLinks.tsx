import { useMemo } from 'react';
import { Link2, MessageCircle } from 'lucide-react';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { backlinks, outgoingLinks } from '../../shared/chat-organise';
import type { ChatRow } from '../data/workspace';

/** The Rail listens for this and filters the chat list by the tag (classic's own event name, so a tag chosen here and in classic act alike). */
export const FILTER_TAG_EVENT = 'noevia:filter-tag';

/** C18: which chats link to this one ("Linked from") and which it links to, and its tags (a tag filters the chat list). Computed from the
 *  person's own chat lists, so nothing is fetched and no other account's chats can appear. */
export function ChatLinks({ chat, chats, onOpen }: { chat: ChatRow; chats: readonly ChatRow[]; onOpen: (id: string) => void }) {
  const linkedFrom = useMemo(() => backlinks(chat.id, chats), [chat.id, chats]);
  const linksTo = useMemo(() => outgoingLinks(chat, chats), [chat, chats]);
  const tags = chat.frame?.tags ?? [];
  const list = (items: ChatRow[]) => (
    <ul className="flex flex-col gap-0.5">
      {items.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onOpen(c.id)} title={c.title} className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-hover">
            <MessageCircle className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} />
            <span className="min-w-0 flex-1 truncate">{c.title || 'Untitled chat'}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={linkedFrom.length ? `Links for this chat. ${linkedFrom.length} ${linkedFrom.length === 1 ? 'chat links' : 'chats link'} here` : 'Links for this chat'}>
          <Link2 />
          <span className="hidden sm:inline">Links</span>
          {linkedFrom.length > 0 && <span className="tabular-nums text-xs text-fg-subtle">{linkedFrom.length}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-(--radix-popover-content-available-width) text-sm">
        <div className="flex flex-col gap-3">
          <section aria-label="Linked from" className="flex flex-col gap-1">
            <h2 className="px-2 text-xs font-medium text-fg-subtle">Linked from</h2>
            {linkedFrom.length ? list(linkedFrom) : <p className="px-2 text-xs text-fg-muted">No other chat links to this one yet.</p>}
          </section>
          {linksTo.length > 0 && (
            <section aria-label="Links to" className="flex flex-col gap-1">
              <h2 className="px-2 text-xs font-medium text-fg-subtle">Links to</h2>
              {list(linksTo)}
            </section>
          )}
          {tags.length > 0 && (
            <section aria-label="Tags" className="flex flex-col gap-1">
              <h2 className="px-2 text-xs font-medium text-fg-subtle">Tags (show chats with this tag)</h2>
              <ul className="flex flex-wrap gap-1.5 px-2">
                {tags.map((tag) => (
                  <li key={tag}>
                    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(FILTER_TAG_EVENT, { detail: { tag } }))} className="rounded-full border border-border px-2.5 py-0.5 text-xs text-fg-muted hover:bg-hover hover:text-fg">#{tag}</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
