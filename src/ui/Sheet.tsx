import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';
import { sk } from '../i18n/sk';
import s from './Sheet.module.css';
import bs from './Button.module.css';

/** Modal bottom sheet built on <dialog> (focus trap, Esc, backdrop). */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={s.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <>
          <div className={s.handle} aria-hidden="true" />
          <div className={s.header}>
            <h2 id={titleId} className={s.title}>
              {title}
            </h2>
            <IconButton icon="x" label={sk.common.close} onClick={onClose} />
          </div>
          <div className={s.body}>{children}</div>
        </>
      )}
    </dialog>
  );
}

export function ConfirmSheet({
  open,
  title,
  text,
  confirmLabel,
  danger = true,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  text?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {text && <p style={{ color: 'var(--text-2)', marginBottom: 'var(--space-4)' }}>{text}</p>}
      {children}
      <div style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
        <button
          type="button"
          onClick={onClose}
          style={{ flex: 1 }}
          className={btnCls('secondary')}
        >
          {sk.common.cancel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          style={{ flex: 1 }}
          className={btnCls(danger ? 'dangerSolid' : 'primary')}
        >
          {confirmLabel}
        </button>
      </div>
    </Sheet>
  );
}

function btnCls(v: 'secondary' | 'dangerSolid' | 'primary') {
  return [bs.btn, bs[v], bs.large].join(' ');
}
