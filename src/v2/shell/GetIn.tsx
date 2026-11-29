import { useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { NoeviaMark } from '../components/NoeviaMark';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, newPasswordProblem } from '../lib/get-in-model';
import type { InviteForm } from '../data/session';

/** The card every get-in screen sits on. */
export function GetInCard({ title, children, onSubmit }: { title: string; children: ReactNode; onSubmit: (e: FormEvent) => void }) {
  return (
    <div className="flex h-dvh-shell items-center justify-center bg-bg px-4 text-fg">
      <form className="flex w-full max-w-sm flex-col gap-4 rounded-xl bg-surface p-6 shadow-raised" onSubmit={onSubmit}>
        <div className="flex items-center gap-2">
          <NoeviaMark className="size-7 text-fg" />
          <h1 className="font-display text-xl">{title}</h1>
        </div>
        {children}
      </form>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-fg-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-fg-subtle">{hint}</span>}
    </label>
  );
}

/** A password box with a Show / Hide button, so a new password can be checked before it is saved. */
export function PasswordInput({ value, onChange, autoComplete, autoFocus }: { value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="flex gap-2">
      <Input type={shown ? 'text' : 'password'} autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={MAX_PASSWORD_LENGTH} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} />
      <Button type="button" variant="ghost" size="icon" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown((v) => !v)}>{shown ? <EyeOff /> : <Eye />}</Button>
    </span>
  );
}

/** Invitation link: the same account details classic asks for (username, display name, password, Diary). */
export function AcceptInviteForm({ onAccept, onLeave, error }: { onAccept: (form: InviteForm) => Promise<void>; onLeave: () => void; error?: string }) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [diaryEnabled, setDiaryEnabled] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = username.trim();
    if (!name) { setProblem('Choose a username. You will type it each time you sign in.'); return; }
    const weak = newPasswordProblem(password);
    if (weak) { setProblem(weak); return; }
    setProblem(undefined);
    setBusy(true);
    try { await onAccept({ username: name, displayName: displayName.trim() || name, password, diaryEnabled }); } finally { setBusy(false); }
  };
  const shown = problem ?? error;
  return (
    <GetInCard title="Accept your invitation" onSubmit={(e) => void submit(e)}>
      <p className="text-sm text-fg-muted">You have been invited to Noevia. Choose how you will sign in.</p>
      <Field label="Username" hint="What you type to sign in. No spaces needed.">
        <Input autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
      </Field>
      <Field label="Your name (optional)" hint="Shown to you inside Noevia. Leave it empty to use your username.">
        <Input autoComplete="name" maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      </Field>
      <Field label="Password" hint={`At least ${MIN_PASSWORD_LENGTH} characters. A few ordinary words strung together works well.`}>
        <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
      </Field>
      <label className="flex items-start gap-3 text-sm">
        <Switch aria-label="Turn on the Diary add-on" checked={diaryEnabled} onCheckedChange={setDiaryEnabled} />
        <span className="flex flex-col">
          <span className="text-fg">Turn on the Diary add-on</span>
          <span className="text-xs text-fg-subtle">A private journal. You can turn it on later in Settings.</span>
        </span>
      </label>
      {shown && <p role="alert" className="text-sm text-danger">{shown}</p>}
      <Button type="submit" variant="brand" disabled={busy}>{busy ? 'Creating your account…' : 'Create account'}</Button>
      <p className="text-xs text-fg-subtle">After this you can add a passkey in Settings, under Security.</p>
      <Button type="button" variant="link" size="sm" onClick={onLeave}>I already have an account</Button>
    </GetInCard>
  );
}

/** Recovery link: choose a new password. */
export function ResetPasswordForm({ onReset, onLeave, error }: { onReset: (password: string) => Promise<void>; onLeave: () => void; error?: string }) {
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const weak = newPasswordProblem(password);
    if (weak) { setProblem(weak); return; }
    setProblem(undefined);
    setBusy(true);
    try { await onReset(password); } finally { setBusy(false); }
  };
  const shown = problem ?? error;
  return (
    <GetInCard title="Choose a new password" onSubmit={(e) => void submit(e)}>
      <p className="text-sm text-fg-muted">Pick a new password for your account. Every device you were signed in on will be signed out. Passkeys and app passwords you set up before will need setting up again.</p>
      <Field label="New password" hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
        <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" autoFocus />
      </Field>
      {shown && <p role="alert" className="text-sm text-danger">{shown}</p>}
      <Button type="submit" variant="brand" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</Button>
      <Button type="button" variant="link" size="sm" onClick={onLeave}>Back to sign in</Button>
    </GetInCard>
  );
}
