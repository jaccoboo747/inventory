import type { Item, Product } from './types';

/** Lowercase, strip diacritics, collapse whitespace, trim. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(query: string): string[] {
  const q = normalizeText(query);
  return q === '' ? [] : q.split(' ');
}

function haystack(p: Pick<Product, 'name' | 'brand' | 'code'>): string {
  return normalizeText([p.name, p.brand ?? '', p.code ?? ''].join(' '));
}

/** Every query token must appear in name + brand + code (diacritics-insensitive). */
export function productMatches(p: Pick<Product, 'name' | 'brand' | 'code'>, query: string): boolean {
  const ts = tokens(query);
  if (ts.length === 0) return true;
  const h = haystack(p);
  return ts.every((t) => h.includes(t));
}

export interface ItemFilter {
  query: string;
  /** Empty array = no filter. */
  categoryIds: string[];
  /** Empty array = no filter. */
  locationIds: string[];
}

/** Category AND location AND query. Items without a known product only pass without category/query filters. */
export function filterItems<T extends Pick<Item, 'productId' | 'locationId'>>(
  items: T[],
  productsById: Map<string, Pick<Product, 'name' | 'brand' | 'code' | 'categoryId'>>,
  f: ItemFilter,
): T[] {
  const ts = tokens(f.query);
  const cats = new Set(f.categoryIds);
  const locs = new Set(f.locationIds);
  const cache = new Map<string, string>();
  return items.filter((item) => {
    if (locs.size > 0 && !locs.has(item.locationId)) return false;
    const p = productsById.get(item.productId);
    if (!p) return cats.size === 0 && ts.length === 0;
    if (cats.size > 0 && !cats.has(p.categoryId)) return false;
    if (ts.length === 0) return true;
    let h = cache.get(item.productId);
    if (h === undefined) {
      h = haystack(p);
      cache.set(item.productId, h);
    }
    const text = h;
    return ts.every((t) => text.includes(t));
  });
}
