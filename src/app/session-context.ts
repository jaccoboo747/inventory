import { createContext, useContext } from 'react';
import type { AppUser } from '../data/auth';

export type Session =
  | { status: 'loading' }
  | { status: 'unconfigured' }
  | { status: 'signedOut'; error?: string }
  | { status: 'denied'; user: AppUser }
  | { status: 'error'; user: AppUser; message: string }
  | { status: 'ready'; user: AppUser; hid: string; householdName: string };

export interface SessionApi {
  session: Session;
  retry: () => void;
  markDenied: () => void;
}

export const SessionContext = createContext<SessionApi | null>(null);

export function useSession(): SessionApi {
  const v = useContext(SessionContext);
  if (!v) throw new Error('SessionContext missing');
  return v;
}

export function useReadySession() {
  const { session } = useSession();
  if (session.status !== 'ready') throw new Error('Session not ready');
  return session;
}
