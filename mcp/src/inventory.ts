// Inventory operations over the Firestore REST client. The document shapes
// mirror src/data/repo.ts exactly, so firestore.rules accept them and the app
// shows the changes (history included) as if made on a phone.

import { expiryLabel, expiryState } from '../../src/domain/expiry';
import { compareFefo } from '../../src/domain/fefo';
import { roundQty } from '../../src/domain/quantity';
import { categoryFromName } from '../../src/domain/categorize';
import { normalizeText, productMatches } from '../../src/domain/search';
import { UNITS, type EventType, type IsoDate, type Item, type NamedOrdered, type Product, type Unit } from '../../src/domain/types';
import { formatLocalTime } from './env';
import { autoId, createWrite, setWrite, updateWrite, type Doc, type Firestore, type Plain, type Write } from './firestore';

/** The part of the Firestore client the inventory needs (faked in unit tests). */
export type Store = Pick<Firestore, 'path' | 'get' | 'list' | 'whereEqual' | 'recent' | 'commit'>;

export interface Ctx {
  fs: Store;
  uid: string;
  /** Lowercased; must equal the token's email for event rules. */
  email: string;
  today: IsoDate;
  /** IANA zone for times shown to and read from the assistant. */
  timeZone?: string;
}

/** User-facing failure; the message is shown to the assistant as is. */
export class InventoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InventoryError';
  }
}

/** Same limit the app uses: rules allow 20 get()/exists() per request, 2 per subcollection write. */
const MAX_BATCH_WRITES = 10;
export const MAX_PACKAGES = 20;
export const MAX_ENTRIES = 10;

// ---------- mapping (same defaults as repo.ts) ----------

const str = (v: unknown, fb = '') => (typeof v === 'string' ? v : fb);
const num = (v: unknown, fb = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const unit = (v: unknown): Unit => ((UNITS as readonly string[]).includes(v as string) ? (v as Unit) : 'ks');
const optStr = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);

function toProduct(d: Doc): Product {
  const x = d.data;
  return {
    id: d.id,
    name: str(x.name, '—'),
    brand: optStr(x.brand),
    code: optStr(x.code),
    categoryId: str(x.categoryId),
    defaultUnit: unit(x.defaultUnit),
    defaultQuantity: num(x.defaultQuantity, 1),
    defaultLocationId: optStr(x.defaultLocationId),
    source: x.source === 'off' ? 'off' : 'manual',
  };
}

function toItem(d: Doc): Item {
  const x = d.data;
  const status = x.status === 'consumed' || x.status === 'discarded' ? x.status : 'active';
  return {
    id: d.id,
    productId: str(x.productId),
    quantity: num(x.quantity),
    initialQuantity: num(x.initialQuantity),
    unit: unit(x.unit),
    locationId: str(x.locationId),
    opened: x.opened === true,
    addedOn: str(x.addedOn),
    expiresOn: typeof x.expiresOn === 'string' ? x.expiresOn : null,
    status,
    updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : null,
  };
}

const toNamed = (d: Doc): NamedOrdered => ({ id: d.id, name: str(d.data.name, '—'), order: num(d.data.order) });
const byOrder = (a: NamedOrdered, b: NamedOrdered) => a.order - b.order || a.name.localeCompare(b.name, 'sk');

// ---------- household ----------

export async function resolveHousehold(ctx: Ctx): Promise<string> {
  const user = await ctx.fs.get('users', ctx.uid);
  const hid = str(user?.data.activeHouseholdId) || ctx.uid;
  const hh = await ctx.fs.get('households', hid);
  if (!hh) {
    throw new InventoryError(
      'Domácnosť ešte neexistuje. Otvor najprv appku Špajzly a prihlás sa, vytvorí sa automaticky.',
    );
  }
  return hid;
}

export interface Snapshot {
  hid: string;
  products: Map<string, Product>;
  categories: NamedOrdered[];
  locations: NamedOrdered[];
  items: Item[];
}

