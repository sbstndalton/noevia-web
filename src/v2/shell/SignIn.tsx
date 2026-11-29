import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { NoeviaMark } from '../components/NoeviaMark';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { PASSKEY_IP_NOTE } from '../lib/get-in-model';
import type { SignInProps } from '../data/session';
import { AcceptInviteForm, Field, GetInCard, PasswordInput, ResetPasswordForm } from './GetIn';

/** Sign-in for the v2 page: passkey first when this browser can, password otherwise, plus invitation and reset links.
 *  First-run setup of a brand-new server still happens on the classic page. */
export function SignIn({ onSubmit, onPasskey, onAcceptInvite, onResetPassword, onLeaveLink, error, notice, checking, passkeys, link }: SignInProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [usePassword, setUsePassword] = useState(passkeys !== 'ok');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  if (checking) {
    return <div className="flex h-dvh-shell items-center justify-center bg-bg text-fg"><NoeviaMark className="size-9 animate-pulse text-fg" /></div>;
  }
  if (link?.kind === 'recovery') return <ResetPasswordForm onReset={onResetPassword} onLeave={onLeaveLink} error={error} />;
  if (link?.kind === 'invite') return <AcceptInviteForm onAccept={onAcceptInvite} onLeave={onLeaveLink} error={error} />;

  const passwordMode = usePassword || passkeys !== 'ok';
  const submit = async () => {
    const name = username.trim();
    if (!name) { setProblem('Enter your username first.'); return; }
    if (passwordMode && !password) { setProblem('Enter your password.'); return; }
    setProblem(undefined);
    setBusy(true);
    try { await (passwordMode ? onSubmit(name, password) : onPasskey(name)); } finally { setBusy(false); setPassword(''); }
  };
  const shown = problem ?? error;
  return (
    <GetInCard title="Sign in to Noevia" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {notice && <p role="status" className="text-sm text-fg-muted">{notice}</p>}
      <Field label="Username">
        <Input autoComplete="username webauthn" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
      </Field>
      {passwordMode && (
        <Field label="Password">
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
        </Field>
      )}
      {shown && <p role="alert" className="text-sm text-danger">{shown}</p>}
      {passwordMode ? (
        <>
          <Button type="submit" variant="brand" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
          {passkeys === 'ok' && <Button type="button" variant="link" size="sm" disabled={busy} onClick={() => { setUsePassword(false); setProblem(undefined); }}>Sign in with a passkey instead</Button>}
        </>
      ) : (
        <>
          <Button type="submit" variant="brand" disabled={busy}><KeyRound />{busy ? 'Waiting for your device…' : 'Sign in with a passkey'}</Button>
          <p className="text-xs text-fg-subtle">Your device will ask for your fingerprint, face or screen lock. No password needed.</p>
          <Button type="button" variant="link" size="sm" disabled={busy} onClick={() => { setUsePassword(true); setProblem(undefined); }}>Use a password instead</Button>
        </>
      )}
      {passkeys === 'ip-address' && <p className="text-xs text-fg-subtle">{PASSKEY_IP_NOTE}</p>}
      <a href="/" className="text-center text-xs text-fg-subtle hover:text-fg">Setting up a brand-new Noevia server? Use the classic page</a>
    </GetInCard>
  );
}
