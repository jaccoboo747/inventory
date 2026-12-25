import { formatQuantity, roundQty } from './quantity';
import type { IsoDate, Item, Unit } from './types';

export interface ItemGroup<T extends Item = Item> {
  key: string;
  items: T[];
  productId: string;
  locationId: string;
  expiresOn: IsoDate | null;
  opened: boolean;
  unit: Unit;
  quantityEach: number;
  count: number;
  totalQuantity: number;
}

function isGroupable(i: Item): boolean {
  return !i.opened && i.quantity === i.initialQuantity;
}

function groupKey(i: Item): string {
  if (!isGroupable(i)) return `item:${i.id}`;
  return JSON.stringify(['g', i.productId, i.locationId, i.expiresOn, i.unit, i.quantity]);
}

/**
 * Groups identical unopened, untouched items (same product, location, expiry,
 * unit and quantity), e.g. "3 × 400 ml". Keeps the order of first occurrence.
 */
export function groupItems<T extends Item>(items: T[]): ItemGroup<T>[] {
  const groups = new Map<string, ItemGroup<T>>();
  for (const item of items) {
    const key = groupKey(item);
    const g = groups.get(key);
    if (g) {
      g.items.push(item);
      g.count += 1;
      g.totalQuantity = roundQty(g.totalQuantity + item.quantity);
    } else {
      groups.set(key, {
        key,
        items: [item],
        productId: item.productId,
        locationId: item.locationId,
        expiresOn: item.expiresOn,
        opened: item.opened,
        unit: item.unit,
        quantityEach: item.quantity,
        count: 1,
        totalQuantity: item.quantity,
      });
    }
  }
  return [...groups.values()];
}

/** '3 × 400 ml' for groups, '400 ml' for single items. */
export function groupLabel(g: ItemGroup): string {
  const q = formatQuantity(g.quantityEach, g.unit);
  return g.count > 1 ? `${g.count} × ${q}` : q;
}
