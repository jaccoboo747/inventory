// Firestore repositories. Components never import firebase/* directly.
// Writes are fire-and-forget from the UI's perspective: they apply to the
// local cache immediately and resolve only after the server confirms, which
// may never happen while offline. Errors are reported through `onWriteError`.

import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit as qLimit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type QueryConstraint,
  type QuerySnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import { productIdFromCode } from '../domain/ean';
import { roundQty } from '../domain/quantity';
import type {
  Category,
  EventType,
  InventoryEvent,
  IsoDate,
  Item,
  Location,
  Product,
  SharedProduct,
  Unit,
} from '../domain/types';
import { UNITS } from '../domain/types';
import { getDb } from './firebase';
import { isPermissionDenied } from './household';

export interface Ctx {
  hid: string;
  email: string;
}

export interface SnapMeta {
  hasPendingWrites: boolean;
  fromCache: boolean;
}

// ---------- write error bus ----------

type WriteErrorListener = (e: unknown) => void;
const writeErrorListeners = new Set<WriteErrorListener>();
export function onWriteError(l: WriteErrorListener): () => void {
  writeErrorListeners.add(l);
  return () => writeErrorListeners.delete(l);
}
function track(p: Promise<unknown>): void {
  p.catch((e: unknown) => {
    console.error('Write failed', e);
    writeErrorListeners.forEach((l) => l(e));
  });
}
export { isPermissionDenied };

// ---------- helpers ----------

/**
 * Security rules spend up to 2 document reads per write; a batch may use at
 * most 20, so we keep batches at <= 10 writes. Related writes (an item and
 * its event) must be added to the same chunk via one `add` call.
 */
const MAX_BATCH_WRITES = 10;

class ChunkedBatch {
  private batches: WriteBatch[] = [];
  private count = 0;
  add(writes: number, fn: (b: WriteBatch) => void) {
    if (!this.batches.length || this.count + writes > MAX_BATCH_WRITES) {
      this.batches.push(writeBatch(getDb()));
      this.count = 0;
    }
    fn(this.batches[this.batches.length - 1]!);
    this.count += writes;
  }
  commit(): Promise<void> {
    return Promise.all(this.batches.map((b) => b.commit())).then(() => undefined);
  }
}

const hh = (hid: string) => doc(getDb(), 'households', hid);
const col = (hid: string, name: string) => collection(hh(hid), name);

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function unit(v: unknown): Unit {
  return (UNITS as readonly string[]).includes(v as string) ? (v as Unit) : 'ks';
}
function millis(v: unknown): number | null {
  return v instanceof Timestamp ? v.toMillis() : null;
}
function optStr(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

function toProduct(id: string, d: DocumentData): Product {
  return {
    id,
    name: str(d.name),
    brand: optStr(d.brand),
    code: optStr(d.code),
    categoryId: str(d.categoryId),
    defaultUnit: unit(d.defaultUnit),
    defaultQuantity: num(d.defaultQuantity, 1),
    defaultLocationId: optStr(d.defaultLocationId),
    imageUrl: optStr(d.imageUrl),
    source: d.source === 'off' ? 'off' : 'manual',
  };
}

function toItem(id: string, d: DocumentData): Item {
  const status = d.status === 'consumed' || d.status === 'discarded' ? d.status : 'active';
  return {
    id,
    productId: str(d.productId),
    quantity: num(d.quantity),
    initialQuantity: num(d.initialQuantity, 1),
    unit: unit(d.unit),
    locationId: str(d.locationId),
    opened: d.opened === true,
    addedOn: str(d.addedOn),
    expiresOn: typeof d.expiresOn === 'string' ? d.expiresOn : null,
    status,
    updatedAt: millis(d.updatedAt),
  };
}

function toNamed(id: string, d: DocumentData): Category {
  return { id, name: str(d.name), order: num(d.order) };
}

function toShared(id: string, d: DocumentData): SharedProduct {
  return {
    id,
    name: str(d.name),
    brand: optStr(d.brand),
    code: str(d.code),
    defaultUnit: unit(d.defaultUnit),
    defaultQuantity: num(d.defaultQuantity, 1),
    imageUrl: optStr(d.imageUrl),
    categoryName: optStr(d.categoryName),
    updatedByEmail: str(d.updatedByEmail),
    updatedAt: millis(d.updatedAt),
  };
}

const EVENT_TYPES: EventType[] = ['added', 'consumed', 'discarded', 'edited', 'deleted'];

function toEvent(id: string, d: DocumentData): InventoryEvent {
  return {
    id,
    type: EVENT_TYPES.includes(d.type as EventType) ? (d.type as EventType) : 'edited',
    itemId: str(d.itemId),
    productId: str(d.productId),
    productName: str(d.productName),
    quantity: num(d.quantity),
    unit: unit(d.unit),
    byEmail: str(d.byEmail),
    at: millis(d.at),
    durationMs: typeof d.durationMs === 'number' ? d.durationMs : undefined,
  };
}

function subscribe<T>(
  constraints: { hid: string; name: string; q?: QueryConstraint[] },
  map: (id: string, d: DocumentData) => T,
  cb: (rows: T[], meta: SnapMeta) => void,
  onError: (e: unknown) => void,
): () => void {
  const base = col(constraints.hid, constraints.name);
  const q = constraints.q?.length ? query(base, ...constraints.q) : base;
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap: QuerySnapshot) => {
      cb(
        snap.docs.map((s) => map(s.id, s.data({ serverTimestamps: 'estimate' }))),
        { hasPendingWrites: snap.metadata.hasPendingWrites, fromCache: snap.metadata.fromCache },
      );
    },
    onError,
  );
}

