// Runs the connector's real writes against the Firestore and Auth emulators
// with the production firestore.rules: `npm run test:emu` (needs Java).
import { beforeAll, describe, expect, it } from 'vitest';
import { encodeFields, Firestore, FirestoreError, type Plain } from '../src/firestore';
import { firebaseSignInWithGoogle, refreshFirebaseSession, type IdentityConfig } from '../src/identity';
import { listHistory, addItems, consumeItem, discardItem, listItems, loadSnapshot, resolveHousehold, updateItem, updateProduct, deleteItem, type Ctx } from '../src/inventory';

const PROJECT = 'demo-inventar';
const FS = 'http://127.0.0.1:8080';
const AUTH = 'http://127.0.0.1:9099';
const TODAY = '2026-12-25';

const cfg: IdentityConfig = {
  firebaseApiKey: 'demo-key',
  firebaseAuthDomain: 'localhost',
  googleClientId: 'cid',
  googleClientSecret: 'unused',
  authEmulatorOrigin: AUTH,
};

/** The Auth emulator accepts a JSON string of claims as a Google ID token. */
const fakeGoogleToken = (sub: string, email: string) => JSON.stringify({ sub, email, email_verified: true });

async function adminSet(path: string, data: Record<string, Plain>) {
  const res = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: encodeFields(data) }),
  });
  if (!res.ok) throw new Error(`seed ${path}: ${res.status}`);
}

async function adminGet(path: string) {
  const res = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    headers: { Authorization: 'Bearer owner' },
  });
  return res.ok ? ((await res.json()) as { fields: Record<string, unknown> }) : null;
}

let ctx: Ctx;
let hid: string;
let outsider: Firestore;
let outsiderUid: string;

