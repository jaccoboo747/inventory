// End-to-end: an MCP client registers, the user consents, "Google" signs in
// (only Google's token endpoint is simulated), Firebase (Auth emulator) issues
// the session, firestore.rules (Firestore emulator) decide access, and the
// client calls tools with its access token.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { encodeFields, type Plain } from '../src/firestore';
import type { Env } from '../src/env';
import { CookieJar, MemoryKV, TEST_RESOURCE } from './worker-stubs';

const PROJECT = 'demo-inventar';
const FS = 'http://127.0.0.1:8080';
const AUTH = 'http://127.0.0.1:9099';
const ORIGIN = new URL(TEST_RESOURCE).origin;
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const CHATGPT_REDIRECT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const CLAUDE = { name: 'Claude', redirect: REDIRECT };

const env = {
  OAUTH_KV: new MemoryKV(),
  MCP_RESOURCE: TEST_RESOURCE,
  APP_URL: 'https://app.test',
  FIREBASE_API_KEY: 'demo-key',
  FIREBASE_PROJECT_ID: PROJECT,
  FIREBASE_AUTH_DOMAIN: 'localhost',
  GOOGLE_CLIENT_ID: 'google-cid',
  GOOGLE_CLIENT_SECRET: 'google-secret',
  ALLOWED_REDIRECT_HOSTS: 'claude.ai,claude.com,chatgpt.com',
  TIME_ZONE: 'Europe/Bratislava',
  FIRESTORE_EMULATOR_ORIGIN: FS,
  AUTH_EMULATOR_ORIGIN: AUTH,
} as unknown as Env;

const ctx = () => ({ waitUntil() {}, passThroughOnException() {}, props: {} }) as unknown as ExecutionContext;

let worker: { fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> };
let googleEmail = 'me@example.com';
const realFetch = globalThis.fetch;

const b64url = (s: string) => Buffer.from(s).toString('base64url');

async function adminSet(path: string, data: Record<string, Plain>) {
  const res = await realFetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: encodeFields(data) }),
  });
  if (!res.ok) throw new Error(`seed ${path}: ${res.status}`);
}

async function call(path: string, init: RequestInit & { jar?: CookieJar } = {}) {
  const headers = new Headers(init.headers);
  if (init.jar) headers.set('Cookie', init.jar.header());
  const res = await worker.fetch(new Request(`${ORIGIN}${path}`, { ...init, headers, redirect: 'manual' }), env, ctx());
  init.jar?.store(res);
  return res;
}

async function s256(v: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  return Buffer.from(d).toString('base64url');
}

beforeAll(async () => {
  await realFetch(`${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await realFetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });

  // Simulate only Google's token endpoint: it returns an ID token for whoever "signed in".
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === 'https://oauth2.googleapis.com/token') {
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('client_secret')).toBe('google-secret');
      expect(body.get('code_verifier')).toBeTruthy();
      const nonce = body.get('code')!.split('.')[1];
      const claims = { iss: 'https://accounts.google.com', aud: 'google-cid', sub: `g-${googleEmail}`, email: googleEmail, email_verified: true, nonce };
      return new Response(JSON.stringify({ id_token: `${b64url('{"alg":"none"}')}.${b64url(JSON.stringify(claims))}.` }));
    }
    return realFetch(input, init);
  });

  worker = (await import('../src/index')).default as unknown as typeof worker;
  await adminSet('allowlist/me@example.com', {});
});

afterAll(() => {
  vi.unstubAllGlobals();
});

async function connect(email: string, scopes = ['inventory.read', 'inventory.write'], client = CLAUDE) {
  googleEmail = email;
  const jar = new CookieJar();

  const reg = await call('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: client.name, redirect_uris: [client.redirect], token_endpoint_auth_method: 'none' }),
  });
  expect(reg.status).toBe(201);
  const { client_id } = (await reg.json()) as { client_id: string };

  const verifier = 'v'.repeat(64);
  const q = new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: client.redirect,
    state: 'st',
    code_challenge: await s256(verifier),
    code_challenge_method: 'S256',
    resource: TEST_RESOURCE,
    scope: 'inventory.read',
  });
  const consent = await call(`/authorize?${q}`, { jar });
  expect(consent.status).toBe(200);
  const html = await consent.text();
  expect(html).toContain(`Povoliť ${client.name} prístup`);
  expect(html).toContain(new URL(client.redirect).hostname);
  const handle = /name="handle" value="([^"]+)"/.exec(html)![1]!;

  const form = new URLSearchParams({ handle, decision: 'approve' });
  for (const sc of scopes) form.append('scope', sc);
  const toGoogle = await call('/authorize', {
    method: 'POST',
    jar,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  expect(toGoogle.status).toBe(302);
  const g = new URL(toGoogle.headers.get('Location')!);
  expect(g.origin).toBe('https://accounts.google.com');
  expect(g.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/callback`);

  // "Google" redirects back; the fake code carries the nonce to the stub.
  const cb = await call(`/callback?state=${g.searchParams.get('state')}&code=c.${g.searchParams.get('nonce')}`, { jar });
  return { cb, client_id, verifier, redirect: client.redirect };
}

type TokenResponse = { access_token: string; refresh_token: string; scope: string; expires_in: number };

async function exchange(cb: Response, client_id: string, verifier: string, redirect = REDIRECT): Promise<TokenResponse> {
  const back = new URL(cb.headers.get('Location')!);
  const tok = await call('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: back.searchParams.get('code')!,
      redirect_uri: redirect,
      client_id,
      code_verifier: verifier,
      resource: TEST_RESOURCE,
    }),
  });
  expect(tok.status).toBe(200);
  return (await tok.json()) as TokenResponse;
}

