import { useState, type ReactNode } from 'react';
import { ArrowUp, FileText, Square, FolderOpen, Globe, Paperclip, Plug, Plus, Wrench } from 'lucide-react';
import { usePref } from '../lib/persist';
import { go } from '../shell/routes';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu';
import { ModelPicker } from './ModelPicker';
import type { Project } from '../../types';
import { composerKeyAction, useAccountPreferences } from '../../user-preferences';
import { sendHintText, useT } from '../../i18n';

interface Props {
  placeholder?: string;
  onSend?: (text: string) => void;
  /** G5: a strip fused to the composer's top edge (Agents: choose project). */
  topBar?: ReactNode;
  /** Extra chips on the left of the footer (Agents: approval chip). */
  chips?: ReactNode;
  /** Inline content above the text box (Agents: first-message harness chooser). */
  inline?: ReactNode;
  showModel?: boolean;
  /** Web search chip (legacy composer parity); per device, SearXNG-backed in Phase 2. */
  showWebSearch?: boolean;
  /** While a reply streams, Send becomes Stop (legacy ChatView parity). */
  streaming?: boolean;
  onStop?: () => void;
  /** The open chat's project: the model picker saves to it (free chats follow the routing default). */
  project?: Project | null;
  className?: string;
}

/** C2 composer: 14px box, chip row underneath, quiet model text, G4 round send. No stub voice button (NEON §2 cut list). */
export function Composer({ placeholder, onSend, topBar, chips, inline, showModel = true, showWebSearch = true, streaming = false, onStop, project = null, className }: Props) {
  const t = useT();
  const [text, setText] = useState('');
  const [web, setWeb] = usePref('webSearch', false);
  const { sendKey } = useAccountPreferences();
  const send = () => {
    const body = text.trim();
    if (!body || streaming) return;
    onSend?.(body);
    setText('');
  };
  return (
    <div className={cn('flex w-full flex-col', className)}>
      {topBar && (
        <div className="mx-3 flex items-center gap-2 rounded-t-lg border border-b-0 border-border bg-surface px-3 py-1.5 text-xs text-fg-muted">
          {topBar}
        </div>
      )}
      <div className="forced-outline flex flex-col gap-2.5 rounded-xl bg-elevated px-4 py-3 shadow-raised transition-shadow duration-fast focus-within:ring-1 focus-within:ring-border-strong">
        {inline}
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // The account's send key (Settings → Account): Enter, or ⌘/Ctrl+Enter with Enter adding a line.
            if (composerKeyAction({ key: e.key, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, isComposing: e.nativeEvent.isComposing }, sendKey) === 'send') {
              e.preventDefault();
              send();
            }
          }}
          placeholder={placeholder ?? t('composer.replyPlaceholder')}
          aria-label={t('composer.message')}
          title={sendHintText(t, sendKey, typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))}
          rows={1}
          className="max-h-96 px-0.5"
        />
        <div className="flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('composer.add')}><Plus strokeWidth={1.75} /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {/* Attachments are not wired in v2 yet: shown disabled so nothing here is a dead click. */}
              <DropdownMenuItem disabled title={t('composer.menu.attachInClassic')}><Paperclip /> {t('composer.menu.addFiles')}</DropdownMenuItem>
              <DropdownMenuItem disabled title={t('composer.menu.notInV2')}><FolderOpen /> {t('composer.menu.projectContext')}</DropdownMenuItem>
              <DropdownMenuItem disabled title={t('composer.menu.notInV2')}><FileText /> {t('composer.menu.fromVault')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => go('agents', 'access')}><Wrench /> {t('composer.menu.tools')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => go('agents', 'access')}><Plug /> {t('composer.menu.connectors')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {showWebSearch && (
            <button
              type="button"
              aria-pressed={web}
              aria-label={web ? t('composer.webSearchOn') : t('composer.webSearchOff')}
              onClick={() => setWeb(!web)}
              className={cn('inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-fg-muted transition-colors duration-instant hover:bg-hover hover:text-fg', web && 'bg-selected text-fg')}
            >
              <Globe className="size-4" strokeWidth={1.75} />
              <span className="hidden sm:inline">{t('composer.web')}</span>
            </button>
          )}
          {chips}
          <div className="flex-1" />
          {showModel && <ModelPicker project={project} />}
          {streaming ? (
            <Button variant="secondary" size="round" aria-label={t('composer.stop')} onClick={onStop}>
              <Square className="fill-current" strokeWidth={2} />
            </Button>
          ) : (
            <Button variant="brand" size="round" aria-label={t('composer.send')} onClick={send} disabled={!text.trim()}>
              <ArrowUp strokeWidth={2} />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