beforeAll(async () => {
  await fetch(`${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });

  const me = await firebaseSignInWithGoogle(cfg, fakeGoogleToken('g-me', 'Me@Example.com'));
  expect(me.email).toBe('me@example.com');
  hid = me.uid;
  await adminSet('allowlist/me@example.com', {});
  await adminSet(`users/${me.uid}`, { activeHouseholdId: hid });
  await adminSet(`households/${hid}`, { name: 'Moja domácnosť', ownerId: me.uid, memberEmails: ['me@example.com'] });
  await adminSet(`households/${hid}/locations/loc-00`, { name: 'Chladnička', order: 0 });
  await adminSet(`households/${hid}/locations/loc-02`, { name: 'Špajza', order: 2 });
  await adminSet(`households/${hid}/categories/cat-12`, { name: 'Ostatné', order: 12 });
  await adminSet(`households/${hid}/products/p-jog`, {
    name: 'Jogurt',
    categoryId: 'cat-12',
    defaultUnit: 'g',
    defaultQuantity: 150,
    defaultLocationId: 'loc-00',
    source: 'manual',
  });

  ctx = {
    fs: new Firestore({ projectId: PROJECT, idToken: me.idToken, emulatorOrigin: FS }),
    uid: me.uid,
    email: me.email,
    today: TODAY,
  };

  const other = await firebaseSignInWithGoogle(cfg, fakeGoogleToken('g-other', 'other@example.com'));
  outsiderUid = other.uid;
  outsider = new Firestore({ projectId: PROJECT, idToken: other.idToken, emulatorOrigin: FS });
});

describe('connector writes under firestore.rules', () => {
  it('lets an allowlisted user read their own user doc (the sign-in access check)', async () => {
    expect(await ctx.fs.get('users', ctx.uid)).not.toBeNull();
    expect(await resolveHousehold(ctx)).toBe(hid);
  });

  it('denies a user who is not on the allowlist', async () => {
    const e = await outsider.get('users', outsiderUid).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(FirestoreError);
    expect((e as FirestoreError).permissionDenied).toBe(true);
  });

  it('denies an allowlisted user access to someone else\'s household', async () => {
    await adminSet('allowlist/other@example.com', {});
    const e = await outsider.list('households', hid, 'items').catch((x: unknown) => x);
    expect((e as FirestoreError).permissionDenied).toBe(true);
  });

  it('adds items, a new product and events the rules accept', async () => {
    const s = await loadSnapshot(ctx, hid, false);
    const res = await addItems(ctx, s, [
      { name: 'Jogurt', packages: 6, expiresOn: '2027-01-02' },
      { name: 'Kimchi', quantity: 0.5, unit: 'kg', location: 'Chladnička' },
    ]);
    expect(res.map((r) => r.itemIds.length)).toEqual([6, 1]);
    const all = listItems(await loadSnapshot(ctx, hid), TODAY, 7);
    expect(all).toHaveLength(7);
    const events = await ctx.fs.list('households', hid, 'events');
    expect(events).toHaveLength(7);
    expect(events.every((e) => e.data.byEmail === 'me@example.com' && typeof e.data.at === 'number')).toBe(true);
  });

  it('reads the history newest first, from a time on, under the rules', async () => {
    const s = await loadSnapshot(ctx, hid);
    const before = Date.now() - 60_000;
    const all = await listHistory(ctx, s, { since: before });
    expect(all.length).toBeGreaterThan(0);
    const times = all.map((e) => e.at);
    expect([...times].sort().reverse()).toEqual(times);
    expect(await listHistory(ctx, s, { since: Date.now() + 3_600_000 })).toEqual([]);
    await expect(outsider.recent(['households', hid], 'events', 'at', { limit: 5 })).rejects.toMatchObject({ permissionDenied: true });
  });

  it('consumes partly (increment), fully, and discards', async () => {
    const rows = listItems(await loadSnapshot(ctx, hid), TODAY, 7);
    const kimchi = rows.find((r) => r.product === 'Kimchi')!;
    const part = await consumeItem(ctx, hid, kimchi.id, 0.2);
    expect(part).toMatchObject({ remaining: 0.3, finished: false });
    const stored = await adminGet(`households/${hid}/items/${kimchi.id}`);
    expect(stored?.fields).toMatchObject({ opened: { booleanValue: true }, quantity: { doubleValue: 0.3 } });

    const full = await consumeItem(ctx, hid, kimchi.id);
    expect(full).toMatchObject({ consumed: 0.3, finished: true });

    const jog = rows.find((r) => r.product === 'Jogurt')!;
    await discardItem(ctx, hid, jog.id);
    const after = listItems(await loadSnapshot(ctx, hid), TODAY, 7);
    expect(after).toHaveLength(5);
    const types = (await ctx.fs.list('households', hid, 'events')).map((e) => e.data.type).sort();
    expect(types.filter((t) => t === 'consumed')).toHaveLength(2);
    expect(types.filter((t) => t === 'discarded')).toHaveLength(1);
  });

  it('edits an item the way the app does', async () => {
    const rows = listItems(await loadSnapshot(ctx, hid), TODAY, 7);
    const jog = rows.find((r) => r.product === 'Jogurt')!;
    const r = await updateItem(ctx, hid, jog.id, { expiresOn: null, location: 'Špajza', opened: true, quantity: 300, addedOn: '2026-12-20' });
    expect(r).toMatchObject({ location: 'Špajza', expiresOn: null, opened: true, quantity: 300 });
    const stored = await adminGet(`households/${hid}/items/${jog.id}`);
    expect(stored?.fields).toMatchObject({
      locationId: { stringValue: 'loc-02' },
      expiresOn: { nullValue: null },
      initialQuantity: { integerValue: '300' },
      addedOn: { stringValue: '2026-12-20' },
    });
    const edited = (await ctx.fs.list('households', hid, 'events')).filter((e) => e.data.type === 'edited');
    expect(edited).toHaveLength(1);
  });

  it('updates a product and deletes an item under the rules', async () => {
    const s = await loadSnapshot(ctx, hid);
    const r = await updateProduct(ctx, s, 'p-jog', { name: 'Jogurt biely', brand: 'Rajo' });
    expect(r).toMatchObject({ name: 'Jogurt biely', brand: 'Rajo' });
    const one = listItems(await loadSnapshot(ctx, hid), TODAY, 7).find((x) => x.product === 'Jogurt biely')!;
    await deleteItem(ctx, hid, one.id);
    expect(await adminGet(`households/${hid}/items/${one.id}`)).toBeNull();
    const types = (await ctx.fs.list('households', hid, 'events')).map((e) => e.data.type);
    expect(types).toContain('deleted');
  });

  it('refreshes the Firebase session', async () => {
    const me = await firebaseSignInWithGoogle(cfg, fakeGoogleToken('g-me', 'me@example.com'));
    const r = await refreshFirebaseSession(cfg, me.refreshToken);
    expect(r.uid).toBe(me.uid);
    const fs = new Firestore({ projectId: PROJECT, idToken: r.idToken, emulatorOrigin: FS });
    expect(await fs.get('users', me.uid)).not.toBeNull();
  });
});
