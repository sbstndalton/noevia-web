import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';

/** `lazy()` for a module that exports the component by name (the surfaces and panes all do): one chunk per heavy screen, fetched the first time it is opened. */
export function lazyNamed<M extends Record<string, unknown>, K extends keyof M & string>(load: () => Promise<M>, name: K) {
  return lazy(() => load().then((m) => ({ default: m[name] as unknown as ComponentType<Record<string, unknown>> }))) as unknown as M[K];
}

/** What a screen shows for the moment its code is being fetched. Words, no spinner: it is gone before it is read on a normal connection. */
export function LoadingNote({ label = 'Loading…' }: { label?: string }) {
  return <p role="status" data-lazy-loading="" className="px-3 py-4 text-sm text-fg-subtle">{label}</p>;
}

export function Later({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  return <Suspense fallback={fallback === undefined ? <LoadingNote /> : fallback}>{children}</Suspense>;
}