type RpcResult = { error?: { code: number }; result: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean } };

async function mcp(token: string, body: unknown): Promise<RpcResult> {
  const res = await call('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
  const text = await res.text();
  const data = text.startsWith('{') ? text : text.split('\n').find((l) => l.startsWith('data:'))!.slice(5);
  return JSON.parse(data) as RpcResult;
}

const toolNames = async (token: string) =>
  (await mcp(token, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })).result.tools!.map((x) => x.name).sort();

const callTool = (token: string, name: string, args: unknown) =>
  mcp(token, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } });

async function seedAppHousehold(email: string) {
  const users = (await (
    await realFetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:query`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
  ).json()) as { userInfo: { localId: string; email: string }[] };
  const uid = users.userInfo.find((u) => u.email === email)!.localId;
  // What the app does on first sign-in.
  await adminSet(`users/${uid}`, { activeHouseholdId: uid });
  await adminSet(`households/${uid}`, { name: 'D', ownerId: uid, memberEmails: [email] });
  await adminSet(`households/${uid}/locations/loc-00`, { name: 'Chladnička', order: 0 });
  await adminSet(`households/${uid}/categories/cat-12`, { name: 'Ostatné', order: 12 });
}

describe('connector OAuth flow', () => {
  it('rejects registration for unknown redirect hosts', async () => {
    const res = await call('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'Evil', redirect_uris: ['https://evil.example/cb'] }),
    });
    expect(res.status).toBe(403);
  });

  it('connects ChatGPT the same way (its OAuth redirect is allowed)', async () => {
    const { cb, client_id, verifier, redirect } = await connect('me@example.com', ['inventory.read'], {
      name: 'ChatGPT',
      redirect: CHATGPT_REDIRECT,
    });
    expect(cb.status).toBe(302);
    expect(cb.headers.get('Location')!.startsWith(CHATGPT_REDIRECT)).toBe(true);
    const t = await exchange(cb, client_id, verifier, redirect);
    expect(await toolNames(t.access_token)).toContain('list_inventory');
  });

  it('challenges unauthenticated MCP calls', async () => {
    const res = await call('/mcp', { method: 'POST', body: '{}' });
    expect(res.status).toBe(401);
    expect(res.headers.get('WWW-Authenticate')).toContain('resource_metadata');
  });

  it('turns away a Google account that is not on the allowlist', async () => {
    const { cb } = await connect('stranger@example.com');
    expect(cb.status).toBe(403);
    expect(await cb.text()).toContain('Nemáš prístup');
  });

  it('connects an allowlisted user and serves tools under their identity', async () => {
    const { cb, client_id, verifier } = await connect('me@example.com');
    expect(cb.status).toBe(302);
    const back = new URL(cb.headers.get('Location')!);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get('state')).toBe('st');

    const t = await exchange(cb, client_id, verifier);
    expect(t.scope.split(' ').sort()).toEqual(['inventory.read', 'inventory.write']);
    expect(t.expires_in).toBeLessThanOrEqual(3000);

    // Before the app has created the household the tools explain what to do.
    const early = await callTool(t.access_token, 'list_inventory', {});
    expect(early.result.isError).toBe(true);
    expect(early.result.content![0]!.text).toContain('Otvor najprv appku');

    await seedAppHousehold('me@example.com');
    expect(await toolNames(t.access_token)).toEqual(
      ['add_items', 'consume_item', 'delete_item', 'discard_item', 'list_history', 'list_inventory', 'list_places_and_categories', 'search_products', 'update_item', 'update_product'],
    );

    const add = await callTool(t.access_token, 'add_items', {
      entries: [{ name: 'Mlieko', quantity: 1, unit: 'l', packages: 2, location: 'chladnicka' }],
    });
    expect(add.result.isError).toBeFalsy();
    expect(add.result.content![0]!.text).toContain('"newProduct":true');

    const inv = await callTool(t.access_token, 'list_inventory', {});
    const parsed = JSON.parse(inv.result.content![0]!.text) as { count: number; items: { id: string; product: string; location: string }[] };
    expect(parsed.count).toBe(2);
    expect(parsed.items[0]).toMatchObject({ product: 'Mlieko', location: 'Chladnička' });

    const used = await callTool(t.access_token, 'consume_item', { itemId: parsed.items[0]!.id, amount: 0.25 });
    expect(JSON.parse(used.result.content![0]!.text)).toMatchObject({ remaining: 0.75, finished: false });

    const hist = await callTool(t.access_token, 'list_history', { type: 'added', since: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) });
    const h = JSON.parse(hist.result.content![0]!.text) as { count: number; events: { itemId: string; itemActive: boolean; at: string }[] };
    expect(h.count).toBe(2);
    expect(h.events.map((e) => e.itemId).sort()).toEqual(parsed.items.map((i) => i.id).sort());
    expect(h.events.every((e) => e.itemActive && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(e.at))).toBe(true);
    const badTime = await callTool(t.access_token, 'list_history', { since: '2026-02-30' });
    expect(badTime.result.isError).toBe(true);

    // Invalid input is refused by the schema before reaching Firestore.
    const bad = await callTool(t.access_token, 'add_items', { entries: [{ name: 'X', packages: 500 }] });
    expect(bad.result.isError).toBe(true);

    // Refresh keeps working (Firebase session refreshed through the emulator).
    const refreshed = await call('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id }),
    });
    expect(refreshed.status).toBe(200);
    const t2 = (await refreshed.json()) as TokenResponse;
    expect((await toolNames(t2.access_token)).length).toBe(10);
  });

  it('gives a read-only grant no write tools', async () => {
    const { cb, client_id, verifier } = await connect('me@example.com', ['inventory.read']);
    const t = await exchange(cb, client_id, verifier);
    expect(t.scope).toBe('inventory.read');
    expect(await toolNames(t.access_token)).toEqual(['list_history', 'list_inventory', 'list_places_and_categories', 'search_products']);
    // An unregistered tool is a protocol error, not a call.
    const write = await callTool(t.access_token, 'discard_item', { itemId: 'x' });
    expect(write.error ?? write.result?.isError).toBeTruthy();
  });

  it('denies the consent page to a client redirecting elsewhere', async () => {
    // A client registered with Claude's callback cannot use another redirect_uri.
    const reg = await call('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'Mixed', redirect_uris: [REDIRECT, 'https://evil.example/cb'], token_endpoint_auth_method: 'none' }),
    });
    const { client_id } = (await reg.json()) as { client_id: string };
    const q = new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: 'https://evil.example/cb',
      state: 's',
      code_challenge: await s256('x'.repeat(64)),
      code_challenge_method: 'S256',
      resource: TEST_RESOURCE,
    });
    const res = await call(`/authorize?${q}`);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('iba do Claude alebo ChatGPT');
  });
});
