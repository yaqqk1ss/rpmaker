import { ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useT } from '../i18n';
import './Modal.css';

interface Props {
  open: boolean;
  onClose(): void;
  title?: ReactNode;
  width?: number;
  children: ReactNode;
  labelledBy?: string;
  /** false — окно нельзя закрыть крестиком, Escape или кликом мимо */
  closable?: boolean;
  className?: string;
}

export function Modal({ open, onClose, title, width = 480, children, closable = true, className = '' }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !closable) return;
      // закрываем только верхнее окно
      const roots = document.querySelectorAll('.modal-root');
      if (roots[roots.length - 1] === ref.current?.closest('.modal-root')) onClose();
    };
    window.addEventListener('keydown', onKey);
    // фокус на первое поле
    setTimeout(() => ref.current?.querySelector<HTMLElement>('input, textarea, select, button:not(.modal-x)')?.focus(), 60);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, onClose, closable]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="modal-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
          <div className="modal-backdrop" onClick={closable ? onClose : undefined} />
          <motion.div
            ref={ref}
            role="dialog" aria-modal="true"
            className={`modal panel notch ${className}`}
            style={{ width }}
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          >
            {title && (
              <div className="modal-head">
                <h2 className="h-pixel">{title}</h2>
                {closable && <button className="modal-x btn btn-ghost btn-icon" aria-label={t('common.close')} onClick={onClose}><X /></button>}
              </div>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
