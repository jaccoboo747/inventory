import { beforeEach, describe, expect, it } from 'vitest';
import {
  addItems,
  consumeItem,
  discardItem,
  findByName,
  InventoryError,
  listHistory,
  listItems,
  loadSnapshot,
  resolveHousehold,
  searchProducts,
  updateItem,
  updateProduct,
  deleteItem,
  type Ctx,
} from '../src/inventory';
import { FakeStore, seedHousehold, upd, writeName } from './fake-store';

const TODAY = '2026-12-25';
let store: FakeStore;
let ctx: Ctx;

beforeEach(() => {
  store = new FakeStore();
  seedHousehold(store);
  ctx = { fs: store, uid: 'u1', email: 'a@x.sk', today: TODAY };
});

describe('household', () => {
  it('uses activeHouseholdId', async () => {
    store.set('users/u1', { activeHouseholdId: 'shared' });
    store.set('households/shared', { name: 'S' });
    expect(await resolveHousehold(ctx)).toBe('shared');
  });

  it('falls back to the uid', async () => {
    store.docs.delete(store.path('users', 'u1'));
    expect(await resolveHousehold(ctx)).toBe('u1');
  });

  it('asks to open the app when no household exists', async () => {
    store = new FakeStore();
    ctx = { ...ctx, fs: store };
    await expect(resolveHousehold(ctx)).rejects.toThrow(/Otvor najprv appku/);
  });
});

describe('findByName', () => {
  const list = [{ name: 'Chladnička' }, { name: 'Mraznička' }, { name: 'Špajza' }];
  it('matches diacritics-insensitively', () => {
    expect(findByName(list, 'chladnicka')?.name).toBe('Chladnička');
    expect(findByName(list, 'SPAJZA')?.name).toBe('Špajza');
  });
  it('accepts a unique prefix or substring, rejects ambiguity', () => {
    expect(findByName(list, 'mraz')?.name).toBe('Mraznička');
    expect(findByName(list, 'nička')).toBeUndefined();
    expect(findByName(list, '')).toBeUndefined();
  });
});

describe('listItems', () => {
  it('lists active items FEFO with Slovak states', async () => {
    const s = await loadSnapshot(ctx, 'u1');
    const rows = listItems(s, TODAY, 7);
    expect(rows.map((r) => r.id)).toEqual(['i-jog2', 'i-jog1', 'i-spag']);
    expect(rows[0]).toMatchObject({ product: 'Jogurt biely', location: 'Chladnička', state: 'po dátume', expiry: 'pred 5 dňami' });
    expect(rows[1]).toMatchObject({ state: 'končí čoskoro', expiry: 'o 2 dni', category: 'Mliečne výrobky' });
    expect(rows[2]).toMatchObject({ state: 'bez dátumu', brand: 'Barilla' });
  });

  it('filters by place, category, text and expiry window', async () => {
    const s = await loadSnapshot(ctx, 'u1');
    expect(listItems(s, TODAY, 7, { location: 'spajza' }).map((r) => r.id)).toEqual(['i-spag']);
    expect(listItems(s, TODAY, 7, { category: 'mliecne' }).map((r) => r.id)).toEqual(['i-jog2', 'i-jog1']);
    expect(listItems(s, TODAY, 7, { query: 'barilla' }).map((r) => r.id)).toEqual(['i-spag']);
    expect(listItems(s, TODAY, 7, { expiringWithinDays: 0 }).map((r) => r.id)).toEqual(['i-jog2']);
  });

  it('explains unknown filters', async () => {
    const s = await loadSnapshot(ctx, 'u1');
    expect(() => listItems(s, TODAY, 7, { location: 'Garáž' })).toThrow(/Možnosti: Chladnička, Mraznička, Špajza/);
    expect(() => listItems(s, TODAY, 7, { category: 'Ryby' })).toThrow(InventoryError);
  });
});

