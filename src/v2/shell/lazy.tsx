import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import '../i18n/common';
import { useT } from '../i18n';

/** `lazy()` for a module that exports the component by name (the surfaces and panes all do): one chunk per heavy screen, fetched the first time it is opened. */
export function lazyNamed<M extends Record<string, unknown>, K extends keyof M & string>(load: () => Promise<M>, name: K) {
  return lazy(() => load().then((m) => ({ default: m[name] as unknown as ComponentType<Record<string, unknown>> }), reloadOnceForNewBuild)) as unknown as M[K];
}

const CHUNK_RELOAD_KEY = 'noevia.v2.chunkReloadAt';

/** A tab left open over a release asks for a screen chunk whose hashed name no longer exists. Reload once to pick up the new
 *  build (at most once a minute, so a chunk that is really missing shows the error instead of looping); otherwise rethrow. */
export function reloadOnceForNewBuild(error: unknown, store: Pick<Storage, 'getItem' | 'setItem'> | null = safeSession(), reload: () => void = () => window.location.reload(), now = Date.now()): Promise<never> {
  try {
    const last = Number(store?.getItem(CHUNK_RELOAD_KEY) ?? 0);
    if (store && now - last > 60_000) {
      store.setItem(CHUNK_RELOAD_KEY, String(now));
      reload();
      return new Promise<never>(() => {});
    }
  } catch { /* no storage: fall through to the error */ }
  return Promise.reject(error);
}

function safeSession(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

/** What a screen shows for the moment its code is being fetched. Words, no spinner: it is gone before it is read on a normal connection. */
export function LoadingNote({ label }: { label?: string }) {
  const t = useT();
  return <p role="status" data-lazy-loading="" className="px-3 py-4 text-sm text-fg-subtle">{label ?? t('common.loading')}</p>;
}

export function Later({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  return <Suspense fallback={fallback === undefined ? <LoadingNote /> : fallback}>{children}</Suspense>;
}
