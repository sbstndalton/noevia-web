import { useEffect, useState } from 'react';

// On mobile the tab bar hides while the on-screen keyboard is open, so only one fixed bottom
// element is visible at a time (spec §3.3).
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => setOpen(vv.height < window.innerHeight * 0.75);
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);
  return open;
}

// iOS Safari leaves a blank band under the page when the keyboard is open and the page is scrolled,
// because the layout keeps the full-height viewport. Size the app root to the visual viewport (what is
// actually visible above the keyboard) and follow its offset, so nothing extends under the keyboard.
export function useVisualViewportFit(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const apply = () => {
      root.style.setProperty('--vv-height', `${vv.height}px`);
      root.style.setProperty('--vv-offset-top', `${vv.offsetTop}px`);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      root.style.removeProperty('--vv-height');
      root.style.removeProperty('--vv-offset-top');
    };
  }, []);
}
