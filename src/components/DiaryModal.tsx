import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { CloseButton } from './CloseButton';
import { useT } from '../shared/i18n';
export function DiaryModal({ title, onClose, children, className = '' }: { className?: string; title: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const previous = document.activeElement as HTMLElement; ref.current?.showModal(); return () => { ref.current?.close(); previous?.focus(); }; }, []);
  return <dialog ref={ref} className={`diary-modal aero dialog-sheet ${className}`} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}>
    <header><h2>{title}</h2><CloseButton onClick={onClose} label={t('diary.modal.closeDialog')}/></header>
    {children}
  </dialog>;
}