export async function loadSnapshot(ctx: Ctx, hid: string, withItems = true): Promise<Snapshot> {
  const [products, categories, locations, items] = await Promise.all([
    ctx.fs.list('households', hid, 'products'),
    ctx.fs.list('households', hid, 'categories'),
    ctx.fs.list('households', hid, 'locations'),
    withItems ? ctx.fs.whereEqual(['households', hid], 'items', 'status', 'active') : Promise.resolve([]),
  ]);
  return {
    hid,
    products: new Map(products.map((d) => [d.id, toProduct(d)])),
    categories: categories.map(toNamed).sort(byOrder),
    locations: locations.map(toNamed).sort(byOrder),
    items: items.map(toItem).filter((i) => i.status === 'active'),
  };
}

// ---------- name resolution ----------

/** Exact (diacritics-insensitive) name, else a unique prefix/substring match. */
export function findByName<T extends { name: string }>(list: T[], query: string): T | undefined {
  const q = normalizeText(query);
  if (!q) return undefined;
  const exact = list.filter((x) => normalizeText(x.name) === q);
  if (exact.length >= 1) return exact[0];
  const prefix = list.filter((x) => normalizeText(x.name).startsWith(q));
  if (prefix.length === 1) return prefix[0];
  const sub = list.filter((x) => normalizeText(x.name).includes(q));
  return sub.length === 1 ? sub[0] : undefined;
}

const names = (list: NamedOrdered[]) => list.map((x) => x.name).join(', ');

function resolveLocation(s: Snapshot, query: string): NamedOrdered {
  const loc = findByName(s.locations, query);
  if (!loc) throw new InventoryError(`Neznáme miesto „${query}“. Možnosti: ${names(s.locations)}.`);
  return loc;
}

function resolveCategory(s: Snapshot, query: string | undefined, productName?: string): NamedOrdered {
  if (query) {
    const cat = findByName(s.categories, query);
    if (!cat) throw new InventoryError(`Neznáma kategória „${query}“. Možnosti: ${names(s.categories)}.`);
    return cat;
  }
  // Same guess as the app's add form.
  const guess = productName ? categoryFromName(productName) : undefined;
  const guessed = guess ? findByName(s.categories, guess) : undefined;
  if (guessed) return guessed;
  const fallback = findByName(s.categories, 'Ostatné') ?? s.categories[s.categories.length - 1];
  if (!fallback) throw new InventoryError('Domácnosť nemá žiadne kategórie.');
  return fallback;
}

// ---------- reading ----------

export interface ItemView {
  id: string;
  product: string;
  brand?: string;
  quantity: number;
  unit: Unit;
  location: string;
  category: string;
  expiresOn: IsoDate | null;
  expiry: string;
  state: 'po dátume' | 'končí čoskoro' | 'v poriadku' | 'bez dátumu';
  opened: boolean;
  addedOn: IsoDate;
}

const STATE_SK = { expired: 'po dátume', soon: 'končí čoskoro', ok: 'v poriadku', none: 'bez dátumu' } as const;

export interface ListFilter {
  query?: string;
  location?: string;
  category?: string;
  /** Only items expiring within N days (expired included). */
  expiringWithinDays?: number;
}