// ---------- subscriptions ----------

export type Sub<T> = (cb: (rows: T[], meta: SnapMeta) => void, onError: (e: unknown) => void) => () => void;

export const subscribeActiveItems =
  (hid: string): Sub<Item> =>
  (cb, err) =>
    subscribe({ hid, name: 'items', q: [where('status', '==', 'active')] }, toItem, cb, err);

export const subscribeProducts =
  (hid: string): Sub<Product> =>
  (cb, err) =>
    subscribe({ hid, name: 'products' }, toProduct, cb, err);

export const subscribeCategories =
  (hid: string): Sub<Category> =>
  (cb, err) =>
    subscribe({ hid, name: 'categories' }, toNamed, cb, err);

export const subscribeLocations =
  (hid: string): Sub<Location> =>
  (cb, err) =>
    subscribe({ hid, name: 'locations' }, toNamed, cb, err);

export const subscribeEvents =
  (hid: string, max: number, type?: EventType): Sub<InventoryEvent> =>
  (cb, err) =>
    subscribe(
      {
        hid,
        name: 'events',
        q: [...(type ? [where('type', '==', type)] : []), orderBy('at', 'desc'), qLimit(max)],
      },
      toEvent,
      cb,
      err,
    );

export const subscribeSharedCatalog: Sub<SharedProduct> = (cb, err) =>
  onSnapshot(
    collection(getDb(), 'catalog'),
    { includeMetadataChanges: true },
    (snap) =>
      cb(
        snap.docs.map((d) => toShared(d.id, d.data({ serverTimestamps: 'estimate' }))),
        { hasPendingWrites: snap.metadata.hasPendingWrites, fromCache: snap.metadata.fromCache },
      ),
    err,
  );

// ---------- households (sharing) ----------

export interface HouseholdInfo {
  id: string;
  name: string;
  ownerId: string;
  memberEmails: string[];
}

function toHousehold(id: string, d: DocumentData): HouseholdInfo {
  return {
    id,
    name: typeof d.name === 'string' ? d.name : '',
    ownerId: typeof d.ownerId === 'string' ? d.ownerId : '',
    memberEmails: Array.isArray(d.memberEmails) ? d.memberEmails.filter((e): e is string => typeof e === 'string') : [],
  };
}

/** Households the user is a member of (own and shared), via array-contains on the own e-mail. */
export function subscribeMyHouseholds(
  email: string,
  cb: (rows: HouseholdInfo[]) => void,
  onError: (e: unknown) => void,
): () => void {
  return onSnapshot(
    query(collection(getDb(), 'households'), where('memberEmails', 'array-contains', email)),
    (snap) => cb(snap.docs.map((d) => toHousehold(d.id, d.data()))),
    onError,
  );
}

