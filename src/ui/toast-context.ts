import { createContext, useContext } from 'react';

export interface ToastOptions {
  action?: { label: string; onClick: () => void };
  kind?: 'info' | 'error';
  durationMs?: number;
}

export type ShowToast = (message: string, opts?: ToastOptions) => void;

export const ToastContext = createContext<ShowToast>(() => undefined);

export function useToast(): ShowToast {
  return useContext(ToastContext);
}
