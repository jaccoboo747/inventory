// /authorize (consent), /callback (Google → Firebase) and the landing page.
// Flow: MCP client → consent (per client, browser-bound) → Google sign-in →
// Firebase session of the same user → access check under firestore.rules →
// grant with the Firebase session stored encrypted in its props.

import {
  AuthorizationError,
  authorizationErrorRedirect,
  CimdFetchError,
} from '@cloudflare/workers-oauth-provider';
import { allowedRedirectHosts, identityConfig, isAllowedRedirect, type Env, type Props } from './env';
import { Firestore, FirestoreError } from './firestore';
import {
  exchangeGoogleCode,
  firebaseSignInWithGoogle,
  googleAuthorizeUrl,
  pkceChallenge,
  randomToken,
  UpstreamUnavailableError,
} from './identity';
import { consentPage, landingPage, messagePage } from './pages';
import { SCOPE_READ, SCOPE_WRITE } from './tools';

interface UpstreamData {
  verifier: string;
  nonce: string;
}

function callbackUrl(env: Env): string {
  return new URL('/callback', env.MCP_RESOURCE).toString();
}

function formTargets(env: Env): string[] {
  return allowedRedirectHosts(env).map((h) => `https://${h}`);
}

/** Copies the library's headers (binding cookies, anti-framing) onto our response. */
function withHeaders(res: Response, extra: Headers): Response {
  for (const c of extra.getSetCookie()) res.headers.append('Set-Cookie', c);
  for (const [k, v] of extra) {
    if (k === 'set-cookie') continue;
    if (k === 'content-security-policy') res.headers.append(k, v);
    else res.headers.set(k, v);
  }
  return res;
}

function redirect(headers: Headers, location: string): Response {
  headers.set('Location', location);
  headers.set('Cache-Control', 'no-store');
  return new Response(null, { status: 302, headers });
}

async function showConsent(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const authRequest = await oauth.parseAuthRequest(request);
  if (!isAllowedRedirect(env, authRequest.redirectUri)) {
    return messagePage(
      'Neznáma aplikácia',
      'Tento konektor sa dá pripojiť iba do Claude alebo ChatGPT. Pokus o pripojenie z inej adresy bol zastavený.',
      { status: 403 },
    );
  }
  const details = await oauth.describeConsent(authRequest);
  const consent = await oauth.beginConsent(authRequest);
  const res = consentPage(
    {
      clientName: details.clientName,
      clientDomain: details.clientDomain,
      redirectHost: details.redirectHost,
      handle: consent.handle,
    },
    formTargets(env),
  );
  return withHeaders(res, consent.headers);
}

async function submitConsent(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const form = await request.formData();
  const handle = String(form.get('handle') ?? '');
  if (form.get('decision') !== 'approve') {
    const denied = await oauth.denyConsent(request, handle);
    return redirect(denied.headers, denied.redirectTo);
  }
  const wanted = new Set(form.getAll('scope').map(String));
  const scope = [SCOPE_READ, ...(wanted.has(SCOPE_WRITE) ? [SCOPE_WRITE] : [])];
  const approved = await oauth.approveConsent(request, handle, { scope });

  const verifier = randomToken(48);
  const nonce = randomToken(24);
  const { state, headers } = await oauth.beginUpstream(approved.request, {
    data: { verifier, nonce } satisfies UpstreamData,
    headers: approved.headers,
  });
  const url = googleAuthorizeUrl({
    clientId: env.GOOGLE_CLIENT_ID,
    redirectUri: callbackUrl(env),
    state,
    codeChallenge: await pkceChallenge(verifier),
    nonce,
  });
  return redirect(headers, url);
}

/** Reads the caller's own user doc: firestore.rules allow it only for allowlisted accounts. */
async function hasAccess(env: Env, uid: string, idToken: string): Promise<boolean> {
  const fs = new Firestore({
    projectId: env.FIREBASE_PROJECT_ID,
    idToken,
    emulatorOrigin: env.FIRESTORE_EMULATOR_ORIGIN || undefined,
  });
  try {
    await fs.get('users', uid);
    return true;
  } catch (e) {
    if (e instanceof FirestoreError && e.permissionDenied) return false;
    throw e;
  }
}

async function callback(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const { request: original, data, headers } = await oauth.finishUpstream<UpstreamData>(request);
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  if (params.get('error') || !code) {
    return redirect(headers, authorizationErrorRedirect(original, 'access_denied'));
  }

  const cfg = identityConfig(env);
  const googleIdToken = await exchangeGoogleCode(cfg, {
    code,
    verifier: data.verifier,
    redirectUri: callbackUrl(env),
    nonce: data.nonce,
  });
  const session = await firebaseSignInWithGoogle(cfg, googleIdToken);
  const denyBack = authorizationErrorRedirect(original, 'access_denied');
  if (!session.emailVerified || !(await hasAccess(env, session.uid, session.idToken))) {
    return withHeaders(
      messagePage(
        'Nemáš prístup',
        `Účet ${session.email} nie je medzi pozvanými používateľmi appky Špajzly. Prihlás sa účtom, ktorý používaš v appke.`,
        { status: 403, backTo: denyBack },
      ),
      headers,
    );
  }

  const props: Props = {
    uid: session.uid,
    email: session.email,
    fbIdToken: session.idToken,
    fbRefreshToken: session.refreshToken,
    fbIdTokenExpiresAt: session.idTokenExpiresAt,
  };
  const { redirectTo } = await oauth.completeAuthorization({
    request: original,
    userId: session.uid,
    metadata: {},
    scope: original.scope,
    props,
  });
  return redirect(headers, redirectTo);
}

function errorResponse(e: unknown, env: Env): Response {
  if (e instanceof AuthorizationError) {
    if (e.redirectTo && e.redirectUri && isAllowedRedirect(env, e.redirectUri)) {
      return Response.redirect(e.redirectTo, 302);
    }
    return messagePage('Prihlásenie sa nepodarilo', `${e.description ?? e.code} Spusti pripojenie znova v Claude alebo ChatGPT.`);
  }
  if (e instanceof CimdFetchError) {
    return messagePage('Neznáma aplikácia', 'Aplikáciu, ktorá žiada prístup, sa nepodarilo overiť.');
  }
  if (e instanceof UpstreamUnavailableError) {
    return messagePage('Služba je nedostupná', 'Google alebo Firebase teraz neodpovedá. Skús to o chvíľu.', {
      status: 503,
    });
  }
  const message = e instanceof Error ? e.message : '';
  console.error('auth error', message.slice(0, 120));
  // Our own upstream error codes carry no secrets; showing them makes failures diagnosable.
  const code = /^(google_token|firebase_signin)_[A-Za-z0-9_ :.-]{1,100}$/.test(message) ? ` (kód: ${message})` : '';
  return messagePage('Prihlásenie sa nepodarilo', `Nastala neočakávaná chyba${code}. Spusti pripojenie znova v Claude alebo ChatGPT.`, {
    status: 500,
  });
}

export const authHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/authorize' && request.method === 'GET') return await showConsent(request, env);
      if (url.pathname === '/authorize' && request.method === 'POST') return await submitConsent(request, env);
      if (url.pathname === '/callback' && request.method === 'GET') return await callback(request, env);
      if (url.pathname === '/' && request.method === 'GET') return landingPage(env.APP_URL, env.MCP_RESOURCE);
      return new Response('Not found', { status: 404 });
    } catch (e) {
      return errorResponse(e, env);
    }
  },
} satisfies ExportedHandler<Env>;