/** Owner only (enforced by the rules). The e-mail must already be normalized. */
export function addMember(hid: string, email: string): void {
  track(updateDoc(doc(getDb(), 'households', hid), { memberEmails: arrayUnion(email) }));
}

export function removeMember(hid: string, email: string): void {
  track(updateDoc(doc(getDb(), 'households', hid), { memberEmails: arrayRemove(email) }));
}

/** Points the user's session to another household; awaited so the session can reload after it. */
export async function switchHousehold(uid: string, hid: string): Promise<void> {
  await setDoc(doc(getDb(), 'users', uid), { activeHouseholdId: hid });
}

// ---------- export ----------

export async function fetchEverything(hid: string) {
  const [products, items, categories, locations, events] = await Promise.all([
    getDocs(col(hid, 'products')),
    getDocs(col(hid, 'items')),
    getDocs(col(hid, 'categories')),
    getDocs(col(hid, 'locations')),
    getDocs(query(col(hid, 'events'), orderBy('at', 'desc'))),
  ]);
  return {
    products: products.docs.map((s) => toProduct(s.id, s.data())),
    items: items.docs.map((s) => toItem(s.id, s.data())),
    categories: categories.docs.map((s) => toNamed(s.id, s.data())),
    locations: locations.docs.map((s) => toNamed(s.id, s.data())),
    events: events.docs.map((s) => toEvent(s.id, s.data({ serverTimestamps: 'estimate' }))),
  };
}

// ---------- products ----------

export type ProductInput = Omit<Product, 'id'>;

function productData(p: ProductInput): DocumentData {
  const d: DocumentData = {
    name: p.name.trim().slice(0, 200),
    categoryId: p.categoryId,
    defaultUnit: p.defaultUnit,
    defaultQuantity: roundQty(p.defaultQuantity),
    source: p.source,
    updatedAt: serverTimestamp(),
  };
  if (p.brand?.trim()) d.brand = p.brand.trim().slice(0, 200);
  if (p.code?.trim()) d.code = p.code.trim().slice(0, 500);
  if (p.defaultLocationId) d.defaultLocationId = p.defaultLocationId;
  if (p.imageUrl && /^https:\/\/(images|static)\.openfoodfacts\.org\//.test(p.imageUrl) && p.imageUrl.length <= 2000) {
    d.imageUrl = p.imageUrl;
  }
  return d;
}

/** Deterministic id for coded products (no duplicates), auto id otherwise. */
export function newProductRef(hid: string, code?: string): DocumentReference {
  return code ? doc(col(hid, 'products'), productIdFromCode(code)) : doc(col(hid, 'products'));
}

export function saveProduct(ctx: Ctx, id: string, p: ProductInput): void {
  track(setDoc(doc(col(ctx.hid, 'products'), id), productData(p)));
}

export function deleteProduct(ctx: Ctx, id: string): void {
  track(deleteDoc(doc(col(ctx.hid, 'products'), id)));
}

// ---------- shared catalog ----------

/** Only real barcodes go to the shared catalog; QR texts stay private. */
export function isShareableCode(code: string | undefined): code is string {
  return !!code && /^\d{8,14}$/.test(code);
}

export interface SharedInput {
  name: string;
  brand?: string;
  code: string;
  defaultUnit: Unit;
  defaultQuantity: number;
  imageUrl?: string;
  categoryName?: string;
}

const OFF_IMAGE = /^https:\/\/(images|static)\.openfoodfacts\.org\//;

function sharedData(ctx: Ctx, p: SharedInput): DocumentData {
  const d: DocumentData = {
    name: p.name.trim().slice(0, 200),
    code: p.code,
    defaultUnit: p.defaultUnit,
    defaultQuantity: roundQty(p.defaultQuantity),
    updatedByEmail: ctx.email,
    updatedAt: serverTimestamp(),
  };
  if (p.brand?.trim()) d.brand = p.brand.trim().slice(0, 200);
  if (p.categoryName?.trim()) d.categoryName = p.categoryName.trim().slice(0, 60);
  if (p.imageUrl && OFF_IMAGE.test(p.imageUrl) && p.imageUrl.length <= 2000) d.imageUrl = p.imageUrl;
  return d;
}

