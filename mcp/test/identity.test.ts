import { describe, expect, it } from 'vitest';
import { formatLocalTime, isAllowedRedirect, parseLocalTime, todayIn, type Env } from '../src/env';
import {
  exchangeGoogleCode,
  googleAuthorizeUrl,
  pkceChallenge,
  refreshFirebaseSession,
  SessionRevokedError,
  UpstreamUnavailableError,
  type IdentityConfig,
} from '../src/identity';
import { consentPage, escapeHtml } from '../src/pages';

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const fakeJwt = (claims: unknown) => `h.${b64(claims)}.s`;

function cfg(status: number, body: unknown): IdentityConfig {
  return {
    firebaseApiKey: 'k',
    firebaseAuthDomain: 'app.web.app',
    googleClientId: 'cid',
    googleClientSecret: 'sec',
    fetch: (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch,
  };
}

describe('Google code exchange', () => {
  const p = { code: 'c', verifier: 'v', redirectUri: 'https://x/callback', nonce: 'n1' };

  it('accepts a token for our client with our nonce', async () => {
    const t = fakeJwt({ aud: 'cid', nonce: 'n1', email: 'a@x.sk' });
    expect(await exchangeGoogleCode(cfg(200, { id_token: t }), p)).toBe(t);
  });

  it('rejects another audience or nonce', async () => {
    await expect(exchangeGoogleCode(cfg(200, { id_token: fakeJwt({ aud: 'other', nonce: 'n1' }) }), p)).rejects.toThrow(/audience/);
    await expect(exchangeGoogleCode(cfg(200, { id_token: fakeJwt({ aud: 'cid', nonce: 'x' }) }), p)).rejects.toThrow(/nonce/);
  });

  it('treats 5xx as transient', async () => {
    await expect(exchangeGoogleCode(cfg(503, {}), p)).rejects.toBeInstanceOf(UpstreamUnavailableError);
  });
});

describe('Firebase refresh', () => {
  it('maps revoked sessions to SessionRevokedError', async () => {
    for (const message of ['TOKEN_EXPIRED', 'USER_DISABLED', 'INVALID_REFRESH_TOKEN']) {
      await expect(refreshFirebaseSession(cfg(400, { error: { message } }), 'r')).rejects.toBeInstanceOf(SessionRevokedError);
    }
  });

  it('maps other failures to transient errors', async () => {
    await expect(refreshFirebaseSession(cfg(500, {}), 'r')).rejects.toBeInstanceOf(UpstreamUnavailableError);
  });

  it('returns the new tokens', async () => {
    const r = await refreshFirebaseSession(
      cfg(200, { id_token: 'i', refresh_token: 'r2', expires_in: '3600', user_id: 'u' }),
      'r',
    );
    expect(r).toMatchObject({ idToken: 'i', refreshToken: 'r2', uid: 'u' });
  });
});

describe('PKCE and authorize URL', () => {
  it('matches the RFC 7636 example', async () => {
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('asks Google only for openid email with PKCE', () => {
    const u = new URL(googleAuthorizeUrl({ clientId: 'cid', redirectUri: 'https://x/callback', state: 's', codeChallenge: 'c', nonce: 'n' }));
    expect(u.origin).toBe('https://accounts.google.com');
    expect(u.searchParams.get('scope')).toBe('openid email');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  });
});

describe('redirect allowlist', () => {
  const env = { ALLOWED_REDIRECT_HOSTS: 'claude.ai, claude.com' } as Env;

  it('allows only https on listed hosts', () => {
    expect(isAllowedRedirect(env, 'https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isAllowedRedirect(env, 'https://CLAUDE.com/cb')).toBe(true);
    expect(isAllowedRedirect(env, 'http://claude.ai/cb')).toBe(false);
    expect(isAllowedRedirect(env, 'https://claude.ai.evil.com/cb')).toBe(false);
    expect(isAllowedRedirect(env, 'https://evil.com/?claude.ai')).toBe(false);
    expect(isAllowedRedirect(env, 'not a url')).toBe(false);
  });

  it('allows loopback only in development', () => {
    expect(isAllowedRedirect(env, 'http://localhost:6274/cb')).toBe(false);
    expect(isAllowedRedirect({ ...env, DEV_ALLOW_LOOPBACK: '1' }, 'http://localhost:6274/cb')).toBe(true);
  });
});

describe('todayIn', () => {
  it('uses the household time zone', () => {
    const lateUtc = new Date('2026-12-31T23:30:00Z');
    expect(todayIn('Europe/Bratislava', lateUtc)).toBe('2027-01-01');
    expect(todayIn('UTC', lateUtc)).toBe('2026-12-31');
  });
});

describe('local time', () => {
  it('formats and parses Bratislava time across DST', () => {
    const winter = Date.parse('2026-12-25T07:30:00Z');
    expect(formatLocalTime(winter, 'Europe/Bratislava')).toBe('2026-12-25 08:30');
    expect(parseLocalTime('2026-12-25 08:30', 'Europe/Bratislava')).toBe(winter);
    const summer = Date.parse('2026-07-01T06:00:00Z');
    expect(formatLocalTime(summer, 'Europe/Bratislava')).toBe('2026-07-01 08:00');
    expect(parseLocalTime('2026-07-01T08:00', 'Europe/Bratislava')).toBe(summer);
    expect(parseLocalTime('2026-12-25', 'Europe/Bratislava')).toBe(Date.parse('2026-12-24T23:00:00Z'));
  });

  it('rejects invalid times', () => {
    for (const t of ['2026-02-30', '2026-13-01', '2026-12-25 24:00', 'dnes', '25.12.2026']) {
      expect(parseLocalTime(t, 'Europe/Bratislava')).toBeNull();
    }
  });
});

describe('pages', () => {
  it('escapes client supplied text', async () => {
    expect(escapeHtml(`<img src=x onerror="a">'&`)).toBe('&#60;img src=x onerror=&#34;a&#34;&#62;&#39;&#38;');
    const res = consentPage({ clientName: '<script>x</script>', redirectHost: 'claude.ai', handle: '"h' }, ['https://claude.ai']);
    const html = await res.text();
    expect(html).not.toContain('<script>x');
    expect(html).toContain('value="&#34;h"');
    expect(res.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('Content-Security-Policy')).toContain('form-action');
  });
});
