// Špajzly MCP connector: one Worker that is both the OAuth authorization
// server for MCP clients (Claude) and the MCP endpoint at /mcp.

import { OAuthError, OAuthProvider, type OAuthResourceAuth } from '@cloudflare/workers-oauth-provider';
import { createMcpHandler } from 'agents/mcp/server';
import { env as workerEnv } from 'cloudflare:workers';
import { authHandler } from './auth-handler';
import { identityConfig, isAllowedRedirect, todayIn, type Env, type Props } from './env';
import { Firestore } from './firestore';
import { refreshFirebaseSession, SessionRevokedError } from './identity';
import { SCOPE_READ, SCOPE_WRITE, createServer } from './tools';

/** Access tokens live a bit shorter than the Firebase ID token they carry (1 h). */
const MAX_ACCESS_TTL = 50 * 60;
const MIN_ACCESS_TTL = 5 * 60;
const SKEW_MS = 2 * 60 * 1000;

function accessTtlFor(props: Props): number {
  const left = Math.floor((props.fbIdTokenExpiresAt - Date.now() - SKEW_MS) / 1000);
  return Math.max(MIN_ACCESS_TTL, Math.min(MAX_ACCESS_TTL, left));
}

async function refreshedProps(env: Env, props: Props): Promise<Props> {
  try {
    const s = await refreshFirebaseSession(identityConfig(env), props.fbRefreshToken);
    if (s.uid !== props.uid) throw new SessionRevokedError('uid_mismatch');
    return { ...props, fbIdToken: s.idToken, fbRefreshToken: s.refreshToken, fbIdTokenExpiresAt: s.idTokenExpiresAt };
  } catch (e) {
    if (e instanceof SessionRevokedError) {
      throw new OAuthError('invalid_grant', { description: 'Prihlásenie do Špajzly vypršalo, pripoj konektor znova.' });
    }
    throw new OAuthError('temporarily_unavailable', { description: 'Firebase je nedostupný.', statusCode: 503 });
  }
}

/** Per-isolate cache so a burst of tool calls refreshes the Firebase token once. */
const freshTokens = new Map<string, { idToken: string; expiresAt: number }>();

async function idTokenFor(env: Env, props: Props): Promise<string> {
  const now = Date.now();
  if (props.fbIdTokenExpiresAt - now > SKEW_MS) return props.fbIdToken;
  const cached = freshTokens.get(props.uid);
  if (cached && cached.expiresAt - now > SKEW_MS) return cached.idToken;
  const s = await refreshFirebaseSession(identityConfig(env), props.fbRefreshToken);
  freshTokens.set(props.uid, { idToken: s.idToken, expiresAt: s.idTokenExpiresAt });
  return s.idToken;
}

/** Logs JSON-RPC method and tool name only (never arguments or tokens). */
async function logRpc(request: Request): Promise<void> {
  if (request.method !== 'POST') return;
  try {
    const body = (await request.clone().json()) as unknown;
    for (const m of Array.isArray(body) ? body : [body]) {
      const msg = m as { method?: unknown; params?: { name?: unknown } };
      if (typeof msg.method !== 'string') continue;
      const tool = msg.method === 'tools/call' && typeof msg.params?.name === 'string' ? ` ${msg.params.name.slice(0, 40)}` : '';
      console.log('rpc', `${msg.method.slice(0, 40)}${tool}`);
    }
  } catch {
    // Not JSON: the MCP handler answers it.
  }
}

const mcpApi = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props: Props; auth: OAuthResourceAuth }) {
    const props = ctx.props;
    await logRpc(request);
    if (!ctx.auth.scope.includes(SCOPE_READ)) return new Response('Forbidden', { status: 403 });
    let idToken: string;
    try {
      idToken = await idTokenFor(env, props);
    } catch (e) {
      const status = e instanceof SessionRevokedError ? 401 : 503;
      return new Response(status === 401 ? 'Session expired' : 'Upstream unavailable', { status });
    }
    const fs = new Firestore({
      projectId: env.FIREBASE_PROJECT_ID,
      idToken,
      emulatorOrigin: env.FIRESTORE_EMULATOR_ORIGIN || undefined,
    });
    const warnDays = Math.max(0, Math.min(60, Number(env.WARN_DAYS ?? '7') || 7));
    const handler = createMcpHandler(() =>
      createServer({
        ctx: { fs, uid: props.uid, email: props.email, today: todayIn(env.TIME_ZONE), timeZone: env.TIME_ZONE || undefined },
        warnDays,
        canWrite: ctx.auth.scope.includes(SCOPE_WRITE),
      }),
    );
    return handler(request, env, ctx);
  },
};

export default new OAuthProvider<Env>({
  apiRoute: '/mcp',
  apiHandler: mcpApi as never,
  defaultHandler: authHandler,
  authorizeEndpoint: '/authorize',
  tokenEndpoint: '/oauth/token',
  clientRegistrationEndpoint: '/oauth/register',
  clientIdMetadataDocumentEnabled: true,
  scopesSupported: [SCOPE_READ, SCOPE_WRITE],
  requiredScopes: [SCOPE_READ],
  accessTokenTTL: MAX_ACCESS_TTL,
  // The connection lives while it is used; 60 idle days and it asks to sign in again.
  refreshTokenIdleTTL: 60 * 24 * 3600,
  resourceMetadata: {
    resource: (workerEnv as unknown as Env).MCP_RESOURCE,
    resource_name: 'Špajzly',
  },
  clientRegistrationCallback: ({ clientMetadata }) => {
    const uris = clientMetadata.redirect_uris;
    const env = workerEnv as unknown as Env;
    if (!Array.isArray(uris) || uris.length === 0 || !uris.some((u) => typeof u === 'string' && isAllowedRedirect(env, u))) {
      return { code: 'invalid_redirect_uri', description: 'Only Claude or ChatGPT may connect to this server.', status: 403 };
    }
  },
  tokenExchangeCallback: async ({ grantType, props, env }) => {
    const p = props as Props;
    if (grantType === 'refresh_token') {
      const next = await refreshedProps(env, p);
      freshTokens.delete(p.uid);
      return { newProps: next, accessTokenTTL: accessTtlFor(next) };
    }
    if (grantType === 'authorization_code') return { accessTokenTTL: accessTtlFor(p) };
  },
});