const sharedRef = (code: string) => doc(getDb(), 'catalog', productIdFromCode(code));

export function saveShared(ctx: Ctx, p: SharedInput): void {
  track(setDoc(sharedRef(p.code), sharedData(ctx, p)));
}

export function deleteShared(id: string): void {
  track(deleteDoc(doc(getDb(), 'catalog', id)));
}

/** Publishes several household products to the shared catalog. */
export function shareMany(ctx: Ctx, entries: SharedInput[]): void {
  const batch = new ChunkedBatch();
  for (const e of entries) batch.add(1, (b) => b.set(sharedRef(e.code), sharedData(ctx, e)));
  track(batch.commit());
}

// ---------- items ----------

function eventData(
  ctx: Ctx,
  type: EventType,
  e: { itemId: string; productId: string; productName: string; quantity: number; unit: Unit },
  durationMs?: number,
): DocumentData {
  const d: DocumentData = {
    type,
    itemId: e.itemId,
    productId: e.productId,
    productName: (e.productName || '—').slice(0, 200),
    quantity: roundQty(Math.max(0, e.quantity)),
    unit: e.unit,
    byEmail: ctx.email,
    at: serverTimestamp(),
  };
  if (type === 'added' && durationMs !== undefined) {
    d.durationMs = Math.max(0, Math.min(86_400_000, Math.round(durationMs)));
  }
  return d;
}

export interface AddStockInput {
  product: { id: string; name: string; save?: ProductInput };
  /** Also publish the (new) product to the shared catalog. */
  share?: SharedInput;
  packages: number;
  quantityEach: number;
  unit: Unit;
  locationId: string;
  addedOn: IsoDate;
  expiresOn: IsoDate | null;
  opened: boolean;
  durationMs?: number;
}

/** Product (optional) + N items + N 'added' events in a single batch. */
export function addStock(ctx: Ctx, input: AddStockInput): string[] {
  const batch = new ChunkedBatch();
  const save = input.product.save;
  if (save) {
    batch.add(1, (b) => b.set(doc(col(ctx.hid, 'products'), input.product.id), productData(save)));
  }
  const share = input.share;
  if (share && isShareableCode(share.code)) {
    batch.add(1, (b) => b.set(sharedRef(share.code), sharedData(ctx, share)));
  }
  const ids: string[] = [];
  const qty = roundQty(input.quantityEach);
  for (let i = 0; i < input.packages; i++) {
    const ref = doc(col(ctx.hid, 'items'));
    ids.push(ref.id);
    const durationMs = i === 0 ? input.durationMs : undefined;
    batch.add(2, (b) => {
    b.set(ref, {
      productId: input.product.id,
      quantity: qty,
      initialQuantity: qty,
      unit: input.unit,
      locationId: input.locationId,
      opened: input.opened,
      addedOn: input.addedOn,
      expiresOn: input.expiresOn,
      status: 'active',
      updatedAt: serverTimestamp(),
    });
    b.set(
      doc(col(ctx.hid, 'events')),
      eventData(
        ctx,
        'added',
        { itemId: ref.id, productId: input.product.id, productName: input.product.name, quantity: qty, unit: input.unit },
        durationMs,
      ),
    );
    });
  }
  track(batch.commit());
  return ids;
}

export interface ItemPatch {
  productId?: string;
  quantity?: number;
  initialQuantity?: number;
  unit?: Unit;
  locationId?: string;
  opened?: boolean;
  addedOn?: IsoDate;
  expiresOn?: IsoDate | null;
}

export function updateItem(ctx: Ctx, item: Item, patch: ItemPatch, productName: string, logEvent = true): void {
  const batch = writeBatch(getDb());
  const data: DocumentData = { ...patch, updatedAt: serverTimestamp() };
  if (patch.quantity !== undefined) data.quantity = roundQty(patch.quantity);
  if (patch.initialQuantity !== undefined) data.initialQuantity = roundQty(patch.initialQuantity);
  batch.update(doc(col(ctx.hid, 'items'), item.id), data);
  if (logEvent) {
    batch.set(
      doc(col(ctx.hid, 'events')),
      eventData(ctx, 'edited', {
        itemId: item.id,
        productId: patch.productId ?? item.productId,
        productName,
        quantity: patch.quantity ?? item.quantity,
        unit: patch.unit ?? item.unit,
      }),
    );
  }
  track(batch.commit());
}