describe('listHistory', () => {
  const ev = (id: string, type: string, at: string, itemId: string) =>
    store.set(`households/u1/events/${id}`, {
      type,
      itemId,
      productId: 'p-jog',
      productName: 'Jogurt biely',
      quantity: 150,
      unit: 'g',
      byEmail: 'a@x.sk',
      at: Date.parse(at),
    });

  beforeEach(() => {
    ev('e1', 'added', '2026-12-24T18:00:00Z', 'gone');
    ev('e2', 'added', '2026-12-25T07:05:00Z', 'i-jog1');
    ev('e3', 'consumed', '2026-12-25T07:10:00Z', 'gone');
    ev('e4', 'added', '2026-12-25T07:20:00Z', 'i-jog2');
  });

  it('lists newest first with local times and whether the item is still at home', async () => {
    const s = await loadSnapshot(ctx, 'u1');
    const h = await listHistory(ctx, s);
    expect(h.map((e) => e.at)).toEqual(['2026-12-25 08:20', '2026-12-25 08:10', '2026-12-25 08:05', '2026-12-24 19:00']);
    expect(h[0]).toMatchObject({ type: 'added', label: 'pridané', product: 'Jogurt biely', itemId: 'i-jog2', itemActive: true, by: 'a@x.sk' });
    expect(h[1]).toMatchObject({ type: 'consumed', itemActive: false });
  });

  it('filters by type, time and limit', async () => {
    const s = await loadSnapshot(ctx, 'u1');
    const since = Date.parse('2026-12-25T07:00:00Z');
    expect((await listHistory(ctx, s, { type: 'added', since })).map((e) => e.itemId)).toEqual(['i-jog2', 'i-jog1']);
    expect(await listHistory(ctx, s, { type: 'added', limit: 1 })).toHaveLength(1);
  });
});

describe('searchProducts', () => {
  it('returns catalog products with stock counts', async () => {
    const s = await loadSnapshot(ctx, 'u1');
    expect(searchProducts(s, 'jogurt')).toEqual([
      {
        id: 'p-jog',
        name: 'Jogurt biely',
        category: 'Mliečne výrobky',
        defaultQuantity: 150,
        defaultUnit: 'g',
        defaultLocation: 'Chladnička',
        packagesInStock: 2,
      },
    ]);
  });
});

describe('addItems', () => {
  it('adds packages of a known product with its defaults', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    const [r] = await addItems(ctx, s, [{ name: 'jogurt BIELY', packages: 3, expiresOn: '2027-01-05' }]);
    expect(r).toMatchObject({ product: 'Jogurt biely', newProduct: false, packages: 3, quantityEach: 150, unit: 'g', location: 'Chladnička' });
    const added = store.rows('u1', 'items').filter((i) => i.expiresOn === '2027-01-05');
    expect(added).toHaveLength(3);
    expect(added[0]).toMatchObject({
      productId: 'p-jog',
      quantity: 150,
      initialQuantity: 150,
      unit: 'g',
      locationId: 'loc-00',
      opened: false,
      addedOn: TODAY,
      status: 'active',
    });
    expect(typeof added[0]!.updatedAt).toBe('number');
    const events = store.rows('u1', 'events');
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ type: 'added', productName: 'Jogurt biely', byEmail: 'a@x.sk', quantity: 150 });
    expect(Object.keys(events[0]!).sort()).toEqual(
      ['at', 'byEmail', 'itemId', 'productId', 'productName', 'quantity', 'type', 'unit'].sort(),
    );
  });

  it('guesses the category of a new product from its name', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    await addItems(ctx, s, [{ name: 'Polotučné mlieko', location: 'Chladnička' }, { name: 'Fusilli', category: 'Ostatné', location: 'Špajza' }]);
    const byName = (n: string) => store.rows('u1', 'products').find((p) => p.name === n);
    expect(byName('Polotučné mlieko')).toMatchObject({ categoryId: 'cat-00' });
    expect(byName('Fusilli')).toMatchObject({ categoryId: 'cat-02' });
  });

  it('creates a new product once and writes in batches of at most 10', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    const res = await addItems(ctx, s, [
      { name: 'Kimchi', quantity: 500, unit: 'g', location: 'chladnicka', packages: 4 },
      { name: 'kimchi', packages: 4, location: 'Chladnička' },
    ]);
    expect(res[0]!.newProduct).toBe(true);
    expect(res[1]!.newProduct).toBe(false);
    const products = store.rows('u1', 'products').filter((p) => p.name === 'Kimchi');
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ categoryId: 'cat-02', defaultUnit: 'g', defaultQuantity: 500, source: 'manual', defaultLocationId: 'loc-00' });
    expect(store.commits.every((c) => c.length <= 10)).toBe(true);
    // An item and its event always travel in the same commit.
    for (const c of store.commits) {
      const items = c.filter((w) => writeName(w).includes('/items/')).length;
      const events = c.filter((w) => writeName(w).includes('/events/')).length;
      expect(items).toBe(events);
    }
    const ids = res.flatMap((r) => r.itemIds);
    expect(ids).toHaveLength(8);
    const pids = new Set(ids.map((id) => store.docs.get(store.path('households', 'u1', 'items', id))!.productId));
    expect(pids.size).toBe(1);
    expect(store.docs.get(store.path('households', 'u1', 'products', [...pids][0] as string))).toMatchObject({ name: 'Kimchi' });
  });

  it('validates everything before writing anything', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    await expect(
      addItems(ctx, s, [
        { name: 'Jogurt biely' },
        { name: 'Ryža', location: 'Garáž' },
      ]),
    ).rejects.toThrow(/Neznáme miesto „Garáž“/);
    expect(store.commits).toHaveLength(0);
  });

  it('asks for a place when the product has no default', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    await expect(addItems(ctx, s, [{ name: 'Špagety' }])).rejects.toThrow(/Kam to uložiť/);
  });

  it('rejects bad dates and counts', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    await expect(addItems(ctx, s, [{ name: 'Jogurt biely', expiresOn: '2027-02-30' }])).rejects.toThrow(/Neplatný dátum/);
    await expect(addItems(ctx, s, [{ name: 'Jogurt biely', packages: 21 }])).rejects.toThrow(/1 až 20/);
    await expect(addItems(ctx, s, [])).rejects.toThrow(/1 až 10/);
    await expect(addItems(ctx, s, [{ productId: 'nope' }])).rejects.toThrow(/neexistuje/);
  });
});

