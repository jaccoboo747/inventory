// Shared domain types. No Firebase imports here: timestamps are plain millis.

export const UNITS = ['ks', 'g', 'kg', 'ml', 'l', 'bal'] as const;
export type Unit = (typeof UNITS)[number];

/** Local calendar date, 'YYYY-MM-DD'. */
export type IsoDate = string;

export interface Product {
  id: string;
  name: string;
  brand?: string;
  /** EAN-13 / EAN-8 / text from QR */
  code?: string;
  categoryId: string;
  defaultUnit: Unit;
  /** Content of one package, e.g. 400 */
  defaultQuantity: number;
  defaultLocationId?: string;
  /** External link only */
  imageUrl?: string;
  source: 'off' | 'manual';
}

/** Entry of the catalog shared by all allowlisted users (barcode products only). */
export interface SharedProduct {
  /** 'gtin_' + code */
  id: string;
  name: string;
  brand?: string;
  /** GTIN digits */
  code: string;
  defaultUnit: Unit;
  defaultQuantity: number;
  imageUrl?: string;
  /** Category name as a hint; households have their own category ids. */
  categoryName?: string;
  updatedByEmail: string;
  updatedAt: number | null;
}

export type ItemStatus = 'active' | 'consumed' | 'discarded';

export interface Item {
  id: string;
  productId: string;
  /** Remaining quantity */
  quantity: number;
  initialQuantity: number;
  unit: Unit;
  locationId: string;
  opened: boolean;
  addedOn: IsoDate;
  expiresOn: IsoDate | null;
  status: ItemStatus;
  /** Millis since epoch; null while a local write is pending server timestamp. */
  updatedAt: number | null;
}

export interface NamedOrdered {
  id: string;
  name: string;
  order: number;
}
export type Category = NamedOrdered;
export type Location = NamedOrdered;

export type EventType = 'added' | 'consumed' | 'discarded' | 'edited' | 'deleted';

export interface InventoryEvent {
  id: string;
  type: EventType;
  itemId: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: Unit;
  byEmail: string;
  /** Millis since epoch; null while pending. */
  at: number | null;
  durationMs?: number;
}

export type ExpiryState = 'expired' | 'soon' | 'ok' | 'none';

export const DEFAULT_LOCATIONS = [
  'Chladnička',
  'Mraznička',
  'Špajza',
  'Kuchynská skrinka',
  'Pivnica',
  'Iné',
] as const;

export const DEFAULT_CATEGORIES = [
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
] as const;

export type DefaultCategory = (typeof DEFAULT_CATEGORIES)[number];
