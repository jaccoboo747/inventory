// Google Identity Services "Sign in with Google" button, used on Android.
// With FedCM (use_fedcm_for_button) Chrome shows its own account sheet and
// hands the ID token to this page directly: no popup window and no redirect
// back to /__/auth/handler, which Android hands to the installed app and
// breaks ("missing initial state"). The ID token is exchanged for a Firebase
// session with signInWithCredential.
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { getAuthInstance, usingEmulators } from './firebase';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

interface GisCredentialResponse {
  credential?: string;
}
interface GisId {
  initialize(config: Record<string, unknown>): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GisId } };
  }
}

/** Needs the OAuth web client id; the Auth emulator cannot verify real Google tokens. */
export function googleButtonAvailable(): boolean {
  return Boolean(clientId) && !usingEmulators;
}

let loading: Promise<GisId> | null = null;

function loadGis(): Promise<GisId> {
  loading ??= new Promise<GisId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () => {
      const id = window.google?.accounts?.id;
      if (id) resolve(id);
      else reject(new Error('Google Identity Services did not load'));
    };
    script.onerror = () => reject(new Error('Google Identity Services did not load'));
    document.head.appendChild(script);
  }).catch((e: unknown) => {
    loading = null; // allow a retry later (e.g. after going online)
    throw e;
  });
  return loading;
}

export interface GoogleButtonHandlers {
  /** Sign-in started (token received); Firebase is signing in. */
  onStart: () => void;
  onError: (e: unknown) => void;
}

/** Renders the button into `parent`. Rejects when the script cannot load (offline, blocked). */
export async function renderGoogleButton(parent: HTMLElement, h: GoogleButtonHandlers): Promise<void> {
  const id = await loadGis();
  id.initialize({
    client_id: clientId,
    use_fedcm_for_button: true,
    use_fedcm_for_prompt: true,
    auto_select: false,
    context: 'signin',
    callback: (resp: GisCredentialResponse) => {
      if (!resp.credential) {
        h.onError(new Error('No credential'));
        return;
      }
      h.onStart();
      signInWithCredential(getAuthInstance(), GoogleAuthProvider.credential(resp.credential)).catch(h.onError);
    },
  });
  id.renderButton(parent, {
    type: 'standard',
    theme: 'filled_blue',
    size: 'large',
    shape: 'pill',
    text: 'signin_with',
    logo_alignment: 'left',
    locale: 'sk',
    width: Math.min(400, Math.max(200, Math.round(parent.clientWidth || 320))),
  });
}