describe('consume and discard', () => {
  it('consumes part of an item with increment and opens it', async () => {
    const r = await consumeItem(ctx, 'u1', 'i-spag', 200);
    expect(r).toEqual({ product: 'Špagety', consumed: 200, remaining: 300, unit: 'g', finished: false });
    const [itemWrite, eventWrite] = store.commits[0]!;
    expect(upd(itemWrite).updateMask?.fieldPaths).toEqual(['opened']);
    expect(upd(itemWrite).updateTransforms).toContainEqual({ fieldPath: 'quantity', increment: { integerValue: '-200' } });
    expect(upd(eventWrite).currentDocument).toEqual({ exists: false });
    const item = store.docs.get(store.path('households', 'u1', 'items', 'i-spag'))!;
    expect(item).toMatchObject({ quantity: 300, opened: true, status: 'active' });
  });

  it('closes the item at zero and never goes below', async () => {
    const r = await consumeItem(ctx, 'u1', 'i-jog1', 999);
    expect(r).toMatchObject({ consumed: 150, remaining: 0, finished: true });
    const item = store.docs.get(store.path('households', 'u1', 'items', 'i-jog1'))!;
    expect(item).toMatchObject({ quantity: 0, status: 'consumed' });
  });

  it('defaults to the whole item and refuses closed items', async () => {
    await consumeItem(ctx, 'u1', 'i-jog2');
    await expect(consumeItem(ctx, 'u1', 'i-jog2')).rejects.toThrow(/už bola spotrebovaná/);
    await expect(consumeItem(ctx, 'u1', 'missing')).rejects.toThrow(/neexistuje/);
    await expect(consumeItem(ctx, 'u1', 'i-spag', 0)).rejects.toThrow(/väčšie ako 0/);
  });

  it('handles decimals without float noise', async () => {
    store.set('households/u1/items/i-milk', {
      productId: 'p-jog', quantity: 1, initialQuantity: 1, unit: 'l', locationId: 'loc-00',
      opened: true, addedOn: TODAY, expiresOn: null, status: 'active',
    });
    const a = await consumeItem(ctx, 'u1', 'i-milk', 0.1);
    expect(a.remaining).toBe(0.9);
    expect(upd(store.commits[0]![0]).updateTransforms).toContainEqual({
      fieldPath: 'quantity',
      increment: { doubleValue: -0.1 },
    });
  });

  it('discards an item and logs it', async () => {
    const r = await discardItem(ctx, 'u1', 'i-jog2');
    expect(r).toEqual({ product: 'Jogurt biely', quantity: 150, unit: 'g' });
    expect(store.docs.get(store.path('households', 'u1', 'items', 'i-jog2'))).toMatchObject({ status: 'discarded' });
    expect(store.rows('u1', 'events')[0]).toMatchObject({ type: 'discarded', itemId: 'i-jog2', quantity: 150 });
  });
});

