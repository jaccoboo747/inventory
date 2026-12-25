import { decodeFields, type Doc, type Plain, type UpdateWrite, type Write } from '../src/firestore';
import type { Store } from '../src/inventory';

/** In-memory stand-in for the Firestore REST client; records commits. */
export class FakeStore implements Store {
  readonly root = 'projects/p/databases/(default)/documents';
  docs = new Map<string, Record<string, unknown>>();
  commits: Write[][] = [];
  failCommit: Error | null = null;

  path(...segments: string[]): string {
    return `${this.root}/${segments.join('/')}`;
  }

  set(rel: string, data: Record<string, Plain>): void {
    this.docs.set(`${this.root}/${rel}`, data);
  }

  async get(...segments: string[]): Promise<Doc | null> {
    const data = this.docs.get(this.path(...segments));
    return data ? { id: segments[segments.length - 1]!, data: { ...data } } : null;
  }

  async list(...segments: string[]): Promise<Doc[]> {
    const prefix = `${this.path(...segments)}/`;
    return [...this.docs.entries()]
      .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
      .map(([k, data]) => ({ id: k.slice(prefix.length), data: { ...data } }));
  }

  async whereEqual(parent: string[], collectionId: string, field: string, value: Plain): Promise<Doc[]> {
    return (await this.list(...parent, collectionId)).filter((d) => d.data[field] === value);
  }

  async recent(
    parent: string[],
    collectionId: string,
    field: string,
    opts: { since?: number; limit: number },
  ): Promise<Doc[]> {
    return (await this.list(...parent, collectionId))
      .filter((d) => typeof d.data[field] === 'number' && (opts.since === undefined || (d.data[field] as number) >= opts.since))
      .sort((a, b) => (b.data[field] as number) - (a.data[field] as number))
      .slice(0, opts.limit);
  }

  async commit(writes: Write[]): Promise<void> {
    if (this.failCommit) throw this.failCommit;
    this.commits.push(writes);
    const now = Date.now();
    for (const w of writes) {
      if ('delete' in w) {
        if (w.currentDocument?.exists === true && !this.docs.has(w.delete)) throw new Error(`missing: ${w.delete}`);
        this.docs.delete(w.delete);
        continue;
      }
      const name = w.update.name;
      const exists = this.docs.has(name);
      if (w.currentDocument?.exists === false && exists) throw new Error(`exists: ${name}`);
      if (w.currentDocument?.exists === true && !exists) throw new Error(`missing: ${name}`);
      const fields = decodeFields(w.update.fields);
      const next: Record<string, unknown> = w.updateMask ? { ...this.docs.get(name), ...fields } : fields;
      for (const t of w.updateTransforms ?? []) {
        if (t.setToServerValue) next[t.fieldPath] = now;
        if (t.increment) {
          const by = Number(Object.values(t.increment)[0]);
          next[t.fieldPath] = Number(next[t.fieldPath] ?? 0) + by;
        }
      }
      this.docs.set(name, next);
    }
  }

  /** Documents of a household subcollection. */
  rows(hid: string, collection: string): Record<string, unknown>[] {
    const prefix = this.path('households', hid, collection) + '/';
    return [...this.docs.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
  }
}

/** A household like the app seeds it, with a few products and items. */
export function seedHousehold(store: FakeStore, hid = 'u1'): void {
  store.set('users/u1', { activeHouseholdId: hid });
  store.set(`households/${hid}`, { name: 'Domácnosť', ownerId: 'u1', memberEmails: ['a@x.sk'] });
  ['Chladnička', 'Mraznička', 'Špajza'].forEach((name, i) => store.set(`households/${hid}/locations/loc-0${i}`, { name, order: i }));
  ['Mliečne výrobky', 'Cestoviny', 'Ostatné'].forEach((name, i) =>
    store.set(`households/${hid}/categories/cat-0${i}`, { name, order: i }),
  );
  store.set(`households/${hid}/products/p-jog`, {
    name: 'Jogurt biely',
    categoryId: 'cat-00',
    defaultUnit: 'g',
    defaultQuantity: 150,
    defaultLocationId: 'loc-00',
    source: 'manual',
  });
  store.set(`households/${hid}/products/p-spag`, {
    name: 'Špagety',
    brand: 'Barilla',
    categoryId: 'cat-01',
    defaultUnit: 'g',
    defaultQuantity: 500,
    source: 'off',
  });
  const item = (productId: string, quantity: number, locationId: string, expiresOn: string | null, opened = false) => ({
    productId,
    quantity,
    initialQuantity: quantity,
    unit: 'g',
    locationId,
    opened,
    addedOn: '2026-12-01',
    expiresOn,
    status: 'active',
  });
  store.set(`households/${hid}/items/i-jog1`, item('p-jog', 150, 'loc-00', '2026-12-27'));
  store.set(`households/${hid}/items/i-jog2`, item('p-jog', 150, 'loc-00', '2026-12-20'));
  store.set(`households/${hid}/items/i-spag`, item('p-spag', 500, 'loc-02', null));
  store.set(`households/${hid}/items/i-old`, { ...item('p-spag', 0, 'loc-02', null), status: 'consumed' });
}

/** Narrows a recorded write to an update (tests). */
export function upd(w: Write | undefined): UpdateWrite {
  if (!w || 'delete' in w) throw new Error('not an update write');
  return w;
}

export const writeName = (w: Write) => ('delete' in w ? w.delete : w.update.name);
