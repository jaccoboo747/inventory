import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import type { IdentityConfig } from './identity';

export interface Env {
  OAUTH_KV: KVNamespace;
  /** Injected by OAuthProvider into the default handler's env. */
  OAUTH_PROVIDER: OAuthHelpers;

  /** Public URL of the MCP endpoint, e.g. https://spajzly-mcp.example.workers.dev/mcp */
  MCP_RESOURCE: string;
  APP_URL: string;
  FIREBASE_API_KEY: string;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_AUTH_DOMAIN: string;
  GOOGLE_CLIENT_ID: string;
  /** Secret (wrangler secret put). */
  GOOGLE_CLIENT_SECRET: string;
  /** Comma separated hostnames MCP clients may redirect to, e.g. "claude.ai,claude.com". */
  ALLOWED_REDIRECT_HOSTS: string;
  TIME_ZONE?: string;
  WARN_DAYS?: string;
  /** Local development only: allow loopback redirect URIs (MCP Inspector). */
  DEV_ALLOW_LOOPBACK?: string;
  /** Local development only: emulator origins. */
  FIRESTORE_EMULATOR_ORIGIN?: string;
  AUTH_EMULATOR_ORIGIN?: string;
}

/** Encrypted per grant by the OAuth provider; never logged or returned. */
export interface Props extends Record<string, unknown> {
  uid: string;
  email: string;
  fbIdToken: string;
  fbRefreshToken: string;
  /** Millis since epoch. */
  fbIdTokenExpiresAt: number;
}

export function identityConfig(env: Env): IdentityConfig {
  return {
    firebaseApiKey: env.FIREBASE_API_KEY,
    firebaseAuthDomain: env.FIREBASE_AUTH_DOMAIN,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    authEmulatorOrigin: env.AUTH_EMULATOR_ORIGIN || undefined,
  };
}

export function allowedRedirectHosts(env: Env): string[] {
  return env.ALLOWED_REDIRECT_HOSTS.split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Only known MCP clients (Claude, optionally ChatGPT) may receive tokens. */
export function isAllowedRedirect(env: Env, uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (env.DEV_ALLOW_LOOPBACK === '1' && u.protocol === 'http:' && LOOPBACK.has(u.hostname)) return true;
  return u.protocol === 'https:' && allowedRedirectHosts(env).includes(u.hostname.toLowerCase());
}

/** Today's date in the household's time zone, 'YYYY-MM-DD'. */
export function todayIn(timeZone: string | undefined, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || 'Europe/Bratislava',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
