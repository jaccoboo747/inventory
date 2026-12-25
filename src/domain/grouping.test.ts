import { describe, expect, it } from 'vitest';
import { groupItems, groupLabel } from './grouping';
import type { Item } from './types';

let n = 0;
const item = (over: Partial<Item> = {}): Item => ({
  id: `i${++n}`,
  productId: 'milk',
  quantity: 400,
  initialQuantity: 400,
  unit: 'ml',
  locationId: 'fridge',
  opened: false,
  addedOn: '2026-03-01',
  expiresOn: '2026-03-20',
  status: 'active',
  updatedAt: null,
  ...over,
});

describe('groupItems', () => {
  it('groups identical unopened items', () => {
    const a = item();
    const b = item();
    const c = item();
    const groups = groupItems([a, b, c]);
    expect(groups).toHaveLength(1);
    const g = groups[0]!;
    expect(g.items).toEqual([a, b, c]);
    expect(g.count).toBe(3);
    expect(g.quantityEach).toBe(400);
    expect(g.totalQuantity).toBe(1200);
    expect(groupLabel(g)).toBe('3 × 400 ml');
  });

  it('separates by product, location, expiry, unit and quantity', () => {
    const base = item();
    const groups = groupItems([
      base,
      item({ productId: 'yogurt' }),
      item({ locationId: 'pantry' }),
      item({ expiresOn: '2026-03-21' }),
      item({ expiresOn: null }),
      item({ unit: 'g' }),
      item({ quantity: 500, initialQuantity: 500 }),
      item(),
    ]);
    expect(groups).toHaveLength(7);
    expect(groups[0]!.count).toBe(2);
  });

  it('never groups opened or partially consumed items', () => {
    const o1 = item({ opened: true });
    const o2 = item({ opened: true });
    const p1 = item({ quantity: 200 });
    const p2 = item({ quantity: 200 });
    const groups = groupItems([o1, o2, p1, p2]);
    expect(groups.map((g) => g.count)).toEqual([1, 1, 1, 1]);
    expect(groups.map((g) => g.items[0])).toEqual([o1, o2, p1, p2]);
    expect(new Set(groups.map((g) => g.key)).size).toBe(4);
  });

  it('preserves order of first occurrence', () => {
    const x1 = item({ productId: 'x' });
    const y1 = item({ productId: 'y' });
    const x2 = item({ productId: 'x' });
    const groups = groupItems([x1, y1, x2]);
    expect(groups.map((g) => g.productId)).toEqual(['x', 'y']);
    expect(groups[0]!.items).toEqual([x1, x2]);
  });

  it('sums decimal totals without float error', () => {
    const groups = groupItems([
      item({ quantity: 0.1, initialQuantity: 0.1, unit: 'kg' }),
      item({ quantity: 0.1, initialQuantity: 0.1, unit: 'kg' }),
      item({ quantity: 0.1, initialQuantity: 0.1, unit: 'kg' }),
    ]);
    expect(groups[0]!.totalQuantity).toBe(0.3);
  });

  it('returns empty for empty input', () => {
    expect(groupItems([])).toEqual([]);
  });
});

describe('groupLabel', () => {
  it('omits the count for single items', () => {
    expect(groupLabel(groupItems([item({ quantity: 1.5, initialQuantity: 1.5, unit: 'kg' })])[0]!)).toBe('1,5 kg');
  });
});
