import { useCallback, useRef, useState, type ReactNode } from 'react';
import { ToastContext, type ToastOptions } from './toast-context';
import s from './Toast.module.css';

interface ToastState extends ToastOptions {
  id: number;
  message: string;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const show = useCallback(
    (message: string, opts: ToastOptions = {}) => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-2), { id, message, ...opts }]);
      const ms = opts.durationMs ?? (opts.action ? 6000 : 3500);
      window.setTimeout(() => dismiss(id), ms);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={s.region} role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={[s.toast, t.kind === 'error' && s.error].filter(Boolean).join(' ')}>
            <span className={s.msg}>{t.message}</span>
            {t.action && (
              <button
                type="button"
                className={s.action}
                onClick={() => {
                  t.action?.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
