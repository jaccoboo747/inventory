import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_ID = 'demo-inventar';

let env: RulesTestEnvironment;

// ---------- Actors ----------

interface Actor {
  uid: string;
  email: string;
}

const OWNER: Actor = { uid: 'owner-uid', email: 'owner@example.com' };
const MEMBER: Actor = { uid: 'member-uid', email: 'member@example.com' };
const FOREIGN: Actor = { uid: 'foreign-uid', email: 'foreign@example.com' };
const NEWBIE: Actor = { uid: 'newbie-uid', email: 'newbie@example.com' };
const OUTSIDER: Actor = { uid: 'outsider-uid', email: 'outsider@example.com' }; // not on allowlist

const HID = OWNER.uid;

function tokenFor(actor: Actor, overrides: Partial<TokenOptions> = {}): TokenOptions {
  return {
    email: actor.email,
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
    ...overrides,
  };
}

function dbAs(actor: Actor, overrides: Partial<TokenOptions> = {}): Firestore {
  return env.authenticatedContext(actor.uid, tokenFor(actor, overrides)).firestore() as unknown as Firestore;
}

function anonDb(): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

async function admin(fn: (db: Firestore) => Promise<unknown>): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

// ---------- Document shapes (exactly what the client writes) ----------

function product(extra: Record<string, unknown> = {}) {
  return {
    name: 'Mlieko',
    categoryId: 'cat-04',
    defaultUnit: 'ml',
    defaultQuantity: 1000,
    source: 'manual',
    updatedAt: serverTimestamp(),
    ...extra,
  };
}

function item(extra: Record<string, unknown> = {}) {
  return {
    productId: 'p1',
    quantity: 400,
    initialQuantity: 400,
    unit: 'g',
    locationId: 'loc-01',
    opened: false,
    addedOn: '2026-12-25',
    expiresOn: '2027-01-10',
    status: 'active',
    updatedAt: serverTimestamp(),
    ...extra,
  };
}

function event(actor: Actor, extra: Record<string, unknown> = {}) {
  return {
    type: 'consumed',
    itemId: 'i1',
    productId: 'p1',
    productName: 'Mlieko',
    quantity: 100,
    unit: 'g',
    byEmail: actor.email.toLowerCase(),
    at: serverTimestamp(),
    ...extra,
  };
}

