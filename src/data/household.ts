import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_CATEGORIES, DEFAULT_LOCATIONS } from '../domain/types';
import type { AppUser } from './auth';
import { getDb } from './firebase';

export type HouseholdInit =
  | { status: 'ok'; householdId: string; householdName: string }
  | { status: 'denied' };

export function isPermissionDenied(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === 'permission-denied';
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Idempotent first-login setup. Order matters: the household document must
 * exist before its subcollections, because the rules read it.
 */
export async function ensureHousehold(user: AppUser): Promise<HouseholdInit> {
  const db = getDb();
  try {
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    const active = userSnap.exists() ? (userSnap.data().activeHouseholdId as unknown) : undefined;

    if (typeof active === 'string' && active) {
      try {
        const hSnap = await getDoc(doc(db, 'households', active));
        if (hSnap.exists()) {
          return { status: 'ok', householdId: active, householdName: String(hSnap.data().name ?? '') };
        }
      } catch (e) {
        // Removed from a shared household: fall back to the own one.
        if (!isPermissionDenied(e)) throw e;
      }
    }

    // First login (or broken pointer): own household has id == uid.
    const hid = user.uid;
    const hRef = doc(db, 'households', hid);
    const hSnap = await getDoc(hRef);
    let name = hSnap.exists() ? String(hSnap.data().name ?? '') : '';
    if (!hSnap.exists()) {
      name = 'Moja domácnosť';
      await setDoc(hRef, {
        name,
        ownerId: user.uid,
        memberEmails: [user.email],
        createdAt: serverTimestamp(),
      });
    }

    const [cats, locs] = await Promise.all([
      getDocs(query(collection(hRef, 'categories'), limit(1))),
      getDocs(query(collection(hRef, 'locations'), limit(1))),
    ]);
    // Deterministic ids keep this idempotent; small batches keep the rules'
    // document-read budget (20 per batch) safe.
    const writes: { col: string; id: string; name: string; order: number }[] = [];
    if (cats.empty) {
      DEFAULT_CATEGORIES.forEach((name, i) => writes.push({ col: 'categories', id: `cat-${pad(i + 1)}`, name, order: i }));
    }
    if (locs.empty) {
      DEFAULT_LOCATIONS.forEach((name, i) => writes.push({ col: 'locations', id: `loc-${pad(i + 1)}`, name, order: i }));
    }
    for (let i = 0; i < writes.length; i += 8) {
      const batch = writeBatch(db);
      for (const w of writes.slice(i, i + 8)) batch.set(doc(hRef, w.col, w.id), { name: w.name, order: w.order });
      await batch.commit();
    }

    // First login of someone who was invited: start in the shared household.
    // The own one stays available in Settings.
    if (!userSnap.exists()) {
      const invited = await getDocs(
        query(collection(db, 'households'), where('memberEmails', 'array-contains', user.email)),
      );
      const shared = invited.docs.find((d) => d.id !== hid);
      if (shared) {
        await setDoc(userRef, { activeHouseholdId: shared.id });
        return { status: 'ok', householdId: shared.id, householdName: String(shared.data().name ?? '') };
      }
    }

    await setDoc(userRef, { activeHouseholdId: hid });
    return { status: 'ok', householdId: hid, householdName: name };
  } catch (e) {
    if (isPermissionDenied(e)) return { status: 'denied' };
    throw e;
  }
}
