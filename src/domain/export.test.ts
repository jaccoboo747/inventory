import { describe, expect, it } from 'vitest';
import { buildJsonExport, csvEscape, itemsToCsv, toCsv } from './export';
import type { Category, Item, Location, Product } from './types';

describe('csvEscape', () => {
  it('passes plain values through', () => {
    expect(csvEscape('Mlieko')).toBe('Mlieko');
    expect(csvEscape(1.5)).toBe('1,5');
    expect(csvEscape(400)).toBe('400');
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
    expect(csvEscape(true)).toBe('true');
  });
  it('quotes separators, quotes and newlines', () => {
    expect(csvEscape('a;b')).toBe('"a;b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscape('a\r\nb')).toBe('"a\r\nb"');
    expect(csvEscape('a,b')).toBe('a,b');
  });
  it('neutralises formula injection', () => {
    expect(csvEscape('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscape('+421 900')).toBe("'+421 900");
    expect(csvEscape('-1')).toBe("'-1");
    expect(csvEscape('@cmd')).toBe("'@cmd");
    expect(csvEscape('\tx')).toBe("'\tx");
    expect(csvEscape('\rx')).toBe('"\'\rx"');
    expect(csvEscape('=HYPERLINK("http://x";"y")')).toBe('"\'=HYPERLINK(""http://x"";""y"")"');
    expect(csvEscape('a=b')).toBe('a=b');
  });
  it('does not prefix numbers', () => {
    expect(csvEscape(-2)).toBe('-2');
  });
});

describe('toCsv', () => {
  it('adds BOM, uses ; and CRLF', () => {
    expect(toCsv(['A', 'B'], [[1, 'x;y'], ['z', null]])).toBe('\uFEFFA;B\r\n1;"x;y"\r\nz;\r\n');
  });
});

describe('itemsToCsv', () => {
  const products = new Map<string, Product>([
    [
      'p1',
      {
        id: 'p1',
        name: 'Kokosové mlieko',
        brand: 'Aroy-D',
        code: '8850999009568',
        categoryId: 'c1',
        defaultUnit: 'ml',
        defaultQuantity: 400,
        source: 'off',
      },
    ],
  ]);
  const categories = new Map<string, Category>([['c1', { id: 'c1', name: 'Ázijské suroviny', order: 0 }]]);
  const locations = new Map<string, Location>([['l1', { id: 'l1', name: 'Špajza', order: 0 }]]);
  const base: Item = {
    id: 'i1',
    productId: 'p1',
    quantity: 250.5,
    initialQuantity: 400,
    unit: 'ml',
    locationId: 'l1',
    opened: true,
    addedOn: '2026-03-01',
    expiresOn: '2026-09-30',
    status: 'active',
    updatedAt: 1,
  };

  it('writes a Slovak header and formatted rows', () => {
    const csv = itemsToCsv(
      [base, { ...base, id: 'i2', productId: 'gone', opened: false, expiresOn: null, status: 'discarded' }],
      products,
      categories,
      locations,
    );
    const lines = csv.slice(1).split('\r\n');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(lines[0]).toBe(
      'Názov;Značka;Kód;Kategória;Lokácia;Množstvo;Pôvodné množstvo;Jednotka;Otvorené;Pridané;Spotrebovať do;Stav',
    );
    expect(lines[1]).toBe(
      'Kokosové mlieko;Aroy-D;8850999009568;Ázijské suroviny;Špajza;250,5;400;ml;áno;01.03.2026;30.09.2026;aktívne',
    );
    expect(lines[2]).toBe(';;;;Špajza;250,5;400;ml;nie;01.03.2026;;vyhodené');
    expect(lines[3]).toBe('');
  });

  it('escapes malicious product names', () => {
    const evil = new Map(products);
    evil.set('p1', { ...products.get('p1')!, name: '=cmd|"/c calc"!A1' });
    const csv = itemsToCsv([{ ...base, status: 'consumed' }], evil, categories, locations);
    expect(csv).toContain(`"'=cmd|""/c calc""!A1";`);
    expect(csv).toContain(';spotrebované\r\n');
  });
});

describe('buildJsonExport', () => {
  it('wraps data with format and version', () => {
    const json = buildJsonExport({
      exportedAt: '2026-03-05T10:00:00.000Z',
      household: { id: 'h1', name: 'Doma' },
      products: [],
      items: [],
      categories: [{ id: 'c1', name: 'Ovocie', order: 1 }],
      locations: [],
      events: [],
    });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.format).toBe('domaci-inventar-export');
    expect(parsed.version).toBe(1);
    expect(parsed.household).toEqual({ id: 'h1', name: 'Doma' });
    expect(parsed.categories).toEqual([{ id: 'c1', name: 'Ovocie', order: 1 }]);
    expect(json).toContain('\n  "format"');
  });
});
