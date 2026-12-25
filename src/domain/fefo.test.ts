import { describe, expect, it } from 'vitest';
import { compareFefo, sortItems, useFirst } from './fefo';
import type { IsoDate } from './types';

interface T {
  id: string;
  productId: string;
  expiresOn: IsoDate | null;
  opened: boolean;
  addedOn: IsoDate;
}

const mk = (id: string, expiresOn: IsoDate | null, extra: Partial<T> = {}): T => ({
  id,
  productId: 'p',
  expiresOn,
  opened: false,
  addedOn: '2026-01-01',
  ...extra,
});
const ids = (xs: T[]) => xs.map((x) => x.id);

describe('compareFefo', () => {
  it('sorts by expiry ascending with null last', () => {
    const xs = [mk('none', null), mk('late', '2026-05-01'), mk('early', '2026-03-01')];
    expect(ids([...xs].sort(compareFefo))).toEqual(['early', 'late', 'none']);
  });
  it('breaks ties: opened first, then older addedOn', () => {
    const xs = [
      mk('new', '2026-03-01', { addedOn: '2026-02-01' }),
      mk('old', '2026-03-01', { addedOn: '2026-01-01' }),
      mk('opened', '2026-03-01', { opened: true, addedOn: '2026-02-15' }),
    ];
    expect(ids([...xs].sort(compareFefo))).toEqual(['opened', 'old', 'new']);
  });
  it('applies tie-breakers to items without date too', () => {
    const xs = [mk('a', null, { addedOn: '2026-02-01' }), mk('b', null, { opened: true })];
    expect(ids([...xs].sort(compareFefo))).toEqual(['b', 'a']);
  });
});

describe('sortItems', () => {
  const names: Record<string, string> = { a: 'Šošovica', b: 'Ryža', c: 'Cesnak', d: 'čaj' };
  const nameOf = (id: string) => names[id] ?? '';
  const xs = [
    mk('1', null, { productId: 'a', addedOn: '2026-01-10' }),
    mk('2', '2026-04-01', { productId: 'b', addedOn: '2026-01-05' }),
    mk('3', '2026-03-01', { productId: 'c', addedOn: '2026-01-20' }),
    mk('4', '2026-02-01', { productId: 'd', addedOn: '2026-01-01' }),
  ];

  it('expiry: FEFO with undated last, returns a new array', () => {
    const out = sortItems(xs, 'expiry', nameOf);
    expect(ids(out)).toEqual(['4', '3', '2', '1']);
    expect(out).not.toBe(xs);
    expect(ids(xs)).toEqual(['1', '2', '3', '4']);
  });
  it('name: Slovak collation (c < č < r < s < š)', () => {
    expect(ids(sortItems(xs, 'name', nameOf))).toEqual(['3', '4', '2', '1']);
  });
  it('name: ties broken by FEFO', () => {
    const same = [mk('x', '2026-05-01', { productId: 'b' }), mk('y', '2026-04-01', { productId: 'b' })];
    expect(ids(sortItems(same, 'name', nameOf))).toEqual(['y', 'x']);
  });
  it('added: newest first, ties by FEFO', () => {
    expect(ids(sortItems(xs, 'added', nameOf))).toEqual(['3', '1', '2', '4']);
    const same = [mk('x', '2026-05-01'), mk('y', '2026-04-01')];
    expect(ids(sortItems(same, 'added', nameOf))).toEqual(['y', 'x']);
  });
});

describe('useFirst', () => {
  it('returns only expired and soon items, FEFO sorted', () => {
    const today = '2026-03-05';
    const xs = [
      mk('ok', '2026-03-20'),
      mk('soon', '2026-03-12'),
      mk('today', '2026-03-05'),
      mk('expired', '2026-03-01'),
      mk('none', null),
    ];
    expect(ids(useFirst(xs, today, 7))).toEqual(['expired', 'today', 'soon']);
  });
});

describe('selectUseFirst', () => {
  it('is the same function as useFirst', async () => {
    const m = await import('./fefo');
    expect(m.selectUseFirst).toBe(m.useFirst);
  });
});
