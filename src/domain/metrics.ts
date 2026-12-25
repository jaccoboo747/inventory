import type { InventoryEvent, IsoDate, Item } from './types';

export function median(nums: number[]): number | null {
  const xs = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const mid = Math.floor(xs.length / 2);
  const hi = xs[mid] as number;
  if (xs.length % 2 === 1) return hi;
  const lo = xs[mid - 1] as number;
  return (lo + hi) / 2;
}

/** Median time to add an item (ms), from 'added' events with durationMs. */
export function addDurationMedianMs(
  events: Pick<InventoryEvent, 'type' | 'durationMs'>[],
): number | null {
  const ds: number[] = [];
  for (const e of events) {
    if (e.type === 'added' && typeof e.durationMs === 'number') ds.push(e.durationMs);
  }
  return median(ds);
}

/** discarded / (consumed + discarded); null when there is nothing to compare. */
export function discardShare(events: Pick<InventoryEvent, 'type'>[]): number | null {
  let consumed = 0;
  let discarded = 0;
  for (const e of events) {
    if (e.type === 'consumed') consumed++;
    else if (e.type === 'discarded') discarded++;
  }
  const total = consumed + discarded;
  return total === 0 ? null : discarded / total;
}

/** Active items past their expiry date (ISO dates compare lexicographically). */
export function countExpired(items: Pick<Item, 'expiresOn' | 'status'>[], today: IsoDate): number {
  let n = 0;
  for (const i of items) {
    if (i.status === 'active' && i.expiresOn !== null && i.expiresOn < today) n++;
  }
  return n;
}
