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
const DEFAULT_TZ = 'Europe/Bratislava';

function wallClock(ms: number, timeZone: string): { y: number; mo: number; d: number; h: number; mi: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour'), mi: get('minute') };
}

/** Epoch ms as local "YYYY-MM-DD HH:MM" in the household's time zone. */
export function formatLocalTime(ms: number, timeZone = DEFAULT_TZ): string {
  const w = wallClock(ms, timeZone);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${w.y}-${p(w.mo)}-${p(w.d)} ${p(w.h)}:${p(w.mi)}`;
}

/** Local "YYYY-MM-DD" or "YYYY-MM-DD HH:MM" (also with "T") in the time zone → epoch ms; null if invalid. */
export function parseLocalTime(text: string, timeZone = DEFAULT_TZ): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4] ?? '0', m[5] ?? '0'].map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  if (new Date(wanted).getUTCDate() !== d) return null;
  const offsetAt = (t: number) => {
    const w = wallClock(t, timeZone);
    return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - t;
  };
  const first = wanted - offsetAt(wanted);
  return wanted - offsetAt(first);
}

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