describe('updateItem', () => {
  it('changes date, place and opened, and logs an edit', async () => {
    const r = await updateItem(ctx, 'u1', 'i-spag', { expiresOn: '2027-06-01', location: 'chladnicka', opened: true });
    expect(r).toMatchObject({ product: 'Špagety', location: 'Chladnička', expiresOn: '2027-06-01', opened: true, quantity: 500 });
    expect(r.changed.sort()).toEqual(['expiresOn', 'locationId', 'opened']);
    const [w, ev] = store.commits[0]!;
    expect(upd(w).updateMask?.fieldPaths.sort()).toEqual(['expiresOn', 'locationId', 'opened']);
    expect(store.docs.get(store.path('households', 'u1', 'items', 'i-spag'))).toMatchObject({
      expiresOn: '2027-06-01',
      locationId: 'loc-00',
      opened: true,
      quantity: 500,
      status: 'active',
    });
    expect(upd(ev).update.name).toContain('/events/');
    expect(store.rows('u1', 'events')[0]).toMatchObject({ type: 'edited', itemId: 'i-spag', quantity: 500 });
  });

  it('removes the date with null and raises the initial amount when needed', async () => {
    await updateItem(ctx, 'u1', 'i-jog1', { expiresOn: null, quantity: 200 });
    expect(store.docs.get(store.path('households', 'u1', 'items', 'i-jog1'))).toMatchObject({
      expiresOn: null,
      quantity: 200,
      initialQuantity: 200,
    });
    await updateItem(ctx, 'u1', 'i-jog2', { quantity: 100 });
    expect(store.docs.get(store.path('households', 'u1', 'items', 'i-jog2'))).toMatchObject({ quantity: 100, initialQuantity: 150 });
  });

  it('refuses empty, invalid and closed edits', async () => {
    await expect(updateItem(ctx, 'u1', 'i-spag', {})).rejects.toThrow(/nič na zmenu/);
    await expect(updateItem(ctx, 'u1', 'i-spag', { location: 'Garáž' })).rejects.toThrow(/Neznáme miesto/);
    await expect(updateItem(ctx, 'u1', 'i-spag', { expiresOn: '2027-13-01' })).rejects.toThrow(/Neplatný dátum/);
    await expect(updateItem(ctx, 'u1', 'i-spag', { addedOn: '2030-01-01' })).rejects.toThrow(/dátum pridania/);
    await expect(updateItem(ctx, 'u1', 'i-old', { opened: true })).rejects.toThrow(/už bola spotrebovaná/);
    expect(store.commits).toHaveLength(0);
  });
});

describe('deleteItem', () => {
  it('deletes the item and logs a deletion, not waste', async () => {
    const r = await deleteItem(ctx, 'u1', 'i-jog1');
    expect(r).toEqual({ product: 'Jogurt biely', quantity: 150, unit: 'g' });
    expect(store.docs.has(store.path('households', 'u1', 'items', 'i-jog1'))).toBe(false);
    expect(store.rows('u1', 'events')[0]).toMatchObject({ type: 'deleted', itemId: 'i-jog1' });
    await expect(deleteItem(ctx, 'u1', 'i-jog1')).rejects.toThrow(/neexistuje/);
  });
});

describe('updateProduct', () => {
  it('renames, removes the brand and recategorizes, keeping other fields', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    const r = await updateProduct(ctx, s, 'p-spag', { name: 'Špagety celozrnné', brand: '', category: 'ostatne' });
    expect(r).toEqual({ id: 'p-spag', name: 'Špagety celozrnné', category: 'Ostatné', changed: ['name', 'brand', 'category'] });
    const p = store.docs.get(store.path('households', 'u1', 'products', 'p-spag'))!;
    expect(p).toMatchObject({ name: 'Špagety celozrnné', categoryId: 'cat-02', defaultUnit: 'g', defaultQuantity: 500, source: 'off' });
    expect(p.brand).toBeUndefined();
    expect(typeof p.updatedAt).toBe('number');
  });

  it('refuses duplicates, unknown categories and empty edits', async () => {
    const s = await loadSnapshot(ctx, 'u1', false);
    await expect(updateProduct(ctx, s, 'p-spag', { name: 'jogurt biely' })).rejects.toThrow(/už existuje/);
    await expect(updateProduct(ctx, s, 'p-spag', { category: 'Ryby' })).rejects.toThrow(/Neznáma kategória/);
    await expect(updateProduct(ctx, s, 'p-spag', {})).rejects.toThrow(/nič na zmenu/);
    await expect(updateProduct(ctx, s, 'nope', { name: 'X' })).rejects.toThrow(/neexistuje/);
    expect(store.commits).toHaveLength(0);
  });
});
