import * as React from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { XIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

// The last element focused outside any dialog: where focus should go back to when a code-opened dialog closes,
// even if the dialog autofocused its own field before Radix looked.
let lastOutsideFocus: HTMLElement | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t instanceof HTMLElement && !t.closest('[role=dialog],[role=alertdialog]')) lastOutsideFocus = t;
  });
}

// The opener may have been re-created by a route change; find its twin by accessible name.
function refocus(el: HTMLElement | null): boolean {
  if (!el) return false;
  let target: HTMLElement | null = el.isConnected ? el : null;
  const label = el.getAttribute('aria-label');
  if (!target && label) target = document.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`);
  target?.focus();
  return !!target;
}

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn('fixed inset-0 z-overlay bg-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0', className)}
      {...props}
    />
  );
}

// Dialogs fade and scale .98 -> 1 over --dur-base (C8).
function DialogContent({ className, children, onOpenAutoFocus, onCloseAutoFocus, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  // Dialogs opened from code (no DialogTrigger) would drop focus on <body> when they close: remember the opener and hand focus back.
  const opener = React.useRef<HTMLElement | null>(null);
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-overlay flex w-full max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl border border-border bg-popover p-6 text-fg shadow-overlay duration-base',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-98 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-98',
          className,
        )}
        onOpenAutoFocus={(e) => { const a = document.activeElement; opener.current = a instanceof HTMLElement && a !== document.body && !a.closest('[role=dialog]') ? a : lastOutsideFocus; onOpenAutoFocus?.(e); }}
        onCloseAutoFocus={(e) => {
          onCloseAutoFocus?.(e);
          const back = opener.current ?? lastOutsideFocus;
          if (!e.defaultPrevented && back) { e.preventDefault(); requestAnimationFrame(() => refocus(back)); }
        }}
        {...props}
      >
        {children}
        <DialogPrimitive.Close className="absolute top-3.5 right-3.5 flex size-8 items-center justify-center rounded-md bg-popover text-fg-muted hover:bg-hover hover:text-fg">
          <XIcon className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1', className)} {...props} />;
}
function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('flex justify-end gap-2', className)} {...props} />;
}
function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('text-xl font-heading', className)} {...props} />;
}
function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('text-sm text-fg-muted', className)} {...props} />;
}

export { Dialog, DialogTrigger, DialogClose, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription };
