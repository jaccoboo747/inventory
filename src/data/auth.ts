import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import { clearIndexedDbPersistence, terminate } from 'firebase/firestore';
import { getAuthInstance, getDb } from './firebase';

export interface AppUser {
  uid: string;
  email: string; // lowercased
  displayName: string | null;
  photoURL: string | null;
}

export type SignInMode = 'popup' | 'redirect';

const MODE_KEY = 'auth-mode';
/** Set right before a redirect sign-in; if we come back signed out, the redirect failed. */
const PENDING_KEY = 'auth-redirect-pending';
const PENDING_MAX_AGE_MS = 15 * 60_000;

function toAppUser(u: User): AppUser {
  return {
    uid: u.uid,
    email: (u.email ?? '').toLowerCase(),
    displayName: u.displayName,
    photoURL: u.photoURL,
  };
}

export function watchAuth(cb: (user: AppUser | null) => void): () => void {
  return onAuthStateChanged(getAuthInstance(), (u) => cb(u ? toAppUser(u) : null));
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * On Android the redirect comes back to /__/auth/handler in another browsing
 * context (a Custom Tab or the installed app), which loses the sign-in state
 * ("missing initial state"). There, sign-in always uses the popup.
 */
export function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent);
}

/**
 * Default: popup everywhere. Popups work in iOS standalone PWAs as long as
 * authDomain is the app's own domain; if that fails on a device, the user can
 * switch to redirect on the sign-in screen and the choice is remembered
 * (never on Android, see isAndroid).
 */
export function getSignInMode(): SignInMode {
  if (isAndroid()) return 'popup';
  return localStorage.getItem(MODE_KEY) === 'redirect' ? 'redirect' : 'popup';
}

/** Thrown when the browser blocked the sign-in popup and redirect is not an option. */
export const POPUP_BLOCKED = 'app/popup-blocked';

async function startRedirect(): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  localStorage.setItem(PENDING_KEY, String(Date.now()));
  await signInWithRedirect(getAuthInstance(), provider);
}

export function setSignInMode(mode: SignInMode) {
  localStorage.setItem(MODE_KEY, mode);
}

export async function signInWithGoogle(): Promise<void> {
  const auth = getAuthInstance();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  if (getSignInMode() === 'redirect') return startRedirect();
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      if (isAndroid()) throw Object.assign(new Error('Popup blocked'), { code: POPUP_BLOCKED });
      return startRedirect();
    }
    throw e;
  }
}

/**
 * Finishes a redirect sign-in on page load. Returns true when a redirect was
 * started recently but did not sign the user in: the remembered mode is then
 * reset to popup so the next attempt uses the other way.
 */
export async function completeRedirectSignIn(): Promise<boolean> {
  const started = Number(localStorage.getItem(PENDING_KEY) ?? 0);
  if (started) localStorage.removeItem(PENDING_KEY);
  const result = await getRedirectResult(getAuthInstance());
  const failed = !result && started > 0 && Date.now() - started < PENDING_MAX_AGE_MS && !getAuthInstance().currentUser;
  if (failed) setSignInMode('popup');
  return failed;
}

/** Signs out and wipes the local Firestore cache (shared devices). */
export async function signOut(): Promise<void> {
  await fbSignOut(getAuthInstance());
  try {
    const db = getDb();
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (e) {
    console.warn('Could not clear local cache', e);
  }
  window.location.replace('/');
}

export function authErrorCode(e: unknown): string | undefined {
  return (e as { code?: string } | null)?.code;
}