export function listItems(s: Snapshot, today: IsoDate, warnDays: number, f: ListFilter = {}): ItemView[] {
  const locName = new Map(s.locations.map((l) => [l.id, l.name]));
  const catName = new Map(s.categories.map((c) => [c.id, c.name]));
  const loc = f.location ? resolveLocation(s, f.location) : undefined;
  const cat = f.category ? findByName(s.categories, f.category) : undefined;
  if (f.category && !cat) throw new InventoryError(`Neznáma kategória „${f.category}“. Možnosti: ${names(s.categories)}.`);

  const rows = s.items.filter((i) => {
    const p = s.products.get(i.productId);
    if (loc && i.locationId !== loc.id) return false;
    if (cat && p?.categoryId !== cat.id) return false;
    if (f.query && !(p && productMatches(p, f.query))) return false;
    if (f.expiringWithinDays !== undefined) {
      const st = expiryState(i.expiresOn, today, f.expiringWithinDays);
      if (st !== 'expired' && st !== 'soon') return false;
    }
    return true;
  });
  rows.sort(compareFefo);
  return rows.map((i) => {
    const p = s.products.get(i.productId);
    const v: ItemView = {
      id: i.id,
      product: p?.name ?? '—',
      quantity: i.quantity,
      unit: i.unit,
      location: locName.get(i.locationId) ?? '—',
      category: (p && catName.get(p.categoryId)) ?? '—',
      expiresOn: i.expiresOn,
      expiry: expiryLabel(i.expiresOn, today),
      state: STATE_SK[expiryState(i.expiresOn, today, warnDays)],
      opened: i.opened,
      addedOn: i.addedOn,
    };
    if (p?.brand) v.brand = p.brand;
    return v;
  });
}

// ---------- history ----------

export const MAX_HISTORY = 300;
/** Events scanned when filtering by type (the type filter runs here, not in Firestore). */
const HISTORY_SCAN = 1000;

const EVENT_SK: Record<EventType, string> = {
  added: 'pridané',
  consumed: 'spotrebované',
  discarded: 'vyhodené',
  edited: 'upravené',
  deleted: 'zmazané',
};
const EVENT_TYPES = Object.keys(EVENT_SK) as EventType[];

export interface HistoryView {
  /** Local time "YYYY-MM-DD HH:MM". */
  at: string;
  type: EventType;
  label: string;
  product: string;
  quantity: number;
  unit: Unit;
  itemId: string;
  /** The item is still at home (can be changed with update_item etc.). */
  itemActive: boolean;
  by: string;
}

export interface HistoryFilter {
  /** Epoch ms. */
  since?: number;
  type?: EventType;
  limit?: number;
}

export async function listHistory(ctx: Ctx, s: Snapshot, f: HistoryFilter = {}): Promise<HistoryView[]> {
  const limit = Math.max(1, Math.min(MAX_HISTORY, Math.floor(f.limit ?? 100)));
  const docs = await ctx.fs.recent(['households', s.hid], 'events', 'at', {
    since: f.since,
    limit: f.type ? HISTORY_SCAN : limit,
  });
  const active = new Set(s.items.map((i) => i.id));
  const out: HistoryView[] = [];
  for (const d of docs) {
    const x = d.data;
    const type = x.type as EventType;
    if (!EVENT_TYPES.includes(type) || (f.type && type !== f.type)) continue;
    if (typeof x.at !== 'number') continue;
    const itemId = str(x.itemId);
    out.push({
      at: formatLocalTime(x.at, ctx.timeZone),
      type,
      label: EVENT_SK[type],
      product: str(x.productName, '—'),
      quantity: num(x.quantity),
      unit: unit(x.unit),
      itemId,
      itemActive: active.has(itemId),
      by: str(x.byEmail),
    });
    if (out.length >= limit) break;
  }
  return out;
}

export function searchProducts(s: Snapshot, query: string, limit = 25) {
  const catName = new Map(s.categories.map((c) => [c.id, c.name]));
  const locName = new Map(s.locations.map((l) => [l.id, l.name]));
  const inStock = new Map<string, number>();
  for (const i of s.items) inStock.set(i.productId, (inStock.get(i.productId) ?? 0) + 1);
  return [...s.products.values()]
    .filter((p) => productMatches(p, query))
    .sort((a, b) => a.name.localeCompare(b.name, 'sk'))
    .slice(0, limit)
    .map((p) => ({
      id: p.id,
      name: p.name,
      ...(p.brand ? { brand: p.brand } : {}),
      category: catName.get(p.categoryId) ?? '—',
      defaultQuantity: p.defaultQuantity,
      defaultUnit: p.defaultUnit,
      ...(p.defaultLocationId && locName.get(p.defaultLocationId)
        ? { defaultLocation: locName.get(p.defaultLocationId) }
        : {}),
      packagesInStock: inStock.get(p.id) ?? 0,
    }));
}

