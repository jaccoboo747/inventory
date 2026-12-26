import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { completeRedirectSignIn, setSignInMode, watchAuth, type AppUser } from '../data/auth';
import { firebaseConfigured } from '../data/firebase';
import { ensureHousehold } from '../data/household';
import { sk } from '../i18n/sk';
import { SessionContext, type Session } from './session-context';

type InitResult =
  | { key: string; status: 'ok'; hid: string; householdName: string }
  | { key: string; status: 'denied' }
  | { key: string; status: 'error'; message: string };

export function SessionProvider({ children }: { children: ReactNode }) {
  /** undefined = auth state not known yet */
  const [user, setUser] = useState<AppUser | null | undefined>(undefined);
  const [redirectError, setRedirectError] = useState<string | undefined>();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<InitResult | null>(null);
  const [deniedUid, setDeniedUid] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseConfigured) return;
    completeRedirectSignIn()
      .then((failed) => {
        if (failed) setRedirectError(sk.auth.redirectFailed);
      })
      .catch((e: unknown) => {
        console.error(e);
        setSignInMode('popup');
        setRedirectError(sk.auth.redirectFailed);
      });
    return watchAuth(setUser);
  }, []);

  const key = user ? `${user.uid}:${attempt}` : '';

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    ensureHousehold(user)
      .then((r) => {
        if (cancelled) return;
        setResult(
          r.status === 'denied'
            ? { key, status: 'denied' }
            : { key, status: 'ok', hid: r.householdId, householdName: r.householdName },
        );
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        console.error(e);
        setResult({ key, status: 'error', message: navigator.onLine ? sk.auth.initError : sk.auth.initOffline });
      });
    return () => {
      cancelled = true;
    };
  }, [user, key]);

  const session = useMemo<Session>(() => {
    if (!firebaseConfigured) return { status: 'unconfigured' };
    if (user === undefined) return { status: 'loading' };
    if (user === null) return { status: 'signedOut', error: redirectError };
    if (deniedUid === user.uid) return { status: 'denied', user };
    if (!result || result.key !== key) return { status: 'loading' };
    switch (result.status) {
      case 'denied':
        return { status: 'denied', user };
      case 'error':
        return { status: 'error', user, message: result.message };
      case 'ok':
        return { status: 'ready', user, hid: result.hid, householdName: result.householdName };
    }
  }, [user, redirectError, deniedUid, result, key]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const markDenied = useCallback(() => setDeniedUid(user?.uid ?? null), [user]);

  const value = useMemo(() => ({ session, retry, markDenied }), [session, retry, markDenied]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
