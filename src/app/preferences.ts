import { useCallback, useSyncExternalStore } from 'react';

// Per-device preferences in localStorage.

const listeners = new Set<() => void>();
function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = () => l();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

export const WARN_DAYS_DEFAULT = 7;

export function useWarnDays(): [number, (n: number) => void] {
  const raw = useSyncExternalStore(subscribe, () => read('warn-days'));
  const n = raw === null ? WARN_DAYS_DEFAULT : Number(raw);
  const value = Number.isInteger(n) && n >= 0 && n <= 90 ? n : WARN_DAYS_DEFAULT;
  const set = useCallback((v: number) => write('warn-days', String(Math.max(0, Math.min(90, Math.round(v))))), []);
  return [value, set];
}

/** Remembered values for quick add (location and package count). */
export interface AddDefaults {
  locationId?: string;
  packages?: number;
}

export function getAddDefaults(): AddDefaults {
  try {
    const v = JSON.parse(read('add-defaults') ?? '{}') as AddDefaults;
    return {
      locationId: typeof v.locationId === 'string' ? v.locationId : undefined,
      packages: typeof v.packages === 'number' && v.packages >= 1 && v.packages <= 50 ? v.packages : undefined,
    };
  } catch {
    return {};
  }
}

export function setAddDefaults(d: AddDefaults) {
  write('add-defaults', JSON.stringify(d));
}
