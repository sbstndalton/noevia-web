// #615: the built-in toolsets arrive from the server with English labels and descriptions
// (server/toolboxes.cjs, server/mcp-toolbox-manifest.cjs). The stable box id picks the catalogue
// wording, whether the server calls it builtin or mcp; a third-party box, or a built-in id this build has no wording for, keeps exactly
// what the server sent. Pure and free of React so the tests load it directly.
import type { MessageKey } from './i18n/core';

type Translator = (key: MessageKey) => string;
export interface BoxCopy { id: string; label: string; description: string; source: string; inApp?: boolean }

/** Built-in ids that have a translated description. */
export const TOOLBOX_DESCRIPTION_IDS = [
  'core', 'diary', 'project-docs', 'web-search', 'web-crawl',
  'nextcloud-notes', 'nextcloud-calendar', 'nextcloud-calendar-admin', 'nextcloud-tasks', 'nextcloud-files',
  'nextcloud-file-comments', 'nextcloud-sharing', 'nextcloud-mail', 'nextcloud-mail-send', 'nextcloud-contacts',
  'nextcloud-talk', 'nextcloud-tables', 'nextcloud-deck', 'nextcloud-deck-workflow', 'nextcloud-deck-structure',
  'nextcloud-deck-notes', 'nextcloud-collectives', 'nextcloud-collectives-admin', 'nextcloud-news', 'nextcloud-cookbook',
  'offline-wikipedia', 'gdrive', 'code',
] as const;
/** Labels that are product names ("Nextcloud Notes") have no label key and stay as they are. */
export const TOOLBOX_LABEL_IDS = [
  'core', 'diary', 'project-docs', 'web-search', 'web-crawl', 'nextcloud-calendar-admin', 'nextcloud-file-comments', 'nextcloud-files', 'nextcloud-sharing',
  'nextcloud-mail-send', 'nextcloud-deck-workflow', 'nextcloud-deck-structure', 'nextcloud-deck-notes', 'nextcloud-collectives-admin',
  'offline-wikipedia', 'code',
] as const;

/** An in-app box (#615): built in, or one the server flags `inApp` — the diary, project documents,
 *  web and Nextcloud toolsets arrive as `source: "mcp"` because an MCP server backs them, but they
 *  ship with noevia and have stable ids. Only a box without either mark (a third party's own) keeps
 *  exactly the name the server sent. */
export const isInAppBox = (box: Pick<BoxCopy, 'source' | 'inApp'>): boolean => box.inApp ?? (box.source === 'builtin' || box.source === 'code');

export function toolboxCopy(t: Translator, box: BoxCopy): { label: string; description: string } {
  if (!isInAppBox(box)) return { label: box.label, description: box.description };
  return {
    label: (TOOLBOX_LABEL_IDS as readonly string[]).includes(box.id) ? t(`toolbox.label.${box.id}` as MessageKey) : box.label,
    description: (TOOLBOX_DESCRIPTION_IDS as readonly string[]).includes(box.id) ? t(`toolbox.desc.${box.id}` as MessageKey) : box.description,
  };
}

/** web#326: built-in tool ids with a plain, vendor-free translated label. */
export const TOOL_LABEL_IDS = ['tavily_search', 'tavily_extract', 'tavily_research', 'web_search', 'web_fetch', 'web_crawl', 'wikipedia_search', 'wikipedia_read', 'wikipedia_article', 'diary_read_month', 'diary_read_day', 'diary_read', 'diary_search', 'diary_append', 'diary_write', 'project_read_file', 'read_project_file', 'project_write_file', 'project_create_file', 'project_append_file', 'project_delete_file', 'project_list_files', 'project_search', 'files_search', 'nextcloud_search', 'files_read', 'nextcloud_read', 'read_file', 'files_write', 'nextcloud_write', 'write_file', 'files_list', 'nextcloud_list', 'space_page_save', 'gdrive_list', 'gdrive_read', 'gdrive_search', 'gdrive_save', 'gdrive_write', 'gdrive_delete', 'read_repository', 'edit_file', 'execute_command', 'get_current_time', 'http_get', 'http_post'] as const;

/** Plain sentence-case fallback for an unknown or third-party tool id (e.g. `acme_lookup_customer` -> `Acme lookup customer`). */
export function humanizeToolId(id: string): string {
  const words = id
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[_./-]+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (!words.length) return id;
  return words
    .map((w, i) => {
      const keepCaps = /^[A-Z]{2,5}$/.test(w);
      if (i === 0) return keepCaps ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      return keepCaps ? w : w.toLowerCase();
    })
    .join(' ');
}

/** Plain, translated label for a tool card in a reply (#326); unknown or third-party tools fall back to a readable form of the id. */
export function toolCallLabel(t: Translator, id: string): string {
  if ((TOOL_LABEL_IDS as readonly string[]).includes(id)) {
    const key = `tool.label.${id}` as MessageKey;
    const translated = t(key);
    if (translated && translated !== key) return translated;
  }
  return humanizeToolId(id);
}
