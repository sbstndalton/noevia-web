// The cloud AI accounts "Models & connections" offers a card for, as provider DATA (no logic elsewhere names a vendor). Each one
// connects through the server's existing OpenAI-compatible provider route with an API key the person creates on the provider's own
// site (POST /api/providers/test, then POST /api/providers). These are the sign-in methods each provider allows a third-party app:
// an API key. No card reuses a consumer chat subscription login; the one plan sign-in Noevia has (ChatGPT, OpenAI's device code
// flow for third-party apps) stays its own card behind the server's chatgptOAuth switch.
import type { Provider } from '../../shared/types';

export interface AccountPreset {
  id: 'anthropic' | 'openai' | 'google' | 'openrouter';
  name: string;
  /** The OpenAI-compatible address the server talks to. */
  baseUrl: string;
  /** The host that identifies a saved provider as this account. */
  host: string;
  /** Where the person creates a key (opened in a new tab, never fetched). */
  keyPage: string;
  keyPlaceholder: string;
}

export const ACCOUNT_PRESETS: readonly AccountPreset[] = [
  { id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1/', host: 'api.anthropic.com', keyPage: 'https://console.anthropic.com/settings/keys', keyPlaceholder: 'sk-ant-…' },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', host: 'api.openai.com', keyPage: 'https://platform.openai.com/api-keys', keyPlaceholder: 'sk-…' },
  { id: 'google', name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', host: 'generativelanguage.googleapis.com', keyPage: 'https://aistudio.google.com/apikey', keyPlaceholder: 'AIza…' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', host: 'openrouter.ai', keyPage: 'https://openrouter.ai/settings/keys', keyPlaceholder: 'sk-or-…' },
];

const hostOf = (url: string): string => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };

/** The saved provider that is this account (first match by host), or null. The ChatGPT sign-in row is never one. */
export function accountProvider(preset: AccountPreset, providers: readonly Provider[]): Provider | null {
  return providers.find((p) => p.kind !== 'chatgpt-oauth' && hostOf(p.baseUrl) === preset.host) ?? null;
}

/** Providers that no account card shows: the "other services and engine addresses" list. */
export function otherProviders(providers: readonly Provider[]): Provider[] {
  const hosts = new Set(ACCOUNT_PRESETS.map((a) => a.host));
  return providers.filter((p) => p.kind !== 'chatgpt-oauth' && !hosts.has(hostOf(p.baseUrl)));
}

/** The chat roles a provider answers when cloud routing points at it (Fast, Smart, Code), as `role → model`. */
export function rolesServedBy(providerId: string, cloud: { providerId?: string; fast?: string; smart?: string; code?: string } | null | undefined): { role: 'fast' | 'smart' | 'code'; model: string }[] {
  if (!cloud || !providerId || cloud.providerId !== providerId) return [];
  return (['fast', 'smart', 'code'] as const).filter((r) => typeof cloud[r] === 'string' && cloud[r]).map((r) => ({ role: r, model: cloud[r]! }));
}