// ---------- writing ----------

function hhPath(ctx: Ctx, hid: string, collection: string, id: string): string {
  return ctx.fs.path('households', hid, collection, id);
}

function eventWrite(
  ctx: Ctx,
  hid: string,
  type: EventType,
  e: { itemId: string; productId: string; productName: string; quantity: number; unit: Unit },
): Write {
  return createWrite(
    hhPath(ctx, hid, 'events', autoId()),
    {
      type,
      itemId: e.itemId,
      productId: e.productId,
      productName: (e.productName || '—').slice(0, 200),
      quantity: roundQty(Math.max(0, e.quantity)),
      unit: e.unit,
      byEmail: ctx.email,
    },
    ['at'],
  );
}

async function commitChunked(ctx: Ctx, groups: Write[][]): Promise<void> {
  let batch: Write[] = [];
  for (const g of groups) {
    if (batch.length + g.length > MAX_BATCH_WRITES && batch.length) {
      await ctx.fs.commit(batch);
      batch = [];
    }
    batch.push(...g);
  }
  if (batch.length) await ctx.fs.commit(batch);
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function validIso(d: string): boolean {
  if (!ISO.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
}

export interface AddEntry {
  /** Existing product id (from search_products). */
  productId?: string;
  /** Product name; matched against the household catalog, else a new product is created. */
  name?: string;
  /** Content of one package. Defaults to the product's default. */
  quantity?: number;
  unit?: Unit;
  packages?: number;
  location?: string;
  /** For a new product only. */
  category?: string;
  expiresOn?: IsoDate | null;
  opened?: boolean;
}

export interface AddResult {
  product: string;
  newProduct: boolean;
  packages: number;
  quantityEach: number;
  unit: Unit;
  location: string;
  expiresOn: IsoDate | null;
  itemIds: string[];
}

interface PlannedEntry {
  result: AddResult;
  writes: Write[][];
}

function planEntry(ctx: Ctx, s: Snapshot, e: AddEntry, created: Map<string, Product>): PlannedEntry {
  const packages = e.packages ?? 1;
  if (!Number.isInteger(packages) || packages < 1 || packages > MAX_PACKAGES) {
    throw new InventoryError(`Počet balení musí byť 1 až ${MAX_PACKAGES}.`);
  }
  const expiresOn = e.expiresOn ?? null;
  if (expiresOn !== null && !validIso(expiresOn)) {
    throw new InventoryError(`Neplatný dátum spotreby „${expiresOn}“, použi formát RRRR-MM-DD.`);
  }

  let product: Product | undefined;
  if (e.productId) {
    product = s.products.get(e.productId) ?? created.get(e.productId);
    if (!product) throw new InventoryError(`Produkt s id „${e.productId}“ neexistuje.`);
  } else {
    const name = e.name?.trim();
    if (!name) throw new InventoryError('Chýba názov produktu alebo productId.');
    const all = [...s.products.values(), ...created.values()];
    product = all.find((p) => normalizeText(p.name) === normalizeText(name));
  }

  const productWrites: Write[] = [];
  let newProduct = false;
  if (!product) {
    const name = e.name!.trim().slice(0, 200);
    const cat = resolveCategory(s, e.category, name);
    const u = e.unit ?? 'ks';
    const q = roundQty(e.quantity ?? 1);
    const loc = e.location ? resolveLocation(s, e.location) : undefined;
    product = {
      id: autoId(),
      name,
      categoryId: cat.id,
      defaultUnit: u,
      defaultQuantity: q,
      source: 'manual',
      ...(loc ? { defaultLocationId: loc.id } : {}),
    };
    const data: Record<string, Plain> = {
      name,
      categoryId: cat.id,
      defaultUnit: u,
      defaultQuantity: q,
      source: 'manual',
    };
    if (loc) data.defaultLocationId = loc.id;
    productWrites.push(createWrite(hhPath(ctx, s.hid, 'products', product.id), data, ['updatedAt']));
    created.set(product.id, product);
    newProduct = true;
  }

  const unitOut = e.unit ?? product.defaultUnit;
  const qty = roundQty(e.quantity ?? product.defaultQuantity);
  if (!(qty > 0 && qty <= 1_000_000)) throw new InventoryError('Množstvo musí byť kladné číslo.');

  const locQuery = e.location;
  const loc = locQuery
    ? resolveLocation(s, locQuery)
    : s.locations.find((l) => l.id === product.defaultLocationId);
  if (!loc) {
    throw new InventoryError(`Kam to uložiť? Zadaj miesto (location). Možnosti: ${names(s.locations)}.`);
  }

  const groups: Write[][] = productWrites.length ? [productWrites] : [];
  const itemIds: string[] = [];
  for (let i = 0; i < packages; i++) {
    const itemId = autoId();
    itemIds.push(itemId);
    groups.push([
      createWrite(
        hhPath(ctx, s.hid, 'items', itemId),
        {
          productId: product.id,
          quantity: qty,
          initialQuantity: qty,
          unit: unitOut,
          locationId: loc.id,
          opened: e.opened === true,
          addedOn: ctx.today,
          expiresOn,
          status: 'active',
        },
        ['updatedAt'],
      ),
      eventWrite(ctx, s.hid, 'added', {
        itemId,
        productId: product.id,
        productName: product.name,
        quantity: qty,
        unit: unitOut,
      }),
    ]);
  }
  return {
    result: {
      product: product.name,
      newProduct,
      packages,
      quantityEach: qty,
      unit: unitOut,
      location: loc.name,
      expiresOn,
      itemIds,
    },
    writes: groups,
  };
}

/** Validates every entry first, then writes; nothing is written if any entry is invalid. */
export async function addItems(ctx: Ctx, s: Snapshot, entries: AddEntry[]): Promise<AddResult[]> {
  if (entries.length < 1 || entries.length > MAX_ENTRIES) {
    throw new InventoryError(`Naraz sa dá pridať 1 až ${MAX_ENTRIES} produktov.`);
  }
  const created = new Map<string, Product>();
  const planned = entries.map((e) => planEntry(ctx, s, e, created));
  await commitChunked(
    ctx,
    planned.flatMap((p) => p.writes),
  );
  return planned.map((p) => p.result);
}

async function loadActiveItem(ctx: Ctx, hid: string, itemId: string): Promise<{ item: Item; productName: string }> {
  const d = await ctx.fs.get('households', hid, 'items', itemId);
  if (!d) throw new InventoryError(`Položka „${itemId}“ neexistuje.`);
  const item = toItem(d);
  if (item.status !== 'active') throw new InventoryError('Táto položka už bola spotrebovaná alebo vyhodená.');
  const p = item.productId ? await ctx.fs.get('households', hid, 'products', item.productId) : null;
  return { item, productName: p ? toProduct(p).name : '—' };
}

export interface ConsumeResult {
  product: string;
  consumed: number;
  remaining: number;
  unit: Unit;
  finished: boolean;
}

/** Partial or full consumption, same writes as consumeItem() in the app. */
export async function consumeItem(ctx: Ctx, hid: string, itemId: string, amount?: number): Promise<ConsumeResult> {
  const { item, productName } = await loadActiveItem(ctx, hid, itemId);
  const amt = roundQty(Math.min(Math.max(0, amount ?? item.quantity), item.quantity));
  if (!(amt > 0)) throw new InventoryError('Množstvo na spotrebovanie musí byť väčšie ako 0.');
  const remaining = roundQty(item.quantity - amt);
  const path = hhPath(ctx, hid, 'items', item.id);
  const itemWrite =
    remaining <= 0
      ? updateWrite(path, { quantity: 0, status: 'consumed' }, { serverTime: ['updatedAt'] })
      : // A partially used package is open by definition (also keeps the update mask non-empty).
        updateWrite(path, { opened: true }, {
          serverTime: ['updatedAt'],
          increment: { quantity: -amt },
        });
  await ctx.fs.commit([
    itemWrite,
    eventWrite(ctx, hid, 'consumed', {
      itemId: item.id,
      productId: item.productId,
      productName,
      quantity: amt,
      unit: item.unit,
    }),
  ]);
  return { product: productName, consumed: amt, remaining: Math.max(0, remaining), unit: item.unit, finished: remaining <= 0 };
}

export interface ItemPatch {
  expiresOn?: IsoDate | null;
  addedOn?: IsoDate;
  location?: string;
  opened?: boolean;
  /** Remaining quantity. */
  quantity?: number;
  unit?: Unit;
}

export interface UpdateResult {
  product: string;
  changed: string[];
  quantity: number;
  unit: Unit;
  location: string;
  expiresOn: IsoDate | null;
  opened: boolean;
}

/** Edits an active item like the app's edit screen, logged as an 'edited' event. */
export async function updateItem(ctx: Ctx, hid: string, itemId: string, patch: ItemPatch): Promise<UpdateResult> {
  const { item, productName } = await loadActiveItem(ctx, hid, itemId);
  const locations = (await ctx.fs.list('households', hid, 'locations')).map(toNamed).sort(byOrder);
  const data: Record<string, Plain> = {};

  if (patch.expiresOn !== undefined) {
    if (patch.expiresOn !== null && !validIso(patch.expiresOn)) {
      throw new InventoryError(`Neplatný dátum spotreby „${patch.expiresOn}“, použi formát RRRR-MM-DD.`);
    }
    data.expiresOn = patch.expiresOn;
  }
  if (patch.addedOn !== undefined) {
    if (!validIso(patch.addedOn) || patch.addedOn > ctx.today) {
      throw new InventoryError(`Neplatný dátum pridania „${patch.addedOn}“.`);
    }
    data.addedOn = patch.addedOn;
  }
  if (patch.location !== undefined) {
    const loc = findByName(locations, patch.location);
    if (!loc) throw new InventoryError(`Neznáme miesto „${patch.location}“. Možnosti: ${names(locations)}.`);
    data.locationId = loc.id;
  }
  if (patch.opened !== undefined) data.opened = patch.opened;
  if (patch.unit !== undefined) data.unit = patch.unit;
  if (patch.quantity !== undefined) {
    const q = roundQty(patch.quantity);
    if (!(q > 0 && q <= 1_000_000)) {
      throw new InventoryError('Množstvo musí byť kladné číslo. Na spotrebovanie celej položky použi consume_item.');
    }
    data.quantity = q;
    // Same as the app: the initial amount is never below what is left.
    if (q > item.initialQuantity) data.initialQuantity = q;
  }
  if (Object.keys(data).length === 0) throw new InventoryError('Nezadal si nič na zmenu.');

  const next = {
    quantity: (data.quantity as number | undefined) ?? item.quantity,
    unit: (data.unit as Unit | undefined) ?? item.unit,
    locationId: (data.locationId as string | undefined) ?? item.locationId,
    expiresOn: data.expiresOn !== undefined ? (data.expiresOn as IsoDate | null) : item.expiresOn,
    opened: (data.opened as boolean | undefined) ?? item.opened,
  };
  await ctx.fs.commit([
    updateWrite(hhPath(ctx, hid, 'items', item.id), data, { serverTime: ['updatedAt'] }),
    eventWrite(ctx, hid, 'edited', {
      itemId: item.id,
      productId: item.productId,
      productName,
      quantity: next.quantity,
      unit: next.unit,
    }),
  ]);
  return {
    product: productName,
    changed: Object.keys(data).filter((k) => k !== 'initialQuantity'),
    quantity: next.quantity,
    unit: next.unit,
    location: locations.find((l) => l.id === next.locationId)?.name ?? '—',
    expiresOn: next.expiresOn,
    opened: next.opened,
  };
}

/** Deletes an item added by mistake; logged as 'deleted', not counted as waste. */
export async function deleteItem(
  ctx: Ctx,
  hid: string,
  itemId: string,
): Promise<{ product: string; quantity: number; unit: Unit }> {
  const d = await ctx.fs.get('households', hid, 'items', itemId);
  if (!d) throw new InventoryError(`Položka „${itemId}“ neexistuje.`);
  const item = toItem(d);
  const p = item.productId ? await ctx.fs.get('households', hid, 'products', item.productId) : null;
  const productName = p ? toProduct(p).name : '—';
  await ctx.fs.commit([
    { delete: hhPath(ctx, hid, 'items', item.id), currentDocument: { exists: true } },
    eventWrite(ctx, hid, 'deleted', {
      itemId: item.id,
      productId: item.productId,
      productName,
      quantity: item.quantity,
      unit: item.unit,
    }),
  ]);
  return { product: productName, quantity: item.quantity, unit: item.unit };
}

export interface ProductPatch {
  name?: string;
  /** Empty string removes the brand. */
  brand?: string;
  category?: string;
}

/** Renames or recategorizes a product; applies to all its items (same as the app). */
export async function updateProduct(
  ctx: Ctx,
  s: Snapshot,
  productId: string,
  patch: ProductPatch,
): Promise<{ id: string; name: string; brand?: string; category: string; changed: string[] }> {
  const d = await ctx.fs.get('households', s.hid, 'products', productId);
  if (!d) throw new InventoryError(`Produkt s id „${productId}“ neexistuje.`);
  const raw = d.data;
  const current = toProduct(d);
  const changed: string[] = [];
  const next: Record<string, Plain> = {};
  // Keep every stored field the rules allow, rewrite the whole product like the app does.
  for (const k of ['name', 'categoryId', 'defaultUnit', 'defaultQuantity', 'source', 'brand', 'code', 'defaultLocationId', 'imageUrl']) {
    const v = raw[k];
    if (typeof v === 'string' || typeof v === 'number') next[k] = v;
  }
  if (patch.name !== undefined) {
    const name = patch.name.trim().slice(0, 200);
    if (!name) throw new InventoryError('Názov produktu nemôže byť prázdny.');
    const clash = [...s.products.values()].find((p) => p.id !== productId && normalizeText(p.name) === normalizeText(name));
    if (clash) throw new InventoryError(`Produkt „${clash.name}“ už existuje (id ${clash.id}).`);
    next.name = name;
    changed.push('name');
  }
  if (patch.brand !== undefined) {
    const brand = patch.brand.trim().slice(0, 200);
    if (brand) next.brand = brand;
    else delete next.brand;
    changed.push('brand');
  }
  let categoryName = s.categories.find((c) => c.id === current.categoryId)?.name ?? '—';
  if (patch.category !== undefined) {
    const cat = findByName(s.categories, patch.category);
    if (!cat) throw new InventoryError(`Neznáma kategória „${patch.category}“. Možnosti: ${names(s.categories)}.`);
    next.categoryId = cat.id;
    categoryName = cat.name;
    changed.push('category');
  }
  if (changed.length === 0) throw new InventoryError('Nezadal si nič na zmenu.');
  await ctx.fs.commit([setWrite(hhPath(ctx, s.hid, 'products', productId), next, ['updatedAt'])]);
  return {
    id: productId,
    name: String(next.name),
    ...(typeof next.brand === 'string' ? { brand: next.brand } : {}),
    category: categoryName,
    changed,
  };
}

export async function discardItem(
  ctx: Ctx,
  hid: string,
  itemId: string,
): Promise<{ product: string; quantity: number; unit: Unit }> {
  const { item, productName } = await loadActiveItem(ctx, hid, itemId);
  await ctx.fs.commit([
    updateWrite(hhPath(ctx, hid, 'items', item.id), { status: 'discarded' }, { serverTime: ['updatedAt'] }),
    eventWrite(ctx, hid, 'discarded', {
      itemId: item.id,
      productId: item.productId,
      productName,
      quantity: item.quantity,
      unit: item.unit,
    }),
  ]);
  return { product: productName, quantity: item.quantity, unit: item.unit };
}
