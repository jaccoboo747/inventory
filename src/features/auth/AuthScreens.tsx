import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  authErrorCode,
  getSignInMode,
  isAndroid,
  POPUP_BLOCKED,
  setSignInMode,
  signInWithGoogle,
  signOut,
  type SignInMode,
} from '../../data/auth';
import { googleButtonAvailable, renderGoogleButton } from '../../data/googleButton';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import s from './Auth.module.css';

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className={s.wrap}>
      <div className={s.card}>
        <img className={s.logo} src="/pwa-192x192.png" alt="" width={96} height={96} />
        {children}
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg className={s.google} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/**
 * Android: Google's own button (FedCM account sheet, no popup or redirect).
 * Falls back to the regular button when the script cannot load.
 */
function AndroidGoogleButton({
  onFallback,
  onBusy,
  onError,
}: {
  onFallback: () => void;
  onBusy: (busy: boolean) => void;
  onError: (message: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    renderGoogleButton(el, {
      onStart: () => onBusy(true),
      onError: (e) => {
        console.error(e);
        onBusy(false);
        onError(sk.auth.error);
      },
    }).catch(() => {
      if (!cancelled) onFallback();
    });
    return () => {
      cancelled = true;
    };
    // Rendered once; the handlers only set state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={ref} className={s.googleButton} />;
}

export function SignInScreen({ error }: { error?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | undefined>(error);
  const [mode, setMode] = useState<SignInMode>(getSignInMode);
  const [useGis, setUseGis] = useState(() => isAndroid() && googleButtonAvailable());

  const signIn = () => {
    setBusy(true);
    setErr(undefined);
    signInWithGoogle()
      .catch((e: unknown) => {
        const code = authErrorCode(e);
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          setErr(sk.auth.popupClosed);
        } else if (code === POPUP_BLOCKED) {
          setErr(sk.auth.popupBlocked);
        } else {
          console.error(e);
          setErr(sk.auth.error);
        }
      })
      .finally(() => setBusy(false));
  };

  const otherMode: SignInMode = mode === 'popup' ? 'redirect' : 'popup';

  return (
    <Shell>
      <h1 className={s.title}>{sk.appName}</h1>
      <p className={s.tagline}>{sk.auth.tagline}</p>
      <div className={s.actions}>
        {err && (
          <p className={s.error} role="alert">
            {err}
          </p>
        )}
        {useGis ? (
          <>
            <AndroidGoogleButton onFallback={() => setUseGis(false)} onBusy={setBusy} onError={setErr} />
            {busy && <p className={s.small}>{sk.auth.signingIn}</p>}
          </>
        ) : (
          <Button variant="primary" size="large" block onClick={signIn} disabled={busy}>
            {!busy && <GoogleMark />}
            {busy ? sk.auth.signingIn : sk.auth.signIn}
          </Button>
        )}
        {/* Redirect breaks on Android (see isAndroid), so the switch is not offered there. */}
        {!isAndroid() && (
          <button
            type="button"
            className={s.linkBtn}
            onClick={() => {
              setSignInMode(otherMode);
              setMode(otherMode);
            }}
          >
            {mode === 'popup' ? sk.auth.tryRedirect : sk.auth.usePopup}
          </button>
        )}
        <p className={s.small}>{sk.auth.privacy}</p>
      </div>
    </Shell>
  );
}

export function NoAccessScreen({ email }: { email: string }) {
  return (
    <Shell>
      <h1 className={s.title}>{sk.auth.noAccessTitle}</h1>
      <p className={s.tagline}>{sk.auth.noAccessText}</p>
      <p className={s.small}>
        {sk.auth.signedInAs} <span className={s.code}>{email}</span>
      </p>
      <div className={s.actions}>
        <Button variant="secondary" size="large" block icon="logout" onClick={() => void signOut()}>
          {sk.auth.signOut}
        </Button>
      </div>
    </Shell>
  );
}

export function LoadingScreen() {
  return (
    <div className={s.wrap} aria-busy="true">
      <div className={s.card}>
        <div className={s.spinner} />
        <p className="visually-hidden">{sk.common.loading}</p>
      </div>
    </div>
  );
}

export function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Shell>
      <h1 className={s.title}>{sk.errors.generic}</h1>
      <p className={s.tagline}>{message}</p>
      <div className={s.actions}>
        <Button variant="primary" size="large" block onClick={onRetry}>
          {sk.common.retry}
        </Button>
        <Button variant="ghost" block icon="logout" onClick={() => void signOut()}>
          {sk.auth.signOut}
        </Button>
      </div>
    </Shell>
  );
}

export function UnconfiguredScreen() {
  return (
    <Shell>
      <h1 className={s.title}>{sk.appName}</h1>
      <p className={s.tagline}>
        Chýba konfigurácia Firebase. Skopíruj <span className={s.code}>.env.example</span> do{' '}
        <span className={s.code}>.env.local</span> a doplň hodnoty (pozri README).
      </p>
    </Shell>
  );
}
