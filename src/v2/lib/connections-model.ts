// Rules and wording for Settings > Integrations (Google Drive, Nextcloud, storage sign-in, providers, ChatGPT): pure, no React and no
// network, so they are unit-tested. Classic's StoragePicker.tsx, ProviderForm.tsx, ConnectorsSettings.tsx and ChatGptConnect.tsx decide
// the same things; the sentences here are for a person who has never seen a server. The server's own words are never shown, only
// sentences from this file chosen by the server's stable error codes (plainError lets a clean sentence through, nothing else).
import type { StorageConnection, StorageSaveResult } from '../../shared/api';
import type { ConnTool, ToolMode } from '../data/connections-api';
import { plainError } from './errors';

// ---------- Nextcloud and storage ----------

/** The address a person opens Nextcloud with, from a saved WebDAV address or a Files-app address (same rule as classic's #1427): https only, no login and no app path. */
export function nextcloudSignInAddress(raw: string): string {
  let url: URL;
  try { url = new URL(String(raw || '').trim()); } catch { return ''; }
  if (url.protocol !== 'https:' || url.username || url.password) return '';
  const path = url.pathname.replace(/\/(?:remote\.php|index\.php|apps|ocs|login|status\.php)(?:\/.*)?$/i, '').replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${path}`;
}

/** A WebDAV address that is really a Nextcloud server, so the one-click sign-in can be offered instead. */
export const looksLikeNextcloud = (raw: string) => /\/remote\.php\/(?:dav|webdav)(?:\/|$)/i.test(String(raw || ''));

export const minutesFor = (seconds?: number) => Math.max(1, Math.ceil((seconds || 300) / 60));
const waitWords = (seconds?: number) => { const m = minutesFor(seconds); return m === 1 ? 'a minute' : `${m} minutes`; };

/** What went wrong signing in to Nextcloud, from the server's stable code (classic's nextcloudProblem). */
export function nextcloudProblem(e: unknown): string {
  const err = (e ?? {}) as { code?: string; reason?: string; retryAfter?: number };
  switch (err.code) {
    case 'nextcloudHttpsRequired': return 'Nextcloud sign-in needs a secure address that starts with https://.';
    case 'nextcloudUnreachable': return err.reason === 'timeout' ? 'That Nextcloud took too long to answer. Check the address and try again.'
      : err.reason === 'redirect' ? 'That address sends people somewhere else. Use the address you type into your browser to open Nextcloud.'
      : 'Noevia could not reach that Nextcloud. Check the address and try again.';
    case 'nextcloudNotFound': return 'That address does not look like a Nextcloud. Check it and try again.';
    case 'nextcloudThrottled': return `Nextcloud asked Noevia to wait. Try again in ${waitWords(err.retryAfter)}.`;
    case 'nextcloudFlowExpired': return 'The sign-in took too long and was closed. Start it again.';
    case 'storageLoginRejected': return 'Nextcloud did not accept the sign-in. Try again.';
    default: return plainError(e, 'The sign-in did not work. Check the address and try again.');
  }
}

/** The line shown after a save: a plain success, or the server's "saved but could not be checked" cases in words. */
export function savedNote(saved: StorageSaveResult, ok: string): string {
  if (saved.warningCode === 'storageThrottled') return `Saved. The storage asked Noevia to wait before checking it, so it will be checked again in ${waitWords(saved.retryAfter)}.`;
  if (saved.warningCode === 'storageUnverified') {
    if (saved.reason === 'redirect') return 'Saved, but that address sends people somewhere else, so it could not be checked. Make sure you used the address you open it with.';
    if (saved.reason === 'timeout') return 'Saved, but the storage took too long to answer, so it could not be checked.';
    return 'Saved, but Noevia could not check that it works. Try Test connection.';
  }
  return ok;
}

/** A failed save or test: the rejected sign-in has its own sentence; anything else is a fixed one. */
export function storageProblem(e: unknown, action: 'save' | 'test'): string {
  if ((e as { code?: string } | null)?.code === 'storageLoginRejected') return 'The storage did not accept that username and password. Check them and try again.';
  return plainError(e, action === 'save' ? 'The storage could not be saved. Check the details and try again.' : 'The test did not work. Check the details and try again.');
}

export const STORAGE_KINDS: readonly (readonly [StorageConnection['kind'], string])[] = [
  ['local', 'On this server'], ['nextcloud', 'Nextcloud'], ['webdav', 'WebDAV (another file server)'], ['s3', 'S3 (an object store)'],
];

/** What a blank-kind answer from the server shows as. */
export const storageKindName = (kind: StorageConnection['kind']) => STORAGE_KINDS.find(([k]) => k === kind)?.[1] ?? 'Storage';

/** Can the Nextcloud sign-in button be used? An address is needed; a pending sign-in or a start in flight blocks a second one. */
export const canStartSignIn = (address: string, waiting: boolean, starting: boolean) => !!address.trim() && !waiting && !starting;

// ---------- Google Drive and tool permissions ----------

export const MODE_WORDS: Record<ToolMode, string> = { allow: 'Allow', ask: 'Ask me first', block: 'Block' };

/** Writes always ask: a write cannot be allowed outright (classic disables that choice and says why). */
export const modesFor = (write: boolean): ToolMode[] => (write ? ['ask', 'block'] : ['allow', 'ask', 'block']);

export function groupTools(tools: ConnTool[], query = ''): { id: 'read' | 'write'; title: string; tools: ConnTool[] }[] {
  const q = query.trim().toLowerCase();
  const hit = (t: ConnTool) => !q || `${t.label} ${t.name}`.toLowerCase().includes(q);
  return [
    { id: 'read' as const, title: 'Looking things up', tools: tools.filter((t) => !t.write && hit(t)) },
    { id: 'write' as const, title: 'Changing things', tools: tools.filter((t) => t.write && hit(t)) },
  ].filter((g) => g.tools.length > 0);
}

/** The shared mode of a group, or null when its tools differ (the select then shows "Mixed"). */
export const sharedMode = (tools: ConnTool[]): ToolMode | null => { const m = [...new Set(tools.map((t) => t.mode))]; return m.length === 1 ? m[0] : null; };

export function toolCounts(tools: ConnTool[]): { read: number; write: number; blocked: number } {
  return { read: tools.filter((t) => !t.write && t.mode !== 'block').length, write: tools.filter((t) => t.write && t.mode !== 'block').length, blocked: tools.filter((t) => t.mode === 'block').length };
}

export const DRIVE_BADGE: Record<string, string> = { connected: 'Connected', pending: 'Waiting for Google', error: 'Needs to sign in again', disconnected: 'Not connected', 'not-configured': 'Not available on this server' };

/** Short, plain failure sentences for the connectors page; the server's own wording is not shown. */
export const CONNECTOR_FAILURES = {
  load: 'Your connections could not be loaded right now. Try again.',
  connect: 'Google Drive could not be connected. Try again.',
  disconnect: 'Google Drive could not be disconnected. Try again.',
  policy: 'That choice did not save. Try again.',
  backup: 'The backup choice did not save. Try again.',
} as const;

export const driveDisconnectBody = (hasBackup: boolean) =>
  `Noevia will stop reading and writing your Google Drive.${hasBackup ? ' This server\'s backup copy to Drive also stops.' : ''} Files already in Drive are not touched, and you can connect again later.`;

// ---------- Providers ----------

export const PROVIDER_CONTEXT_MIN = 2048;
export const PROVIDER_CONTEXT_MAX = 2000000;
/** '' means "use the default"; digits with optional thousands separators are a number; anything else is invalid. */
export function parseContextInput(raw: string): number | null | 'invalid' {
  const text = raw.replace(/[\s,'  ]/g, '');
  if (!text) return null;
  if (!/^\d+$/.test(text)) return 'invalid';
  const n = Number(text);
  return n >= PROVIDER_CONTEXT_MIN && n <= PROVIDER_CONTEXT_MAX ? n : 'invalid';
}

/** The server's trial-terms host rule: nvidia.com or any subdomain. */
export function isNvidiaHost(baseUrl: string): boolean {
  try { const host = new URL(baseUrl.trim()).hostname.toLowerCase().replace(/\.+$/, ''); return host === 'nvidia.com' || host.endsWith('.nvidia.com'); } catch { return false; }
}

/** scheme://host:port, or null for an address that is not one. A saved key never follows a provider to another origin. */
export function originOf(url: string): string | null {
  try { return new URL(url.trim()).origin; } catch { return null; }
}

export interface ProviderDraft { label: string; baseUrl: string; apiKey: string; defaultModel: string; contextTokens: string }

/** What is wrong with a provider form before anything is sent, or null. `saved` is the row being edited, if any. */
export function providerProblem(d: ProviderDraft, saved?: { baseUrl: string; apiKeyMasked?: string | null }): string | null {
  if (!d.label.trim()) return 'Give it a name.';
  if (!d.baseUrl.trim()) return 'Enter the web address of the service.';
  if (originOf(d.baseUrl) === null) return 'That does not look like a web address. It should start with http:// or https://.';
  if (parseContextInput(d.contextTokens) === 'invalid') return `The memory size must be a number between ${PROVIDER_CONTEXT_MIN.toLocaleString('en-US')} and ${PROVIDER_CONTEXT_MAX.toLocaleString('en-US')}, or left empty.`;
  if (saved && d.baseUrl.trim().replace(/\/+$/, '') !== saved.baseUrl && !d.apiKey.trim() && saved.apiKeyMasked && originOf(d.baseUrl) !== originOf(saved.baseUrl)) return 'You moved this to a different server, so enter its key again. The old key is never sent somewhere new.';
  return null;
}

export const PROVIDER_FAILURES = {
  connect: 'Noevia could not connect to that service. Check the web address and the key, then try again.',
  save: 'The changes could not be saved. Check the details and try again.',
  remove: 'The service could not be removed. Try again.',
  load: 'Your AI services could not be loaded right now. Try again.',
} as const;

// ---------- ChatGPT ----------

export const CHATGPT_FAILURES = {
  start: 'The ChatGPT sign-in could not start. Try again.',
  expired: 'The sign-in code ran out of time. Start again.',
  failed: 'The ChatGPT sign-in did not finish. Try again.',
  disconnect: 'ChatGPT could not be disconnected. Try again.',
} as const;

/** Seconds to wait before the next poll: the server's own pace when it sends one, never faster than a second. */
export const pollDelayMs = (intervalSeconds: number | undefined, fallbackSeconds: number) => Math.max(1, intervalSeconds ?? fallbackSeconds) * 1000;