/**
 * Edits a group of identical packages ("2 × droždie") and sets how many there
 * are: `items[0]` is the edited item; extra packages are full unopened copies
 * ('added'), surplus ones are deleted ('deleted', not counted as waste).
 */
export function updateGroup(
  ctx: Ctx,
  items: Item[],
  patch: ItemPatch,
  productName: string,
  packages: number,
): void {
  const first = items[0];
  if (!first || !Number.isInteger(packages) || packages < 1) return;
  const batch = new ChunkedBatch();
  const keep = items.slice(0, packages);
  const data: DocumentData = { ...patch, updatedAt: serverTimestamp() };
  if (patch.quantity !== undefined) data.quantity = roundQty(patch.quantity);
  if (patch.initialQuantity !== undefined) data.initialQuantity = roundQty(patch.initialQuantity);

  for (const item of keep) {
    batch.add(2, (b) => {
      b.update(doc(col(ctx.hid, 'items'), item.id), data);
      b.set(
        doc(col(ctx.hid, 'events')),
        eventData(ctx, 'edited', {
          itemId: item.id,
          productId: patch.productId ?? item.productId,
          productName,
          quantity: patch.quantity ?? item.quantity,
          unit: patch.unit ?? item.unit,
        }),
      );
    });
  }

  for (const item of items.slice(packages)) {
    batch.add(2, (b) => {
      b.delete(doc(col(ctx.hid, 'items'), item.id));
      b.set(
        doc(col(ctx.hid, 'events')),
        eventData(ctx, 'deleted', {
          itemId: item.id,
          productId: item.productId,
          productName,
          quantity: item.quantity,
          unit: item.unit,
        }),
      );
    });
  }

  // Extra packages are always full and unopened, even if the edited one is in use.
  const full = roundQty(patch.initialQuantity ?? first.initialQuantity);
  const template = {
    productId: patch.productId ?? first.productId,
    quantity: full,
    initialQuantity: full,
    unit: patch.unit ?? first.unit,
    locationId: patch.locationId ?? first.locationId,
    opened: false,
    addedOn: patch.addedOn ?? first.addedOn,
    expiresOn: patch.expiresOn !== undefined ? patch.expiresOn : first.expiresOn,
  };
  for (let i = items.length; i < packages; i++) {
    const ref = doc(col(ctx.hid, 'items'));
    batch.add(2, (b) => {
      b.set(ref, { ...template, status: 'active', updatedAt: serverTimestamp() });
      b.set(
        doc(col(ctx.hid, 'events')),
        eventData(ctx, 'added', {
          itemId: ref.id,
          productId: template.productId,
          productName,
          quantity: template.quantity,
          unit: template.unit,
        }),
      );
    });
  }
  track(batch.commit());
}

export interface UndoToken {
  itemId: string;
  eventId: string;
  amount: number;
  kind: 'consumed' | 'discarded';
  prevOpened: boolean;
}

/**
 * Partial or full consumption. Uses increment() so concurrent offline
 * consumption on two devices adds up instead of overwriting.
 */
export function consumeItem(ctx: Ctx, item: Item, amount: number, productName: string): UndoToken | null {
  const amt = roundQty(Math.min(Math.max(0, amount), item.quantity));
  if (amt <= 0) return null;
  const remaining = roundQty(item.quantity - amt);
  const batch = writeBatch(getDb());
  const itemRef = doc(col(ctx.hid, 'items'), item.id);
  const data: DocumentData = { updatedAt: serverTimestamp() };
  if (remaining <= 0) {
    // Set an exact zero to avoid float residue, and close the item.
    data.quantity = 0;
    data.status = 'consumed';
  } else {
    data.quantity = increment(-amt);
    // A partially used package is open by definition.
    if (!item.opened) data.opened = true;
  }
  batch.update(itemRef, data);
  const evRef = doc(col(ctx.hid, 'events'));
  batch.set(
    evRef,
    eventData(ctx, 'consumed', { itemId: item.id, productId: item.productId, productName, quantity: amt, unit: item.unit }),
  );
  track(batch.commit());
  return { itemId: item.id, eventId: evRef.id, amount: amt, kind: 'consumed', prevOpened: item.opened };
}