const DEFAULT_CATEGORIES = [
  'Zelenina',
  'Ovocie',
  'Mäso',
  'Mliečne výrobky',
  'Ázijské suroviny',
  'Konzervy',
  'Obilniny a strukoviny',
  'Múka',
  'Cestoviny',
  'Korenie',
  'Oleje',
  'Omáčky a dochucovadlá',
  'Nápoje',
  'Ostatné',
];
const DEFAULT_LOCATIONS = ['Chladnička', 'Mraznička', 'Špajza', 'Kuchynská skrinka', 'Pivnica', 'Iné'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Same as the client: deterministic ids, set() so re-running is idempotent. */
async function writeDefaults(db: Firestore, hid: string): Promise<void> {
  const batch = writeBatch(db);
  DEFAULT_CATEGORIES.forEach((name, i) => {
    batch.set(doc(db, 'households', hid, 'categories', `cat-${pad(i + 1)}`), { name, order: i });
  });
  DEFAULT_LOCATIONS.forEach((name, i) => {
    batch.set(doc(db, 'households', hid, 'locations', `loc-${pad(i + 1)}`), { name, order: i });
  });
  await batch.commit();
}

function minutesAgo(min: number): Timestamp {
  return Timestamp.fromMillis(Date.now() - min * 60_000);
}

// ---------- Seeding ----------

async function seed(): Promise<void> {
  await admin(async (db) => {
    for (const actor of [OWNER, MEMBER, FOREIGN, NEWBIE]) {
      await setDoc(doc(db, 'allowlist', actor.email), {});
    }
    await setDoc(doc(db, 'households', HID), {
      name: 'Domov',
      ownerId: OWNER.uid,
      memberEmails: [OWNER.email, MEMBER.email],
      createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'households', FOREIGN.uid), {
      name: 'Cudzí domov',
      ownerId: FOREIGN.uid,
      memberEmails: [FOREIGN.email],
      createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'users', OWNER.uid), { activeHouseholdId: HID });
    await setDoc(doc(db, 'households', HID, 'categories', 'cat-01'), { name: 'Zelenina', order: 0 });
    await setDoc(doc(db, 'households', HID, 'locations', 'loc-01'), { name: 'Chladnička', order: 0 });
    await setDoc(doc(db, 'households', HID, 'products', 'p1'), {
      name: 'Mlieko',
      categoryId: 'cat-04',
      defaultUnit: 'ml',
      defaultQuantity: 1000,
      source: 'manual',
      updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'households', HID, 'items', 'i1'), {
      productId: 'p1',
      quantity: 400,
      initialQuantity: 400,
      unit: 'g',
      locationId: 'loc-01',
      opened: false,
      addedOn: '2026-12-25',
      expiresOn: null,
      status: 'active',
      updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'households', HID, 'events', 'e1'), {
      type: 'added',
      itemId: 'i1',
      productId: 'p1',
      productName: 'Mlieko',
      quantity: 400,
      unit: 'g',
      byEmail: OWNER.email,
      at: minutesAgo(60),
    });
  });
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

const SUBCOLLECTIONS = ['categories', 'locations', 'products', 'items', 'events'] as const;

// ===================================================================

describe('unauthenticated', () => {
  it('cannot read or write anything', async () => {
    const db = anonDb();
    await assertFails(getDoc(doc(db, 'households', HID)));
    await assertFails(getDoc(doc(db, 'users', OWNER.uid)));
    await assertFails(getDoc(doc(db, 'allowlist', OWNER.email)));
    for (const sub of SUBCOLLECTIONS) {
      await assertFails(getDocs(collection(db, 'households', HID, sub)));
    }
    await assertFails(setDoc(doc(db, 'households', HID, 'categories', 'x'), { name: 'X', order: 1 }));
    await assertFails(setDoc(doc(db, 'users', 'anon'), { activeHouseholdId: HID }));
  });
});

describe('signed-in user not on allowlist', () => {
  it('is denied everywhere, including own household and own users doc', async () => {
    await admin(async (db) => {
      await setDoc(doc(db, 'households', OUTSIDER.uid), {
        name: 'Outsider',
        ownerId: OUTSIDER.uid,
        memberEmails: [OUTSIDER.email],
        createdAt: Timestamp.now(),
      });
      await setDoc(doc(db, 'households', OUTSIDER.uid, 'items', 'x'), { a: 1 });
      await setDoc(doc(db, 'users', OUTSIDER.uid), { activeHouseholdId: OUTSIDER.uid });
    });
    const db = dbAs(OUTSIDER);
    await assertFails(getDoc(doc(db, 'users', OUTSIDER.uid)));
    await assertFails(getDoc(doc(db, 'households', OUTSIDER.uid)));
    await assertFails(getDocs(collection(db, 'households', OUTSIDER.uid, 'items')));
    await assertFails(getDocs(collection(db, 'households', OUTSIDER.uid, 'categories')));
    await assertFails(
      setDoc(doc(db, 'households', OUTSIDER.uid, 'categories', 'c'), { name: 'X', order: 1 }),
    );
    await assertFails(setDoc(doc(db, 'users', OUTSIDER.uid), { activeHouseholdId: OUTSIDER.uid }));
    await assertFails(getDoc(doc(db, 'allowlist', OUTSIDER.email)));
    await assertFails(getDoc(doc(db, 'households', HID)));
  });

  it('cannot read a missing household nor create one', async () => {
    const db = dbAs(OUTSIDER);
    const ref = doc(db, 'households', OUTSIDER.uid);
    await assertFails(getDoc(ref));
    await assertFails(
      setDoc(ref, {
        name: 'Domov',
        ownerId: OUTSIDER.uid,
        memberEmails: [OUTSIDER.email],
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('cannot add itself to the allowlist', async () => {
    await assertFails(setDoc(doc(dbAs(OUTSIDER), 'allowlist', OUTSIDER.email), {}));
  });
});

describe('token requirements', () => {
  it('denies allowlisted email when email_verified is false', async () => {
    const db = dbAs(OWNER, { email_verified: false });
    await assertFails(getDoc(doc(db, 'households', HID)));
    await assertFails(getDoc(doc(db, 'users', OWNER.uid)));
    await assertFails(getDocs(collection(db, 'households', HID, 'items')));
  });

  it('denies allowlisted email when email_verified is missing', async () => {
    const db = env
      .authenticatedContext(OWNER.uid, { email: OWNER.email, firebase: { sign_in_provider: 'google.com' } })
      .firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(db, 'households', HID)));
  });

  it('denies non-google sign-in providers', async () => {
    for (const provider of ['password', 'anonymous', 'github.com', 'custom'] as const) {
      const db = dbAs(OWNER, { firebase: { sign_in_provider: provider } });
      await assertFails(getDoc(doc(db, 'households', HID)));
      await assertFails(getDocs(collection(db, 'households', HID, 'items')));
    }
  });

  it('denies a token without email', async () => {
    const db = env
      .authenticatedContext(OWNER.uid, { email_verified: true, firebase: { sign_in_provider: 'google.com' } })
      .firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(db, 'users', OWNER.uid)));
  });

  it('matches email case-insensitively against the lowercased allowlist', async () => {
    const mixed: Actor = { uid: 'mixed-uid', email: 'Foo@Example.com' };
    await admin((db) => setDoc(doc(db, 'allowlist', 'foo@example.com'), {}));
    const db = dbAs(mixed);
    const ref = doc(db, 'households', mixed.uid);
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(
      setDoc(ref, {
        name: 'Domov',
        ownerId: mixed.uid,
        memberEmails: ['foo@example.com'],
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(setDoc(doc(db, 'users', mixed.uid), { activeHouseholdId: mixed.uid }));
    await assertSucceeds(
      setDoc(doc(db, 'households', mixed.uid, 'events', 'e-x'), event(mixed, { byEmail: 'foo@example.com' })),
    );
    // Event byEmail must be the lowercased token email.
    await assertFails(
      setDoc(doc(db, 'households', mixed.uid, 'events', 'e-y'), event(mixed, { byEmail: 'Foo@Example.com' })),
    );
  });

  it('does not match when the allowlist doc id is not lowercased', async () => {
    const actor: Actor = { uid: 'mixed2-uid', email: 'bar@example.com' };
    await admin((db) => setDoc(doc(db, 'allowlist', 'Bar@Example.com'), {}));
    await assertFails(getDoc(doc(dbAs(actor), 'households', actor.uid)));
  });
});

describe('allowlist collection', () => {
  it('is never readable or writable by clients', async () => {
    for (const actor of [OWNER, MEMBER, FOREIGN]) {
      const db = dbAs(actor);
      await assertFails(getDoc(doc(db, 'allowlist', actor.email)));
      await assertFails(getDocs(collection(db, 'allowlist')));
      await assertFails(setDoc(doc(db, 'allowlist', 'someone@example.com'), {}));
      await assertFails(deleteDoc(doc(db, 'allowlist', actor.email)));
    }
  });
});

describe('first login of an allowlisted owner', () => {
  it('runs the full init flow and re-running it is idempotent', async () => {
    const db = dbAs(NEWBIE);
    const userRef = doc(db, 'users', NEWBIE.uid);
    const hhRef = doc(db, 'households', NEWBIE.uid);

    // 1. users doc missing -> readable (no permission error).
    const userSnap = await assertSucceeds(getDoc(userRef));
    expect(userSnap.exists()).toBe(false);

    // 2. household missing -> readable at own uid.
    const hhSnap = await assertSucceeds(getDoc(hhRef));
    expect(hhSnap.exists()).toBe(false);

    // 3. create household (separate commit).
    await assertSucceeds(
      setDoc(hhRef, {
        name: 'Moja domácnosť',
        ownerId: NEWBIE.uid,
        memberEmails: [NEWBIE.email],
        createdAt: serverTimestamp(),
      }),
    );

    // 4. check defaults, then batch them (17 writes in one batch).
    await assertSucceeds(getDocs(query(collection(db, 'households', NEWBIE.uid, 'categories'), limit(1))));
    await assertSucceeds(getDocs(query(collection(db, 'households', NEWBIE.uid, 'locations'), limit(1))));
    await assertSucceeds(writeDefaults(db, NEWBIE.uid));

    // 5. users doc.
    await assertSucceeds(setDoc(userRef, { activeHouseholdId: NEWBIE.uid }));

    // Re-running: household read, defaults set() on existing ids (-> update rule), users set().
    await assertSucceeds(getDoc(hhRef));
    await assertSucceeds(writeDefaults(db, NEWBIE.uid));
    await assertSucceeds(setDoc(userRef, { activeHouseholdId: NEWBIE.uid }));

    const cats = await getDocs(collection(db, 'households', NEWBIE.uid, 'categories'));
    expect(cats.size).toBe(DEFAULT_CATEGORIES.length);
    const locs = await getDocs(collection(db, 'households', NEWBIE.uid, 'locations'));
    expect(locs.size).toBe(DEFAULT_LOCATIONS.length);
  });

  it('cannot write defaults before the household exists', async () => {
    await assertFails(writeDefaults(dbAs(NEWBIE), NEWBIE.uid));
  });

  it('cannot re-create (overwrite) an existing household with set()', async () => {
    await assertFails(
      setDoc(doc(dbAs(OWNER), 'households', HID), {
        name: 'Domov',
        ownerId: OWNER.uid,
        memberEmails: [OWNER.email],
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('denies creating a household whose id is not the uid', async () => {
    await assertFails(
      setDoc(doc(dbAs(NEWBIE), 'households', 'some-other-id'), {
        name: 'Domov',
        ownerId: NEWBIE.uid,
        memberEmails: [NEWBIE.email],
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('denies spoofed ownerId, memberEmails, createdAt, extra keys and bad names', async () => {
    const ref = doc(dbAs(NEWBIE), 'households', NEWBIE.uid);
    const ok = {
      name: 'Domov',
      ownerId: NEWBIE.uid,
      memberEmails: [NEWBIE.email],
      createdAt: serverTimestamp(),
    };
    await assertFails(setDoc(ref, { ...ok, ownerId: OWNER.uid }));
    await assertFails(setDoc(ref, { ...ok, memberEmails: [NEWBIE.email, FOREIGN.email] }));
    await assertFails(setDoc(ref, { ...ok, memberEmails: [FOREIGN.email] }));
    await assertFails(setDoc(ref, { ...ok, memberEmails: [] }));
    await assertFails(setDoc(ref, { ...ok, createdAt: Timestamp.fromDate(new Date('2020-01-01')) }));
    await assertFails(setDoc(ref, { ...ok, extra: true }));
    await assertFails(setDoc(ref, { ...ok, name: '' }));
    await assertFails(setDoc(ref, { ...ok, name: 'x'.repeat(101) }));
    await assertFails(setDoc(ref, { name: ok.name, ownerId: ok.ownerId, memberEmails: ok.memberEmails }));
    await assertSucceeds(setDoc(ref, ok));
  });

  it("cannot probe a missing household at somebody else's id", async () => {
    await assertFails(getDoc(doc(dbAs(NEWBIE), 'households', 'nonexistent-id')));
  });
});

describe('users/{uid}', () => {
  it('user can read and update own doc', async () => {
    const db = dbAs(OWNER);
    await assertSucceeds(getDoc(doc(db, 'users', OWNER.uid)));
    await assertSucceeds(updateDoc(doc(db, 'users', OWNER.uid), { activeHouseholdId: FOREIGN.uid }));
    await assertSucceeds(setDoc(doc(db, 'users', OWNER.uid), { activeHouseholdId: HID }));
  });

  it("denies access to another user's doc", async () => {
    const db = dbAs(MEMBER);
    await assertFails(getDoc(doc(db, 'users', OWNER.uid)));
    await assertFails(setDoc(doc(db, 'users', OWNER.uid), { activeHouseholdId: HID }));
    await assertFails(updateDoc(doc(db, 'users', OWNER.uid), { activeHouseholdId: HID }));
    await assertFails(getDocs(collection(db, 'users')));
  });

  it('member can point own doc to a shared household', async () => {
    await assertSucceeds(setDoc(doc(dbAs(MEMBER), 'users', MEMBER.uid), { activeHouseholdId: HID }));
  });

  it('validates the shape', async () => {
    const ref = doc(dbAs(OWNER), 'users', OWNER.uid);
    await assertFails(setDoc(ref, { activeHouseholdId: HID, admin: true }));
    await assertFails(setDoc(ref, { activeHouseholdId: '' }));
    await assertFails(setDoc(ref, { activeHouseholdId: 'x'.repeat(129) }));
    await assertFails(setDoc(ref, { activeHouseholdId: 42 }));
    await assertFails(setDoc(ref, {}));
  });

  it('cannot be deleted', async () => {
    await assertFails(deleteDoc(doc(dbAs(OWNER), 'users', OWNER.uid)));
  });
});

describe('household doc', () => {
  it('owner and member can read; foreign allowlisted user cannot', async () => {
    await assertSucceeds(getDoc(doc(dbAs(OWNER), 'households', HID)));
    await assertSucceeds(getDoc(doc(dbAs(MEMBER), 'households', HID)));
    await assertFails(getDoc(doc(dbAs(FOREIGN), 'households', HID)));
  });

  it('array-contains query on own email lists only own households', async () => {
    const db = dbAs(MEMBER);
    const snap = await assertSucceeds(
      getDocs(query(collection(db, 'households'), where('memberEmails', 'array-contains', MEMBER.email))),
    );
    expect(snap.docs.map((d) => d.id)).toEqual([HID]);
    await assertFails(getDocs(collection(db, 'households')));
    await assertFails(
      getDocs(query(collection(db, 'households'), where('memberEmails', 'array-contains', FOREIGN.email))),
    );
  });

  it('owner can rename, add and remove other members', async () => {
    const ref = doc(dbAs(OWNER), 'households', HID);
    await assertSucceeds(updateDoc(ref, { name: 'Chata' }));
    await assertSucceeds(updateDoc(ref, { memberEmails: arrayUnion(FOREIGN.email) }));
    await assertSucceeds(updateDoc(ref, { memberEmails: arrayRemove(MEMBER.email) }));
    // New member gains access.
    await assertSucceeds(getDocs(collection(dbAs(FOREIGN), 'households', HID, 'items')));
  });

  it('owner cannot remove own email, change ownerId/createdAt, add keys or exceed 20 members', async () => {
    const ref = doc(dbAs(OWNER), 'households', HID);
    await assertFails(updateDoc(ref, { memberEmails: arrayRemove(OWNER.email) }));
    await assertFails(updateDoc(ref, { memberEmails: [MEMBER.email] }));
    await assertFails(updateDoc(ref, { ownerId: MEMBER.uid }));
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { extra: 1 }));
    await assertFails(updateDoc(ref, { name: '' }));
    await assertFails(updateDoc(ref, { name: 'x'.repeat(101) }));
    await assertFails(updateDoc(ref, { memberEmails: 'owner@example.com' }));
    const many = Array.from({ length: 20 }, (_, i) => `m${i}@example.com`);
    await assertFails(updateDoc(ref, { memberEmails: [OWNER.email, ...many] }));
    await assertSucceeds(updateDoc(ref, { memberEmails: [OWNER.email, ...many.slice(0, 19)] }));
  });

  it('member who is not owner cannot update the household', async () => {
    const ref = doc(dbAs(MEMBER), 'households', HID);
    await assertFails(updateDoc(ref, { name: 'Moje' }));
    await assertFails(updateDoc(ref, { memberEmails: arrayUnion(FOREIGN.email) }));
    await assertFails(updateDoc(ref, { memberEmails: arrayRemove(OWNER.email) }));
    await assertFails(updateDoc(ref, { ownerId: MEMBER.uid }));
  });

  it('foreign user cannot add itself to a household', async () => {
    await assertFails(updateDoc(doc(dbAs(FOREIGN), 'households', HID), { memberEmails: arrayUnion(FOREIGN.email) }));
  });

  it('nobody can delete a household', async () => {
    await assertFails(deleteDoc(doc(dbAs(OWNER), 'households', HID)));
    await assertFails(deleteDoc(doc(dbAs(MEMBER), 'households', HID)));
  });
});

describe('subcollection membership', () => {
  it('owner and member can read every subcollection', async () => {
    for (const actor of [OWNER, MEMBER]) {
      const db = dbAs(actor);
      for (const sub of SUBCOLLECTIONS) {
        await assertSucceeds(getDocs(collection(db, 'households', HID, sub)));
      }
      await assertSucceeds(getDoc(doc(db, 'households', HID, 'products', 'does-not-exist')));
    }
  });

  it('member can create, update and delete categories, locations, products, items', async () => {
    const db = dbAs(MEMBER);
    const cat = doc(db, 'households', HID, 'categories', 'c-new');
    await assertSucceeds(setDoc(cat, { name: 'Fermentované', order: 11.5 }));
    await assertSucceeds(updateDoc(cat, { name: 'Kvasené' }));
    await assertSucceeds(deleteDoc(cat));

    const loc = doc(db, 'households', HID, 'locations', 'l-new');
    await assertSucceeds(setDoc(loc, { name: 'Balkón', order: 7 }));
    await assertSucceeds(deleteDoc(loc));

    const prod = doc(db, 'households', HID, 'products', 'ean-8586000000000');
    await assertSucceeds(
      setDoc(
        prod,
        product({
          brand: 'Rajo',
          code: '8586000000000',
          defaultLocationId: 'loc-01',
          imageUrl: 'https://images.openfoodfacts.org/x.jpg',
          source: 'off',
        }),
      ),
    );
    await assertSucceeds(updateDoc(prod, { name: 'Mlieko 1,5 %', updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(prod));

    const it2 = doc(db, 'households', HID, 'items', 'i-new');
    await assertSucceeds(setDoc(it2, item()));
    await assertSucceeds(deleteDoc(it2));
  });

  it('foreign allowlisted user is denied on read and write', async () => {
    const db = dbAs(FOREIGN);
    for (const sub of SUBCOLLECTIONS) {
      await assertFails(getDocs(collection(db, 'households', HID, sub)));
    }
    await assertFails(getDoc(doc(db, 'households', HID, 'items', 'i1')));
    await assertFails(setDoc(doc(db, 'households', HID, 'categories', 'c-x'), { name: 'X', order: 1 }));
    await assertFails(setDoc(doc(db, 'households', HID, 'items', 'i-x'), item()));
    await assertFails(setDoc(doc(db, 'households', HID, 'events', 'e-x'), event(FOREIGN)));
    await assertFails(deleteDoc(doc(db, 'households', HID, 'items', 'i1')));
    await assertFails(deleteDoc(doc(db, 'households', HID, 'categories', 'cat-01')));
    await assertFails(
      updateDoc(doc(db, 'households', HID, 'items', 'i1'), {
        quantity: increment(-1),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('subcollections of a non-existent household are denied', async () => {
    const db = dbAs(OWNER);
    await assertFails(getDocs(collection(db, 'households', 'ghost', 'items')));
    await assertFails(setDoc(doc(db, 'households', 'ghost', 'categories', 'c'), { name: 'X', order: 1 }));
  });

  it('unknown subcollections and other paths are denied', async () => {
    const db = dbAs(OWNER);
    await assertFails(setDoc(doc(db, 'households', HID, 'secrets', 's1'), { a: 1 }));
    await assertFails(getDocs(collection(db, 'households', HID, 'secrets')));
    await assertFails(setDoc(doc(db, 'households', HID, 'items', 'i1', 'notes', 'n1'), { a: 1 }));
    await assertFails(setDoc(doc(db, 'other', 'x'), { a: 1 }));
    await assertFails(getDoc(doc(db, 'other', 'x')));
  });
});

describe('categories and locations validation', () => {
  it('rejects bad shapes', async () => {
    const db = dbAs(OWNER);
    for (const sub of ['categories', 'locations']) {
      const ref = doc(db, 'households', HID, sub, 'bad');
      await assertFails(setDoc(ref, { name: '', order: 1 }));
      await assertFails(setDoc(ref, { name: 'x'.repeat(61), order: 1 }));
      await assertFails(setDoc(ref, { name: 'X', order: '1' }));
      await assertFails(setDoc(ref, { name: 'X' }));
      await assertFails(setDoc(ref, { name: 'X', order: 1, color: 'red' }));
      await assertSucceeds(setDoc(ref, { name: 'x'.repeat(60), order: 0 }));
    }
  });
});

describe('products validation', () => {
  const ref = () => doc(dbAs(OWNER), 'households', HID, 'products', 'p-test');

  it('accepts minimal and full product', async () => {
    await assertSucceeds(setDoc(ref(), product()));
    await assertSucceeds(
      setDoc(
        ref(),
        product({ brand: '', code: 'QR:hello', defaultLocationId: '', imageUrl: 'https://static.openfoodfacts.org/a.png' }),
      ),
    );
  });

  it('rejects extra keys, bad unit, non-https imageUrl and other bad values', async () => {
    await assertFails(setDoc(ref(), product({ extra: 1 })));
    await assertFails(setDoc(ref(), product({ defaultUnit: 'lb' })));
    await assertFails(setDoc(ref(), product({ imageUrl: 'http://example.com/a.png' })));
    await assertFails(setDoc(ref(), product({ imageUrl: 'javascript:alert(1)' })));
    await assertFails(setDoc(ref(), product({ imageUrl: 'data:image/png;base64,AAAA' })));
    await assertFails(setDoc(ref(), product({ imageUrl: 'https://tracker.example.com/pixel.gif' })));
    await assertFails(setDoc(ref(), product({ imageUrl: 'https://images.openfoodfacts.org.evil.com/x.jpg' })));
    await assertFails(setDoc(ref(), product({ imageUrl: 'https://images.openfoodfacts.org/' + 'a'.repeat(2000) })));
    await assertFails(setDoc(ref(), product({ name: '' })));
    await assertFails(setDoc(ref(), product({ name: 'x'.repeat(201) })));
    await assertFails(setDoc(ref(), product({ categoryId: '' })));
    await assertFails(setDoc(ref(), product({ defaultQuantity: 0 })));
    await assertFails(setDoc(ref(), product({ defaultQuantity: -1 })));
    await assertFails(setDoc(ref(), product({ defaultQuantity: 1000001 })));
    await assertFails(setDoc(ref(), product({ defaultQuantity: '400' })));
    await assertFails(setDoc(ref(), product({ source: 'scraped' })));
    await assertFails(setDoc(ref(), product({ code: '' })));
    await assertFails(setDoc(ref(), product({ brand: 'x'.repeat(201) })));
    await assertFails(setDoc(ref(), product({ updatedAt: Timestamp.now() })));
    const { updatedAt: _u, ...noUpdatedAt } = product();
    void _u;
    await assertFails(setDoc(ref(), noUpdatedAt));
  });

  it('rejects update without fresh updatedAt', async () => {
    await assertFails(updateDoc(doc(dbAs(OWNER), 'households', HID, 'products', 'p1'), { name: 'Nové' }));
  });
});

describe('items and events', () => {
  it('item create + added event in one batch succeeds', async () => {
    const db = dbAs(MEMBER);
    const batch = writeBatch(db);
    batch.set(doc(db, 'households', HID, 'items', 'i-batch'), item({ expiresOn: null }));
    batch.set(
      doc(db, 'households', HID, 'events', 'e-batch'),
      event(MEMBER, { type: 'added', itemId: 'i-batch', quantity: 400, durationMs: 12345 }),
    );
    await assertSucceeds(batch.commit());
  });

  it('adding 3 packages (3 items + 3 events) in one batch succeeds', async () => {
    const db = dbAs(OWNER);
    const batch = writeBatch(db);
    for (let i = 0; i < 3; i++) {
      batch.set(doc(db, 'households', HID, 'items', `i-multi-${i}`), item());
      batch.set(
        doc(db, 'households', HID, 'events', `e-multi-${i}`),
        event(OWNER, { type: 'added', itemId: `i-multi-${i}`, durationMs: 5000 }),
      );
    }
    await assertSucceeds(batch.commit());
  });

  it('consume batch with increment() succeeds', async () => {
    const db = dbAs(MEMBER);
    const batch = writeBatch(db);
    batch.update(doc(db, 'households', HID, 'items', 'i1'), {
      quantity: increment(-150.5),
      opened: true,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'households', HID, 'events', 'e-consume'), event(MEMBER, { quantity: 150.5 }));
    await assertSucceeds(batch.commit());

    const snap = await getDoc(doc(db, 'households', HID, 'items', 'i1'));
    expect(snap.data()?.quantity).toBe(249.5);
  });

  it('full consume to zero with status consumed succeeds', async () => {
    const db = dbAs(OWNER);
    const batch = writeBatch(db);
    batch.update(doc(db, 'households', HID, 'items', 'i1'), {
      quantity: increment(-400),
      status: 'consumed',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'households', HID, 'events', 'e-all'), event(OWNER, { quantity: 400 }));
    await assertSucceeds(batch.commit());
  });

  it('decrement below zero is denied and the whole batch fails', async () => {
    const db = dbAs(OWNER);
    const batch = writeBatch(db);
    batch.update(doc(db, 'households', HID, 'items', 'i1'), {
      quantity: increment(-401),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'households', HID, 'events', 'e-neg'), event(OWNER, { quantity: 401 }));
    await assertFails(batch.commit());
    const after = await getDoc(doc(db, 'households', HID, 'events', 'e-neg'));
    expect(after.exists()).toBe(false);
    const itemAfter = await getDoc(doc(db, 'households', HID, 'items', 'i1'));
    expect(itemAfter.data()?.quantity).toBe(400);
  });

  it('item update without serverTimestamp updatedAt is denied', async () => {
    await assertFails(
      updateDoc(doc(dbAs(OWNER), 'households', HID, 'items', 'i1'), { quantity: increment(-1) }),
    );
  });

  it('item edit of other fields succeeds, including status back to active', async () => {
    const db = dbAs(OWNER);
    const ref = doc(db, 'households', HID, 'items', 'i1');
    await assertSucceeds(
      updateDoc(ref, {
        locationId: 'loc-02',
        expiresOn: '2027-02-28',
        addedOn: '2026-12-24',
        unit: 'ml',
        initialQuantity: 500,
        productId: 'p2',
        status: 'discarded',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(updateDoc(ref, { status: 'active', updatedAt: serverTimestamp() }));
  });

  it('rejects bad item shapes', async () => {
    const ref = doc(dbAs(OWNER), 'households', HID, 'items', 'i-bad');
    await assertFails(setDoc(ref, item({ extra: 1 })));
    await assertFails(setDoc(ref, item({ quantity: -1 })));
    await assertFails(setDoc(ref, item({ quantity: 1000001 })));
    await assertFails(setDoc(ref, item({ quantity: '1' })));
    await assertFails(setDoc(ref, item({ initialQuantity: 0 })));
    await assertFails(setDoc(ref, item({ unit: 'oz' })));
    await assertFails(setDoc(ref, item({ locationId: '' })));
    await assertFails(setDoc(ref, item({ opened: 'no' })));
    await assertFails(setDoc(ref, item({ addedOn: '25.12.2026' })));
    await assertFails(setDoc(ref, item({ expiresOn: '2027-1-1' })));
    await assertFails(setDoc(ref, item({ expiresOn: '2027-01-01T00:00' })));
    await assertFails(setDoc(ref, item({ expiresOn: Timestamp.now() })));
    await assertFails(setDoc(ref, item({ status: 'lost' })));
    await assertFails(setDoc(ref, item({ productId: '' })));
    await assertFails(setDoc(ref, item({ updatedAt: Timestamp.now() })));
    const { expiresOn: _e, ...noExpires } = item();
    void _e;
    await assertFails(setDoc(ref, noExpires));
    await assertSucceeds(setDoc(ref, item({ quantity: 0, status: 'consumed' })));
  });

  it('events cannot be updated', async () => {
    const db = dbAs(OWNER);
    const ref = doc(db, 'households', HID, 'events', 'e1');
    await assertFails(updateDoc(ref, { quantity: 1 }));
    await assertFails(setDoc(ref, event(OWNER, { type: 'added', quantity: 1 })));
  });

  it('event with forged byEmail is denied', async () => {
    const ref = doc(dbAs(MEMBER), 'households', HID, 'events', 'e-forged');
    await assertFails(setDoc(ref, event(MEMBER, { byEmail: OWNER.email })));
    await assertFails(setDoc(ref, event(MEMBER, { byEmail: '' })));
    await assertSucceeds(setDoc(ref, event(MEMBER)));
  });

  it('durationMs is only allowed on added events and within bounds', async () => {
    const db = dbAs(OWNER);
    const ref = (id: string) => doc(db, 'households', HID, 'events', id);
    await assertFails(setDoc(ref('d1'), event(OWNER, { type: 'consumed', durationMs: 1000 })));
    await assertFails(setDoc(ref('d2'), event(OWNER, { type: 'deleted', durationMs: 1000 })));
    await assertFails(setDoc(ref('d3'), event(OWNER, { type: 'added', durationMs: -1 })));
    await assertFails(setDoc(ref('d4'), event(OWNER, { type: 'added', durationMs: 86400001 })));
    await assertFails(setDoc(ref('d5'), event(OWNER, { type: 'added', durationMs: '1000' })));
    await assertSucceeds(setDoc(ref('d6'), event(OWNER, { type: 'added', durationMs: 0 })));
    await assertSucceeds(setDoc(ref('d7'), event(OWNER, { type: 'added' })));
  });

  it('rejects bad event shapes', async () => {
    const db = dbAs(OWNER);
    const ref = doc(db, 'households', HID, 'events', 'e-bad');
    await assertFails(setDoc(ref, event(OWNER, { type: 'stolen' })));
    await assertFails(setDoc(ref, event(OWNER, { itemId: '' })));
    await assertFails(setDoc(ref, event(OWNER, { productId: '' })));
    await assertFails(setDoc(ref, event(OWNER, { productName: '' })));
    await assertFails(setDoc(ref, event(OWNER, { quantity: -1 })));
    await assertFails(setDoc(ref, event(OWNER, { unit: 'oz' })));
    await assertFails(setDoc(ref, event(OWNER, { at: Timestamp.now() })));
    await assertFails(setDoc(ref, event(OWNER, { extra: true })));
    for (const type of ['added', 'consumed', 'discarded', 'edited', 'deleted']) {
      await assertSucceeds(setDoc(doc(db, 'households', HID, 'events', `ok-${type}`), event(OWNER, { type })));
    }
  });

  it('delete item + deleted event in one batch succeeds', async () => {
    const db = dbAs(MEMBER);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'households', HID, 'items', 'i1'));
    batch.set(doc(db, 'households', HID, 'events', 'e-del'), event(MEMBER, { type: 'deleted', quantity: 400 }));
    await assertSucceeds(batch.commit());
  });
});

describe('undo ("Späť")', () => {
  it('author can undo a fresh consume: item increment back + delete own event in one batch', async () => {
    const db = dbAs(MEMBER);
    const itemRef = doc(db, 'households', HID, 'items', 'i1');
    const eventRef = doc(db, 'households', HID, 'events', 'e-undo');

    const consume = writeBatch(db);
    consume.update(itemRef, { quantity: increment(-400), status: 'consumed', updatedAt: serverTimestamp() });
    consume.set(eventRef, event(MEMBER, { quantity: 400 }));
    await assertSucceeds(consume.commit());

    const undo = writeBatch(db);
    undo.update(itemRef, { quantity: increment(400), status: 'active', updatedAt: serverTimestamp() });
    undo.delete(eventRef);
    await assertSucceeds(undo.commit());

    expect((await getDoc(itemRef)).data()?.quantity).toBe(400);
    expect((await getDoc(eventRef)).exists()).toBe(false);
  });

  it("member cannot delete another member's recent event", async () => {
    await assertSucceeds(
      setDoc(doc(dbAs(OWNER), 'households', HID, 'events', 'e-owner'), event(OWNER, { type: 'discarded' })),
    );
    await assertFails(deleteDoc(doc(dbAs(MEMBER), 'households', HID, 'events', 'e-owner')));
    await assertFails(deleteDoc(doc(dbAs(FOREIGN), 'households', HID, 'events', 'e-owner')));
  });

  it('own event older than 15 minutes cannot be deleted', async () => {
    await admin(async (db) => {
      await setDoc(doc(db, 'households', HID, 'events', 'e-old'), {
        ...event(OWNER),
        at: minutesAgo(16),
      });
      await setDoc(doc(db, 'households', HID, 'events', 'e-recent'), {
        ...event(OWNER),
        at: minutesAgo(14),
      });
    });
    const db = dbAs(OWNER);
    await assertFails(deleteDoc(doc(db, 'households', HID, 'events', 'e-old')));
    await assertFails(deleteDoc(doc(db, 'households', HID, 'events', 'e1')));
    await assertSucceeds(deleteDoc(doc(db, 'households', HID, 'events', 'e-recent')));
  });

  it('former member cannot delete own recent event after removal', async () => {
    await assertSucceeds(setDoc(doc(dbAs(MEMBER), 'households', HID, 'events', 'e-m'), event(MEMBER)));
    await assertSucceeds(
      updateDoc(doc(dbAs(OWNER), 'households', HID), { memberEmails: arrayRemove(MEMBER.email) }),
    );
    await assertFails(deleteDoc(doc(dbAs(MEMBER), 'households', HID, 'events', 'e-m')));
  });
});

describe('membership lifecycle', () => {
  it('removed member loses access immediately', async () => {
    await assertSucceeds(getDocs(collection(dbAs(MEMBER), 'households', HID, 'items')));
    await assertSucceeds(
      updateDoc(doc(dbAs(OWNER), 'households', HID), { memberEmails: arrayRemove(MEMBER.email) }),
    );
    await assertFails(getDocs(collection(dbAs(MEMBER), 'households', HID, 'items')));
    await assertFails(getDoc(doc(dbAs(MEMBER), 'households', HID)));
  });

  it('member removed from allowlist loses access even if still in memberEmails', async () => {
    await admin((db) => deleteDoc(doc(db, 'allowlist', MEMBER.email)));
    await assertFails(getDoc(doc(dbAs(MEMBER), 'households', HID)));
    await assertFails(getDocs(collection(dbAs(MEMBER), 'households', HID, 'items')));
  });
});

// ===================================================================

describe('shared catalog', () => {
  const entry = (actor: Actor, extra: Record<string, unknown> = {}) => ({
    name: 'Tamarind',
    code: '8435409338478',
    defaultUnit: 'g',
    defaultQuantity: 400,
    updatedByEmail: actor.email,
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const ID = 'gtin_8435409338478';

  it('any allowlisted user can create, read, update and delete entries', async () => {
    const a = dbAs(OWNER);
    const b = dbAs(FOREIGN); // different household, still allowlisted
    await assertSucceeds(setDoc(doc(a, 'catalog', ID), entry(OWNER, { brand: 'Thai', categoryName: 'Ázijské suroviny' })));
    await assertSucceeds(getDoc(doc(b, 'catalog', ID)));
    await assertSucceeds(getDocs(collection(b, 'catalog')));
    await assertSucceeds(setDoc(doc(b, 'catalog', ID), entry(FOREIGN, { name: 'Tamarind pasta' })));
    await assertSucceeds(
      updateDoc(doc(a, 'catalog', ID), { name: 'Tamarind 2', updatedByEmail: OWNER.email, updatedAt: serverTimestamp() }),
    );
    await assertSucceeds(deleteDoc(doc(b, 'catalog', ID)));
  });

  it('is closed to users outside the allowlist and to anonymous users', async () => {
    await admin((db) => setDoc(doc(db, 'catalog', ID), { ...entry(OWNER), updatedAt: Timestamp.now() }));
    for (const db of [dbAs(OUTSIDER), anonDb()]) {
      await assertFails(getDoc(doc(db, 'catalog', ID)));
      await assertFails(getDocs(collection(db, 'catalog')));
      await assertFails(setDoc(doc(db, 'catalog', 'gtin_96385074'), entry(OUTSIDER, { code: '96385074' })));
      await assertFails(deleteDoc(doc(db, 'catalog', ID)));
    }
  });

  it('validates shape, author and that the id matches the barcode', async () => {
    const db = dbAs(OWNER);
    const ref = doc(db, 'catalog', ID);
    await assertFails(setDoc(ref, entry(OWNER, { updatedByEmail: MEMBER.email })));
    await assertFails(setDoc(ref, entry(OWNER, { updatedAt: Timestamp.now() })));
    await assertFails(setDoc(ref, entry(OWNER, { code: '5999076238163' })));
    await assertFails(setDoc(doc(db, 'catalog', 'txt_aGVsbG8'), entry(OWNER, { code: 'hello' })));
    await assertFails(setDoc(ref, entry(OWNER, { categoryId: 'cat-01' })));
    await assertFails(setDoc(ref, entry(OWNER, { defaultUnit: 'kus' })));
    await assertFails(setDoc(ref, entry(OWNER, { defaultQuantity: 0 })));
    await assertFails(setDoc(ref, entry(OWNER, { name: '' })));
    await assertFails(setDoc(ref, entry(OWNER, { imageUrl: 'https://tracker.example.com/p.gif' })));
    await assertSucceeds(setDoc(ref, entry(OWNER, { imageUrl: 'https://images.openfoodfacts.org/x.jpg' })));
  });

  it('a household product + items + catalog entry fit in one batch', async () => {
    const db = dbAs(OWNER);
    const batch = writeBatch(db);
    batch.set(doc(db, 'households', HID, 'products', ID), product({ code: '8435409338478' }));
    batch.set(doc(db, 'catalog', ID), entry(OWNER));
    await assertSucceeds(batch.commit());
  });
});
