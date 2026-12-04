import * as React from 'react';
import { cn } from '../../lib/utils';

/** A panel that stays in the bottom-right corner above the page (the downloads tray), clear of the phone tab bar. Overlays live in ui/ (lint-v2). */
function CornerPanel({ className, ...props }: React.ComponentProps<'aside'>) {
  return (
    <aside
      data-slot="corner-panel"
      className={cn('fixed right-4 bottom-tabbar left-4 z-overlay mb-4 flex max-h-96 flex-col overflow-y-auto rounded-lg bg-popover p-3 text-popover-foreground shadow-overlay sm:left-auto sm:w-88 md:bottom-0', className)}
      {...props}
    />
  );
}

export { CornerPanel };
