// "Get in" rules for the v2 sign-in screen: pure, no React and no network, so they are unit-tested.
// Classic does the same in AuthGate.tsx (invite and recovery links, passkey sign-in); this keeps its rules.
import { isIpAddressHost } from '../../shared/browser-support';
import { plainError } from './errors';

/** What the page address asks the sign-in screen to do. */
export type EntryLink = { kind: 'invite' | 'recovery'; token: string } | null;

/** `?recovery=<token>` and `?invite=<token>`. Classic checks recovery first, so a link carrying both resets the password. */
export function readEntryLink(search: string): EntryLink {
  let params: URLSearchParams;
  try { params = new URLSearchParams(search); } catch { return null; }
  const recovery = params.get('recovery')?.trim();
  if (recovery) return { kind: 'recovery', token: recovery };
  const invite = params.get('invite')?.trim();
  if (invite) return { kind: 'invite', token: invite };
  return null;
}

/** The address without the invite and recovery tokens (the token is kept only in memory). Other parts of the address stay. */
export function addressWithoutEntryParams(loc: { pathname: string; search: string; hash: string }): string {
  const params = new URLSearchParams(loc.search);
  params.delete('invite');
  params.delete('recovery');
  const rest = params.toString();
  return `${loc.pathname}${rest ? `?${rest}` : ''}${loc.hash}`;
}

/** True when the address carries a token that has to be taken off it. */
export function hasEntryParams(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has('invite') || params.has('recovery');
}

export type PasskeySupport = 'ok' | 'no-browser' | 'ip-address';

/** Whether this browser and address can run a passkey prompt. A bare IP address cannot (WebAuthn needs a host name). */
export function passkeySupport(env: { hostname: string; hasCredentialApi: boolean }): PasskeySupport {
  if (!env.hasCredentialApi) return 'no-browser';
  if (isIpAddressHost(env.hostname)) return 'ip-address';
  return 'ok';
}

export function currentPasskeySupport(): PasskeySupport {
  if (typeof window === 'undefined') return 'no-browser';
  return passkeySupport({ hostname: window.location.hostname, hasCredentialApi: typeof window.PublicKeyCredential === 'function' });
}

export const PASSKEY_IP_NOTE = 'Passkeys need Noevia’s web address, not an IP number like this one. Use your password here, or open Noevia by its usual web address.';

// Same limits as the classic sign-up and reset form (minLength 12, maxLength 128).
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

/** Plain-words problem with a new password, or null when it is acceptable. */
export function newPasswordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Choose a password with at least ${MIN_PASSWORD_LENGTH} characters. A few ordinary words strung together works well.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `That password is too long. Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  return null;
}

export type PasskeyStep = 'options' | 'prompt' | 'verify' | 'register';
export type PasskeyPurpose = 'sign-in' | 'add';

const CANCELLED_NAMES = new Set(['NotAllowedError', 'AbortError']);

/**
 * Plain-words explanation for a failed passkey step. `step` says where it failed: asking the server for a challenge,
 * the browser or device prompt, or the server checking the result. Raw browser and server text is never shown.
 */
export function passkeyErrorMessage(e: unknown, step: PasskeyStep, purpose: PasskeyPurpose): string {
  const name = e instanceof Error ? e.name : '';
  if (step === 'prompt') {
    if (CANCELLED_NAMES.has(name)) {
      return purpose === 'sign-in'
        ? 'The passkey prompt was closed or timed out. Try again, or use your password. If your device never offered a passkey, there may be none saved for this site on it.'
        : 'The passkey prompt was closed or timed out, so no passkey was added. You can try again.';
    }
    if (name === 'InvalidStateError') return 'This device already has a passkey saved for your account. You do not need to add it again.';
    if (name === 'NotSupportedError' || name === 'SecurityError') return 'This browser or address cannot use passkeys. Use your password instead.';
    return purpose === 'sign-in' ? 'Your device could not use a passkey just now. Try again, or use your password.' : 'Your device could not create a passkey just now. Try again.';
  }
  if (step === 'options') {
    return purpose === 'sign-in'
      ? plainError(e, 'There is no passkey for that username on this site. Check the username, or use your password.')
      : plainError(e, 'Noevia could not start adding a passkey. Try again in a moment.');
  }
  return purpose === 'sign-in'
    ? plainError(e, 'Noevia could not check that passkey. Try again, or use your password.')
    : plainError(e, 'Noevia could not save that passkey. Try again.');
}

/** Name offered for a new passkey: the next free number, as classic does ("Passkey 2"). */
export function defaultPasskeyName(existing: number): string {
  return `Passkey ${Math.max(0, Math.floor(existing)) + 1}`;
}

export const PASSKEY_NAME_MAX = 60;

/** The name to save: trimmed, never empty, never longer than the box allows. */
export function cleanPasskeyName(raw: string, existing: number): string {
  const name = raw.trim().slice(0, PASSKEY_NAME_MAX).trim();
  return name || defaultPasskeyName(existing);
}

/** Why an invitation or recovery link failed, in words for a person. */
export function entryLinkErrorMessage(e: unknown, kind: 'invite' | 'recovery'): string {
  const fallback = kind === 'invite'
    ? 'This invitation did not work. It may have expired or already been used. Ask the person who invited you for a new one.'
    : 'This reset link did not work. It may have expired or already been used. Ask the person who runs your Noevia for a new one.';
  return plainError(e, fallback);
}
