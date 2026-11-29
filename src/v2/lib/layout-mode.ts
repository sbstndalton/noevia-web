import { useSyncExternalStore } from 'react';

// A5 Phone / desktop layout. The work is classic's own public/layout-mode.js, loaded by ui-v2.html before the page paints: it rewrites the
// viewport meta (the one input every responsive rule reads), so a phone or tablet can be widened to the desktop layout, and it saves the choice
// in this browser under the same key classic uses (`cowork-layout-mode`), so both pages agree. A computer ignores the viewport meta, so there
// "Phone" is a preview: the shell uses its phone chrome (use-mobile.ts) while the window stays as wide as it is. If the script is not present
// (a dev server without it, a blocked script) the choice is still saved and read back, and only the device-widening is missing.

export type LayoutMode = 'auto' | 'mobile' | 'desktop';
export const LAYOUT_KEY = 'cowork-layout-mode';
export const LAYOUT_EVENT = 'noevia-layout-change';
export const LAYOUT_MODES: readonly LayoutMode[] = ['auto', 'mobile', 'desktop'];
type Device = 'mobile' | 'desktop';
type LayoutApi = { get(): LayoutMode; device(): Device; set(mode: LayoutMode): string };
const api = (): LayoutApi | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { noeviaLayout?: LayoutApi }).noeviaLayout);

export const isLayoutMode = (v: unknown): v is LayoutMode => typeof v === 'string' && (LAYOUT_MODES as readonly string[]).includes(v);

export function readLayoutMode(): LayoutMode {
  const a = api();
  if (a) return a.get();
  try { const saved = window.localStorage.getItem(LAYOUT_KEY); if (isLayoutMode(saved)) return saved; } catch { /* default */ }
  return 'auto';
}

/** What this device is, as layout-mode.js detected it; a computer when the script is not there. */
export const currentDevice = (): Device => api()?.device() ?? 'desktop';

export function setLayoutMode(mode: LayoutMode): void {
  const next = isLayoutMode(mode) ? mode : 'auto';
  const a = api();
  if (a) { a.set(next); return; }
  try { window.localStorage.setItem(LAYOUT_KEY, next); } catch { /* the choice lasts for this tab only */ }
  window.dispatchEvent(new CustomEvent(LAYOUT_EVENT, { detail: { mode: next } }));
}

/** On a computer, "Phone layout" previews the phone shell. (On a phone the viewport itself changes, so nothing extra is needed.) */
export const phonePreview = (mode: LayoutMode, device: Device) => mode === 'mobile' && device === 'desktop';

const subscribe = (onChange: () => void) => { window.addEventListener(LAYOUT_EVENT, onChange); return () => window.removeEventListener(LAYOUT_EVENT, onChange); };
const snapshot = () => `${readLayoutMode()}|${currentDevice()}`;

export function useLayoutMode(): { mode: LayoutMode; device: Device; set: (m: LayoutMode) => void } {
  const [mode, device] = useSyncExternalStore(subscribe, snapshot, () => 'auto|desktop').split('|') as [LayoutMode, Device];
  return { mode, device, set: setLayoutMode };
}

/** True while a computer is showing the phone layout. A hook so the shell redraws the moment the choice changes. */
export function usePhonePreview(): boolean {
  const { mode, device } = useLayoutMode();
  return phonePreview(mode, device);
}

export const LAYOUT_OPTIONS: readonly (readonly [LayoutMode, string])[] = [['auto', 'Automatic'], ['mobile', 'Phone layout'], ['desktop', 'Desktop layout']];

/** What the choice does here depends on the device, so the sentence is not static. */
export const layoutDescription = (device: Device) => (device === 'mobile'
  ? 'Automatic follows this phone or tablet. Desktop layout shows the full-width screen, scaled to fit. Phone layout keeps the compact one.'
  : 'Automatic follows the size of this window. Phone layout previews the compact screen on this computer.');
