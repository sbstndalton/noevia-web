// Rules for the v2 Devices page (app passwords, Connect a device, signed-in apps): pure, no React and no network, so they are unit-tested.
import { plainError } from './errors';
import type { Scope, Sharing } from '../data/devices-api';

export const NAME_MAX = 80;

/** The two reaches a password can have, in words a person can choose between. */
export const SCOPE_CHOICES: readonly (readonly [Scope, string])[] = [['lan', 'My own network'], ['public', 'Over the internet']];

export function scopeWords(scope: Scope): string {
  return scope === 'lan' ? 'Works on your own network' : 'Works over the internet (https)';
}

export type ConnectState = 'loading' | 'not-offered' | 'not-eligible' | 'ready';

/** What "Connect a device" can do right now. It needs an address the server shares files at, and a Diary kept on this server. */
export function connectState(s: Sharing | null): ConnectState {
  if (!s) return 'loading';
  if (!s.available) return 'not-offered';
  if (!s.eligible || !s.endpointScope) return 'not-eligible';
  return 'ready';
}

/** Connecting turns sharing on first when it is off (or at another reach than the server's own). */
export const willTurnOnSharing = (s: Sharing): boolean => !!s.endpointScope && s.scope !== s.endpointScope;
/** Plain-HTTP sharing needs the person to say they understand the password is not encrypted on the way. */
export const needsCleartextOk = (s: Sharing): boolean => willTurnOnSharing(s) && s.cleartext;

export const CONNECT_FAILED = 'The device could not be connected. Check the name and try again.';
export const CREATE_FAILED = 'The app password could not be made. Try again.';
export const REVOKE_FAILED = 'The app password could not be revoked. Try again.';
export const LIST_FAILED = 'Your app passwords could not be loaded. Try again.';
export const SHARING_FAILED = 'Device access could not be checked right now. Try again.';
export const APPS_FAILED = 'The signed-in apps could not be loaded. Try again.';
export const APP_REVOKE_FAILED = 'That app could not be signed out. Try again.';

/** A server refusal in words: only a short sentence meant for a person gets through (see plainError); never a route or a status. */
export const sentence = (e: unknown, fallback: string): string => plainError(e, fallback);

/** One-line description of an app password, e.g. "Works on your own network · made 3 Nov · never used". */
export function passwordFacts(p: { scope: Scope; createdAt: number; lastUsedAt: number | null }, fmt: (ms: number) => string): string {
  return `${scopeWords(p.scope)} · made ${fmt(p.createdAt)} · ${p.lastUsedAt ? `last used ${fmt(p.lastUsedAt)}` : 'never used yet'}`;
}

/** What to do on the device itself, in classic's own wording. */
export const DEVICE_HINTS: readonly string[] = [
  'Mac: in Finder choose Go, then Connect to Server, and enter the address.',
  'Windows: in File Explorer choose Map network drive and enter the address.',
  'iPhone or iPad: in the Files app choose Connect to Server, or use Documents by Readdle and add a connection.',
];
