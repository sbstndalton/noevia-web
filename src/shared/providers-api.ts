import { fetchProviders, getJson } from './api';
import { cached, invalidateCached } from './request-cache';

export { fetchProviders };

const DRIVERS_CACHE_KEY = 'noevia:provider-drivers';
const STATUS_CACHE_KEY = 'noevia:provider-status';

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

/** True when the server returned 404 or 405 (endpoint missing or disabled). */
export function isEndpointMissingError(err: unknown): boolean {
  const status = typeof err === 'object' && err !== null ? (err as { status?: unknown }).status : undefined;
  return status === 404 || status === 405;
}

/** GET /api/providers/drivers (S2a contract). */
export function fetchProviderDrivers(): Promise<ProviderDriversResponse> {
  return cached(DRIVERS_CACHE_KEY, () => getJson<ProviderDriversResponse>('/api/providers/drivers'));
}

/** GET /api/providers/status (S2a contract). */
export function fetchProviderStatus(opts?: { refresh?: boolean }): Promise<ProviderStatusResponse> {
  if (opts?.refresh) invalidateCached(STATUS_CACHE_KEY);
  return cached(STATUS_CACHE_KEY, () => getJson<ProviderStatusResponse>('/api/providers/status'));
}
