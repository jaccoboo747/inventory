// Google sign-in (OAuth code flow with PKCE) and its exchange for a Firebase
// session of the same user. The Worker never holds admin credentials: it acts
// only with the Firebase ID token of the person who signed in.

export interface IdentityConfig {
  firebaseApiKey: string;
  /** Firebase Auth authorized domain used as requestUri, e.g. 'spajzly.web.app'. */
  firebaseAuthDomain: string;
  googleClientId: string;
  googleClientSecret: string;
  /** e.g. 'http://127.0.0.1:9099' for the Auth emulator. */
  authEmulatorOrigin?: string;
  fetch?: typeof fetch;
}

export interface FirebaseSession {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
  refreshToken: string;
  /** Millis since epoch. */
  idTokenExpiresAt: number;
}

/** Thrown when the Firebase session can never be refreshed (user disabled, token revoked). */
export class SessionRevokedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'SessionRevokedError';
  }
}

/** Thrown for transient upstream failures (network, 5xx, rate limit). */
export class UpstreamUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'UpstreamUnavailableError';
  }
}

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

export function googleAuthorizeUrl(p: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  nonce: string;
}): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: 'openid email',
    state: p.state,
    code_challenge: p.codeChallenge,
    code_challenge_method: 'S256',
    nonce: p.nonce,
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH}?${q}`;
}

function fetchOf(cfg: IdentityConfig): typeof fetch {
  return cfg.fetch ?? ((input, init) => fetch(input, init));
}

/** Decodes a JWT payload without verifying it (only for tokens received directly over TLS). */
export function jwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split('.')[1];
  if (!part) throw new Error('Malformed JWT');
  const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(json, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

/**
 * Exchanges Google's authorization code for an ID token. The token comes
 * straight from Google's token endpoint over TLS, authenticated with our
 * client secret, so (per OIDC Core 3.1.3.7) its signature need not be checked;
 * audience and nonce still are.
 */
export async function exchangeGoogleCode(
  cfg: IdentityConfig,
  p: { code: string; verifier: string; redirectUri: string; nonce: string },
): Promise<string> {
  let res: Response;
  try {
    res = await fetchOf(cfg)(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: p.code,
        code_verifier: p.verifier,
        redirect_uri: p.redirectUri,
        client_id: cfg.googleClientId,
        client_secret: cfg.googleClientSecret,
      }),
    });
  } catch {
    throw new UpstreamUnavailableError('google_token_network');
  }
  if (res.status >= 500) throw new UpstreamUnavailableError(`google_token_${res.status}`);
  const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok || !body.id_token) throw new Error(`google_token_${body.error ?? res.status}`);
  const claims = jwtPayload(body.id_token);
  if (claims.aud !== cfg.googleClientId) throw new Error('google_token_audience');
  if (claims.nonce !== p.nonce) throw new Error('google_token_nonce');
  return body.id_token;
}

function identityToolkitBase(cfg: IdentityConfig): string {
  return cfg.authEmulatorOrigin
    ? `${cfg.authEmulatorOrigin}/identitytoolkit.googleapis.com`
    : 'https://identitytoolkit.googleapis.com';
}

function secureTokenBase(cfg: IdentityConfig): string {
  return cfg.authEmulatorOrigin
    ? `${cfg.authEmulatorOrigin}/securetoken.googleapis.com`
    : 'https://securetoken.googleapis.com';
}

/** Signs in to Firebase Auth with the Google ID token (same user as in the app). */
export async function firebaseSignInWithGoogle(cfg: IdentityConfig, googleIdToken: string): Promise<FirebaseSession> {
  const url = `${identityToolkitBase(cfg)}/v1/accounts:signInWithIdp?key=${encodeURIComponent(cfg.firebaseApiKey)}`;
  let res: Response;
  try {
    res = await fetchOf(cfg)(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        postBody: new URLSearchParams({ id_token: googleIdToken, providerId: 'google.com' }).toString(),
        requestUri: `https://${cfg.firebaseAuthDomain}`,
        returnSecureToken: true,
        returnIdpCredential: false,
      }),
    });
  } catch {
    throw new UpstreamUnavailableError('firebase_signin_network');
  }
  if (res.status >= 500) throw new UpstreamUnavailableError(`firebase_signin_${res.status}`);
  const body = (await res.json().catch(() => ({}))) as {
    localId?: string;
    email?: string;
    emailVerified?: boolean;
    idToken?: string;
    refreshToken?: string;
    expiresIn?: string;
    error?: { message?: string };
  };
  if (!res.ok || !body.localId || !body.idToken || !body.refreshToken || !body.email) {
    throw new Error(`firebase_signin_${body.error?.message ?? res.status}`);
  }
  return {
    uid: body.localId,
    email: body.email.toLowerCase(),
    emailVerified: body.emailVerified === true,
    idToken: body.idToken,
    refreshToken: body.refreshToken,
    idTokenExpiresAt: Date.now() + Number(body.expiresIn ?? '3600') * 1000,
  };
}

const TERMINAL_REFRESH_ERRORS = ['TOKEN_EXPIRED', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_REFRESH_TOKEN'];

/** Gets a fresh Firebase ID token. Throws SessionRevokedError when that can never work again. */
export async function refreshFirebaseSession(
  cfg: IdentityConfig,
  refreshToken: string,
): Promise<{ idToken: string; refreshToken: string; idTokenExpiresAt: number; uid: string }> {
  const url = `${secureTokenBase(cfg)}/v1/token?key=${encodeURIComponent(cfg.firebaseApiKey)}`;
  let res: Response;
  try {
    res = await fetchOf(cfg)(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    });
  } catch {
    throw new UpstreamUnavailableError('firebase_refresh_network');
  }
  const body = (await res.json().catch(() => ({}))) as {
    id_token?: string;
    refresh_token?: string;
    expires_in?: string;
    user_id?: string;
    error?: { message?: string };
  };
  if (res.ok && body.id_token && body.refresh_token && body.user_id) {
    return {
      idToken: body.id_token,
      refreshToken: body.refresh_token,
      idTokenExpiresAt: Date.now() + Number(body.expires_in ?? '3600') * 1000,
      uid: body.user_id,
    };
  }
  const reason = body.error?.message ?? String(res.status);
  if (res.status === 400 && TERMINAL_REFRESH_ERRORS.some((t) => reason.startsWith(t))) {
    throw new SessionRevokedError(reason);
  }
  throw new UpstreamUnavailableError(`firebase_refresh_${reason}`);
}
