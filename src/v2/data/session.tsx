import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { logout, passwordLogin, probeSession, type AuthUser } from '../../api';
import { ACCOUNT_CHANGED_EVENT, beginSignIn, unbindTabAccount, watchAccountSession } from '../../account-session';
import { claimDeviceState } from '../../account-device-state';
import { clearPreferences } from '../../user-preferences';

// Phase 2: the real account. The same session cookie and endpoints the legacy client uses
// (GET /api/auth/session, POST /api/auth/login/password, POST /api/auth/logout), so signing in on
// either UI signs in both. Passkeys, first-run setup and invitations stay on the legacy page for now.

interface SessionState {
  user: AuthUser;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionState | null>(null);

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionGate>');
  return ctx;
}

type Phase = { kind: 'checking' } | { kind: 'signed-out'; error?: string } | { kind: 'signed-in'; user: AuthUser };

export function SessionGate({ signIn, children }: {
  signIn: (props: { onSubmit: (username: string, password: string) => Promise<void>; error?: string; checking: boolean }) => ReactNode;
  children: ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });

  useEffect(() => {
    let live = true;
    probeSession()
      .then((user) => {
        if (!live) return;
        // #1643: this tab shows that account now, so another tab's change to it is noticed.
        if (user) claimDeviceState(user.id);
        setPhase(user ? { kind: 'signed-in', user } : { kind: 'signed-out' });
      })
      .catch(() => { if (live) setPhase({ kind: 'signed-out', error: 'Cannot reach Noevia. Check your connection and reload.' }); });
    // apiFetch raises this on any 401: the session ended (signed out elsewhere, expired).
    const dropped = () => {
      unbindTabAccount();
      clearPreferences();
      setPhase({ kind: 'signed-out', error: 'Your session ended. Sign in again.' });
    };
    window.addEventListener('cowork:unauthorized', dropped);
    return () => { live = false; window.removeEventListener('cowork:unauthorized', dropped); };
  }, []);

  // #1643: another tab signed out or in as someone else. This page's app is unmounted; the sign-in
  // screen shows while the tab reloads into the new account's state.
  useEffect(() => {
    const accountChanged = () => setPhase({ kind: 'signed-out' });
    window.addEventListener(ACCOUNT_CHANGED_EVENT, accountChanged);
    const stopWatching = watchAccountSession();
    return () => { window.removeEventListener(ACCOUNT_CHANGED_EVENT, accountChanged); stopWatching(); };
  }, []);

  const onSubmit = useCallback(async (username: string, password: string) => {
    // #1643: other tabs send nothing from the moment the credential goes out. A refused one puts the old marker back.
    const restore = beginSignIn();
    let user: AuthUser;
    try {
      ({ user } = await passwordLogin(username, password));
    } catch (e) {
      restore();
      setPhase({ kind: 'signed-out', error: e instanceof Error ? e.message : 'Sign-in failed.' });
      return;
    }
    // #791/#905: the previous account's preferences, drafts and last chat go before this one renders.
    clearPreferences();
    claimDeviceState(user.id);
    setPhase({ kind: 'signed-in', user });
  }, []);

  // The server session stays live until logout resolves: a failed logout keeps the app on screen so the
  // person can retry. logout (api.ts) releases the tab's account and device state only on success.
  const signOut = useCallback(async () => {
    await logout();
    setPhase({ kind: 'signed-out' });
  }, []);

  if (phase.kind !== 'signed-in') {
    return <>{signIn({ onSubmit, error: phase.kind === 'signed-out' ? phase.error : undefined, checking: phase.kind === 'checking' })}</>;
  }
  return <SessionContext.Provider value={{ user: phase.user, signOut }}>{children}</SessionContext.Provider>;
}
