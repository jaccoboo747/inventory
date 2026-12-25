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
 * Default: popup everywhere. Popups work in iOS standalone PWAs as long as
 * authDomain is the app's own domain; if that fails on a device, the user can
 * switch to redirect on the sign-in screen and the choice is remembered.
 */
export function getSignInMode(): SignInMode {
  return localStorage.getItem(MODE_KEY) === 'redirect' ? 'redirect' : 'popup';
}

export function setSignInMode(mode: SignInMode) {
  localStorage.setItem(MODE_KEY, mode);
}

export async function signInWithGoogle(): Promise<void> {
  const auth = getAuthInstance();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  if (getSignInMode() === 'redirect') {
    await signInWithRedirect(auth, provider);
    return;
  }
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return;
    }
    throw e;
  }
}

/** Surfaces errors from a redirect sign-in that finished on page load. */
export async function completeRedirectSignIn(): Promise<void> {
  await getRedirectResult(getAuthInstance());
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
