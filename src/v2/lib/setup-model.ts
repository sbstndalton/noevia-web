// Rules for the v2 first-run and guided-start screens: pure, no React and no network, so they are unit-tested.
// Classic's SetupWizard.tsx and AuthGate.tsx decide the same things; the step ids are classic's own because the server
// keeps "which steps this account has passed" under those names (setup-progress.ts), so either UI resumes the other.
import { classifyOrigin } from '../../shared/browser-support';
import { SETUP_STEPS, type SetupStep } from '../../shared/setup-progress';
import { plainError } from './errors';
import { newPasswordProblem } from './get-in-model';

/** Fresh = a brand-new server (the first administrator). Resume = an administrator who left setup unfinished. Invited = a member who has not finished their own start. */
export type WizardMode = 'fresh' | 'resume' | 'invited';
export type WizardStep = 'welcome' | 'account' | SetupStep | 'done';

/** What /api/setup/status said. Only an explicit `configured: false` means setup is needed; a missing or unreadable answer never opens the wizard. */
export type SetupNeed = 'needed' | 'done' | 'unknown';

export function setupNeed(status: unknown): SetupNeed {
  if (!status || typeof status !== 'object') return 'unknown';
  const configured = (status as { configured?: unknown }).configured;
  return configured === false ? 'needed' : configured === true ? 'done' : 'unknown';
}

/** The mode for an account that is signed in but has not finished its start. Members never see deployment-wide steps. */
export function modeForUser(role: 'admin' | 'member'): WizardMode {
  return role === 'member' ? 'invited' : 'resume';
}

/** Which optional steps this server and browser offer. */
export interface Offers { backup: boolean; passkey: boolean }

/** The steps a person walks through, in order. Welcome and account only exist for the first administrator. Members skip the AI service step (an administrator manages those). */
export function stepsFor(mode: WizardMode, offers: Offers): WizardStep[] {
  const optional: WizardStep[] = ['provider', 'diary', ...(offers.backup && mode !== 'invited' ? ['backup' as const] : []), 'prefs', ...(offers.passkey ? ['passkey' as const] : [])];
  const steps = mode === 'invited' ? optional.filter((s) => s !== 'provider') : optional;
  return mode === 'fresh' ? ['welcome', 'account', ...steps] : steps;
}

/** Steps worth recording as passed (classic records the same five). */
export const RECORDED_STEPS: readonly SetupStep[] = SETUP_STEPS;

/** The step a resumed wizard opens at when the record of passed steps cannot be read: the first one the server does not already show as done. */
export function guessResumeStep(mode: 'resume' | 'invited', diaryEnabled: boolean): SetupStep {
  if (mode === 'resume') return 'provider';
  return diaryEnabled ? 'prefs' : 'diary';
}

export const STEP_TITLES: Record<WizardStep, string> = {
  welcome: 'Welcome to Noevia',
  account: 'Create the first account',
  provider: 'Connect an AI service',
  diary: 'Your Diary',
  backup: 'Keep a safe copy',
  prefs: 'How it looks and behaves',
  passkey: 'Sign in without a password',
  done: 'You are all set',
};

/** What the web address box says about what the person typed, in plain words. `bad` blocks the form. */
export function originAdvice(origin: string): { tone: 'good' | 'note' | 'bad'; text: string } {
  switch (classifyOrigin(origin.trim())) {
    case 'public-https': return { tone: 'good', text: 'Good. Passkeys and opening Noevia from outside your home will work with this address.' };
    case 'loopback': return { tone: 'note', text: 'Only this computer can open Noevia at this address. Other devices cannot reach it.' };
    case 'private-lan-http': return { tone: 'note', text: 'This address only works on your own network. Passkeys need a secure (https) web address and will not work here, but you can still sign in with your password. You can switch to a real web address later in Settings.' };
    default: return { tone: 'bad', text: 'Use a web address that starts with https://, or a local one such as http://192.168.1.20:8021 or http://localhost:8021.' };
  }
}

export interface AccountFields { setupCode: string; origin: string; username: string; password: string }

/** The first thing wrong with the account form, in words for a person; null when it can be sent. */
export function accountProblem(f: AccountFields): string | null {
  if (!f.setupCode.trim()) return 'Enter the one-time setup code. Whoever installed Noevia can find it in the server log.';
  if (classifyOrigin(f.origin.trim()) === 'invalid') return originAdvice(f.origin).text;
  if (!f.username.trim()) return 'Choose a username. You will type it each time you sign in.';
  return newPasswordProblem(f.password);
}

export const SETUP_FAILED = 'The account could not be created. Check the setup code and the web address, then try again.';
/** Why creating the first account failed: a short server sentence for a person, else a fixed line. Never route names or status codes. */
export function setupErrorMessage(e: unknown): string { return plainError(e, SETUP_FAILED); }

/** A named AI service the wizard offers to fill in (same presets classic's provider form has). */
export const PROVIDER_PRESETS: readonly { id: string; label: string; url: string }[] = [
  { id: 'custom', label: 'Another service', url: '' },
  { id: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { id: 'openrouter', label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { id: 'ollama', label: 'Ollama', url: 'http://host.docker.internal:11434/v1' },
  { id: 'lmstudio', label: 'LM Studio', url: 'http://host.docker.internal:1234/v1' },
  { id: 'lemonade', label: 'Lemonade', url: 'http://host.docker.internal:13305/v1' },
  { id: 'nvidia', label: 'NVIDIA Build (free trial)', url: 'https://integrate.api.nvidia.com/v1' },
];