export function discardItem(ctx: Ctx, item: Item, productName: string): UndoToken {
  const batch = writeBatch(getDb());
  batch.update(doc(col(ctx.hid, 'items'), item.id), { status: 'discarded', updatedAt: serverTimestamp() });
  const evRef = doc(col(ctx.hid, 'events'));
  batch.set(
    evRef,
    eventData(ctx, 'discarded', {
      itemId: item.id,
      productId: item.productId,
      productName,
      quantity: item.quantity,
      unit: item.unit,
    }),
  );
  track(batch.commit());
  return { itemId: item.id, eventId: evRef.id, amount: 0, kind: 'discarded', prevOpened: item.opened };
}

export function undo(ctx: Ctx, token: UndoToken): void {
  const batch = writeBatch(getDb());
  const data: DocumentData = { status: 'active', opened: token.prevOpened, updatedAt: serverTimestamp() };
  if (token.kind === 'consumed') data.quantity = increment(token.amount);
  batch.update(doc(col(ctx.hid, 'items'), token.itemId), data);
  track(batch.commit());
  // Separate write: removing the history entry is allowed only for 15 minutes,
  // and a late (offline) undo must still restore the item.
  deleteDoc(doc(col(ctx.hid, 'events'), token.eventId)).catch((e: unknown) => console.warn('Undo event kept', e));
}

export function deleteItem(ctx: Ctx, item: Item, productName: string): void {
  const batch = writeBatch(getDb());
  batch.delete(doc(col(ctx.hid, 'items'), item.id));
  batch.set(
    doc(col(ctx.hid, 'events')),
    eventData(ctx, 'deleted', {
      itemId: item.id,
      productId: item.productId,
      productName,
      quantity: item.quantity,
      unit: item.unit,
    }),
  );
  track(batch.commit());
}

// ---------- categories & locations ----------

export type Taxonomy = 'categories' | 'locations';

export function addTaxon(ctx: Ctx, kind: Taxonomy, name: string, order: number): void {
  track(setDoc(doc(col(ctx.hid, kind)), { name: name.trim().slice(0, 60), order }));
}

export function renameTaxon(ctx: Ctx, kind: Taxonomy, id: string, name: string): void {
  track(updateDoc(doc(col(ctx.hid, kind), id), { name: name.trim().slice(0, 60) }));
}

export function reorderTaxa(ctx: Ctx, kind: Taxonomy, ordered: { id: string }[]): void {
  const batch = new ChunkedBatch();
  ordered.forEach((t, i) => batch.add(1, (b) => b.update(doc(col(ctx.hid, kind), t.id), { order: i })));
  track(batch.commit());
}

/**
 * Deletes a category/location and moves everything that used it to the
 * replacement. Only active items are moved for locations (history keeps ids).
 */
export async function deleteTaxon(
  ctx: Ctx,
  kind: Taxonomy,
  id: string,
  replacementId: string | null,
): Promise<void> {
  const batch = new ChunkedBatch();
  const upd = (ref: DocumentReference, data: DocumentData) => batch.add(1, (b) => b.update(ref, data));
  if (replacementId) {
    if (kind === 'categories') {
      const prods = await getDocs(query(col(ctx.hid, 'products'), where('categoryId', '==', id)));
      prods.forEach((s) => upd(s.ref, { categoryId: replacementId, updatedAt: serverTimestamp() }));
    } else {
      const [items, prods] = await Promise.all([
        getDocs(query(col(ctx.hid, 'items'), where('locationId', '==', id))),
        getDocs(query(col(ctx.hid, 'products'), where('defaultLocationId', '==', id))),
      ]);
      items.forEach((s) => upd(s.ref, { locationId: replacementId, updatedAt: serverTimestamp() }));
      prods.forEach((s) => upd(s.ref, { defaultLocationId: replacementId, updatedAt: serverTimestamp() }));
    }
  }
  // Delete last, in the last chunk, so nothing points at a missing id.
  batch.add(1, (b) => b.delete(doc(col(ctx.hid, kind), id)));
  track(batch.commit());
}
