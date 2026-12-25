import { describe, expect, it } from 'vitest';
import { filterItems, normalizeText, productMatches } from './search';

describe('normalizeText', () => {
  it('strips diacritics, lowercases and collapses whitespace', () => {
    expect(normalizeText('  Rožok   ČERSTVÝ ')).toBe('rozok cerstvy');
    expect(normalizeText('Mliéko')).toBe('mlieko');
    expect(normalizeText('Ďatelinový med\tĽubica')).toBe('datelinovy med lubica');
    expect(normalizeText('Äpfel ô')).toBe('apfel o');
  });
});

describe('productMatches', () => {
  const rozok = { name: 'Rožok', brand: 'Pekáreň Ťažký', code: '8581234567890' };
  it('ignores diacritics in both directions', () => {
    expect(productMatches(rozok, 'rozok')).toBe(true);
    expect(productMatches(rozok, 'ROŽOK')).toBe(true);
    expect(productMatches({ name: 'Mliéko' }, 'mlieko')).toBe(true);
    expect(productMatches({ name: 'Mlieko' }, 'mliéko')).toBe(true);
  });
  it('matches every token across name, brand and code', () => {
    expect(productMatches(rozok, 'tazky roz')).toBe(true);
    expect(productMatches(rozok, '858123')).toBe(true);
    expect(productMatches(rozok, 'rozok chlieb')).toBe(false);
  });
  it('empty query matches everything', () => {
    expect(productMatches(rozok, '')).toBe(true);
    expect(productMatches(rozok, '   ')).toBe(true);
  });
  it('handles missing brand and code', () => {
    expect(productMatches({ name: 'Ryža' }, 'ryza')).toBe(true);
    expect(productMatches({ name: 'Ryža' }, 'undefined')).toBe(false);
  });
});

describe('filterItems', () => {
  const products = new Map([
    ['p1', { name: 'Rožok', brand: 'Tesco', categoryId: 'bread' }],
    ['p2', { name: 'Mlieko', code: '123', categoryId: 'dairy' }],
    ['p3', { name: 'Kimchi', categoryId: 'asian' }],
  ]);
  const items = [
    { id: 'a', productId: 'p1', locationId: 'pantry' },
    { id: 'b', productId: 'p2', locationId: 'fridge' },
    { id: 'c', productId: 'p3', locationId: 'fridge' },
    { id: 'd', productId: 'missing', locationId: 'fridge' },
  ];
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
  const none = { query: '', categoryIds: [], locationIds: [] };

  it('returns everything without filters', () => {
    expect(ids(filterItems(items, products, none))).toEqual(['a', 'b', 'c', 'd']);
  });
  it('filters by location', () => {
    expect(ids(filterItems(items, products, { ...none, locationIds: ['fridge'] }))).toEqual(['b', 'c', 'd']);
  });
  it('filters by category (hides unknown products)', () => {
    expect(ids(filterItems(items, products, { ...none, categoryIds: ['dairy', 'asian'] }))).toEqual(['b', 'c']);
  });
  it('combines category, location and query', () => {
    expect(
      ids(filterItems(items, products, { query: 'mliek', categoryIds: ['dairy'], locationIds: ['fridge'] })),
    ).toEqual(['b']);
    expect(
      ids(filterItems(items, products, { query: 'rožok', categoryIds: ['bread'], locationIds: ['fridge'] })),
    ).toEqual([]);
  });
  it('searches diacritics-insensitively and hides unknown products', () => {
    expect(ids(filterItems(items, products, { ...none, query: 'rozok' }))).toEqual(['a']);
    expect(ids(filterItems(items, products, { ...none, query: 'tesco' }))).toEqual(['a']);
  });
});
