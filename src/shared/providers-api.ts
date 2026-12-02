import { fetchProviders, getJson } from './api';

export { fetchProviders };

export interface ProviderDriverField {
  key: string;
  label: string;
  kind: 'text' | 'secret' | 'url' | 'int';
  required: boolean;
}

export interface ProviderDriver {
  id: string;
  label: string;
  icon: string;
  featured: boolean;
  defaultBaseUrl: string | null;
  defaultPort: number | null;
  fields: ProviderDriverField[];
  keyRequired: boolean;
}

export interface ProviderDriversResponse {
  drivers: ProviderDriver[];
}

export type ProviderHealthStatus = 'ready' | 'warning' | 'error' | 'disabled';

export interface ProviderStatusModel {
  id: string;
  kind: string;
}

export interface ProviderStatusEntry {
  id: string;
  status: ProviderHealthStatus;
  checkedAt: number;
  version?: string;
  models: ProviderStatusModel[];
  error?: string;
}

export interface ProviderStatusResponse {
  providers: ProviderStatusEntry[];
}

/** True when the server returned 404 (e.g. `aiProviders` flag is off on the server). */
export function isNotFoundError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { status?: unknown }).status === 404;
}

/** GET /api/providers/drivers (S2a contract). */
export function fetchProviderDrivers(): Promise<ProviderDriversResponse> {
  return getJson<ProviderDriversResponse>('/api/providers/drivers');
}

/** GET /api/providers/status (S2a contract). */
export function fetchProviderStatus(): Promise<ProviderStatusResponse> {
  return getJson<ProviderStatusResponse>('/api/providers/status');
}
