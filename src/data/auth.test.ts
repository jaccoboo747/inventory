import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signInWithPopup = vi.fn();
const signInWithRedirect = vi.fn(() => Promise.resolve());
const getRedirectResult = vi.fn(() => Promise.resolve(null));
const authInstance = { currentUser: null as unknown };

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {
    setCustomParameters() {}
  },
  getRedirectResult: () => getRedirectResult(),
  onAuthStateChanged: vi.fn(),
  signInWithPopup: (...a: unknown[]) => signInWithPopup(...a),
  signInWithRedirect: () => signInWithRedirect(),
  signOut: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({ clearIndexedDbPersistence: vi.fn(), terminate: vi.fn() }));
vi.mock('./firebase', () => ({ getAuthInstance: () => authInstance, getDb: vi.fn() }));

const auth = await import('./auth');

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
const setUA = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  authInstance.currentUser = null;
});
afterEach(() => vi.restoreAllMocks());

describe('sign-in mode', () => {
  it('never uses redirect on Android, even when it was remembered', async () => {
    setUA(ANDROID);
    auth.setSignInMode('redirect');
    expect(auth.getSignInMode()).toBe('popup');
    signInWithPopup.mockResolvedValueOnce({});
    await auth.signInWithGoogle();
    expect(signInWithPopup).toHaveBeenCalled();
    expect(signInWithRedirect).not.toHaveBeenCalled();
  });

  it('on Android a blocked popup asks to retry instead of redirecting', async () => {
    setUA(ANDROID);
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-blocked' });
    await expect(auth.signInWithGoogle()).rejects.toMatchObject({ code: auth.POPUP_BLOCKED });
    expect(signInWithRedirect).not.toHaveBeenCalled();
  });

  it('elsewhere a blocked popup falls back to redirect', async () => {
    setUA(IPHONE);
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-blocked' });
    await auth.signInWithGoogle();
    expect(signInWithRedirect).toHaveBeenCalled();
  });
});

describe('completeRedirectSignIn', () => {
  it('detects a redirect that came back signed out and resets the mode to popup', async () => {
    setUA(IPHONE);
    auth.setSignInMode('redirect');
    await auth.signInWithGoogle();
    expect(await auth.completeRedirectSignIn()).toBe(true);
    expect(auth.getSignInMode()).toBe('popup');
    // Only once: the next load is a normal one.
    expect(await auth.completeRedirectSignIn()).toBe(false);
  });

  it('is quiet on a normal load and after a successful redirect', async () => {
    setUA(IPHONE);
    expect(await auth.completeRedirectSignIn()).toBe(false);
    auth.setSignInMode('redirect');
    await auth.signInWithGoogle();
    getRedirectResult.mockResolvedValueOnce({ user: {} } as never);
    expect(await auth.completeRedirectSignIn()).toBe(false);
    expect(auth.getSignInMode()).toBe('redirect');
  });
});
