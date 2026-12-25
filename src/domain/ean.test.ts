import { describe, expect, it } from 'vitest';
import {
  expandUpcE,
  extractGtinFromQr,
  isValidGtin,
  normalizeManualCode,
  normalizeScannedCode,
  productIdFromCode,
} from './ean';

describe('isValidGtin', () => {
  it.each([
    ['4006381333931', true],
    ['5901234123457', true],
    ['5901234123458', false],
    ['036000291452', true],
    ['036000291453', false],
    ['96385074', true],
    ['96385075', false],
    ['10012345678902', true],
    ['00012345600012', true],
    ['400638133393', false],
    ['40063813339310', false],
    ['400638133393a', false],
    ['', false],
    ['1234567', false],
  ])('%s → %s', (code, ok) => expect(isValidGtin(code)).toBe(ok));
});

describe('expandUpcE', () => {
  it('expands known codes', () => {
    expect(expandUpcE('04252614')).toBe('042100005264');
    expect(expandUpcE('01234565')).toBe('012345000065');
  });
  it('covers every last-digit rule and yields valid UPC-A', () => {
    // Find the single valid check digit for a 7-digit UPC-E body.
    const expand = (body: string): string => {
      const hits = Array.from({ length: 10 }, (_, c) => expandUpcE(`${body}${c}`)).filter(
        (r): r is string => r !== null,
      );
      expect(hits).toHaveLength(1);
      return hits[0]!;
    };
    const cases: [string, string][] = [
      ['0123450', '01200000345'],
      ['0123451', '01210000345'],
      ['0123452', '01220000345'],
      ['0123453', '01230000045'],
      ['0123454', '01234000005'],
      ['0123455', '01234500005'],
      ['1123459', '11234500009'],
    ];
    for (const [body, upcA11] of cases) {
      const upcA = expand(body);
      expect(upcA.slice(0, 11)).toBe(upcA11);
      expect(isValidGtin(upcA)).toBe(true);
    }
  });
  it('rejects malformed input', () => {
    expect(expandUpcE('04252615')).toBeNull();
    expect(expandUpcE('24252614')).toBeNull();
    expect(expandUpcE('0425261')).toBeNull();
    expect(expandUpcE('0425261a')).toBeNull();
  });
});

describe('normalizeScannedCode', () => {
  it('keeps EAN-13 and EAN-8', () => {
    expect(normalizeScannedCode('4006381333931', 'ean_13')).toEqual({
      code: '4006381333931',
      kind: 'gtin',
      valid: true,
    });
    expect(normalizeScannedCode(' 96385074 ', 'ean_8')).toEqual({ code: '96385074', kind: 'gtin', valid: true });
  });
  it('pads UPC-A to 13 digits', () => {
    expect(normalizeScannedCode('036000291452', 'upc_a')).toEqual({
      code: '0036000291452',
      kind: 'gtin',
      valid: true,
    });
  });
  it('expands UPC-E and pads to 13 digits', () => {
    expect(normalizeScannedCode('04252614', 'upc_e')).toEqual({
      code: '0042100005264',
      kind: 'gtin',
      valid: true,
    });
    expect(normalizeScannedCode('425261', 'upc_e')).toEqual({
      code: '0042100005264',
      kind: 'gtin',
      valid: true,
    });
    expect(normalizeScannedCode('04252615', 'upc_e').valid).toBe(false);
  });
  it('drops the leading zero of GTIN-14', () => {
    expect(normalizeScannedCode('04006381333931')).toEqual({ code: '4006381333931', kind: 'gtin', valid: true });
    expect(normalizeScannedCode('10012345678902').code).toBe('10012345678902');
  });
  it('flags a wrong check digit', () => {
    expect(normalizeScannedCode('5901234123458', 'ean_13')).toEqual({
      code: '5901234123458',
      kind: 'gtin',
      valid: false,
    });
  });
  it('extracts GTIN from QR digital link', () => {
    expect(normalizeScannedCode('https://id.gs1.org/01/04006381333931', 'qr_code')).toEqual({
      code: '4006381333931',
      kind: 'gtin',
      valid: true,
    });
  });
  it('stores other QR text as-is (trimmed, capped)', () => {
    expect(normalizeScannedCode('  https://example.com/menu  ', 'qr_code')).toEqual({
      code: 'https://example.com/menu',
      kind: 'text',
      valid: true,
    });
    expect(normalizeScannedCode('x'.repeat(600), 'qr_code').code).toHaveLength(500);
    expect(normalizeScannedCode('12345', 'qr_code')).toEqual({ code: '12345', kind: 'text', valid: true });
  });
});

describe('normalizeManualCode', () => {
  it('strips spaces and dashes from digit codes', () => {
    expect(normalizeManualCode(' 4 006381 333931 ')).toEqual({ code: '4006381333931', kind: 'gtin', valid: true });
    expect(normalizeManualCode('0360-0029-1452')).toEqual({ code: '0036000291452', kind: 'gtin', valid: true });
    expect(normalizeManualCode('9638 5074').code).toBe('96385074');
  });
  it('treats other strings as text', () => {
    expect(normalizeManualCode('  domáce lečo ')).toEqual({ code: 'domáce lečo', kind: 'text', valid: true });
    expect(normalizeManualCode('12345').kind).toBe('text');
    expect(normalizeManualCode('ABC-123')).toEqual({ code: 'ABC-123', kind: 'text', valid: true });
  });
  it('recognises a pasted digital link', () => {
    expect(normalizeManualCode('https://example.com/01/5901234123457').code).toBe('5901234123457');
  });
});

describe('extractGtinFromQr', () => {
  it.each([
    ['https://id.gs1.org/01/04006381333931', '4006381333931'],
    ['https://id.gs1.org/01/04006381333931/10/ABC123?exp=260101', '4006381333931'],
    ['HTTPS://brand.example.com/products/qr/01/5901234123457', '5901234123457'],
    ['https://example.com/gtin/036000291452', '0036000291452'],
    ['http://example.com/01/96385074', '96385074'],
    ['https://example.com/01/00000096385074', '96385074'],
    ['https://example.com/01/10012345678902/21/xyz', '10012345678902'],
    ['0104006381333931', '4006381333931'],
    ['(01)04006381333931(17)261231', '4006381333931'],
    [']Q30104006381333931', '4006381333931'],
    [']C1010400638133393110ABC', '4006381333931'],
    [']d2(01)05901234123457', '5901234123457'],
  ])('%s → %s', (text, gtin) => expect(extractGtinFromQr(text)).toBe(gtin));

  it.each([
    'https://example.com/',
    'https://example.com/01/123',
    'https://example.com/01/123456789',
    'https://example.com/01/04006381333931x',
    'https://example.com/?01=04006381333931',
    'ftp://example.com/01/04006381333931',
    'javascript:alert(1)//01/04006381333931',
    'hello world',
    '01123',
    '',
  ])('returns null for %j', (text) => expect(extractGtinFromQr(text)).toBeNull());
});

describe('productIdFromCode', () => {
  const unsafe = (id: string) => id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id);

  it('uses gtin_ prefix for digit codes', () => {
    expect(productIdFromCode('4006381333931')).toBe('gtin_4006381333931');
  });
  it('base64url-encodes text codes deterministically', () => {
    const a = productIdFromCode('https://example.com/a/b?c=d');
    expect(a).toMatch(/^txt_[A-Za-z0-9_-]+$/);
    expect(a).toBe(productIdFromCode('https://example.com/a/b?c=d'));
    expect(productIdFromCode('https://example.com/a/b?c=e')).not.toBe(a);
    expect(productIdFromCode('hello')).toBe('txt_aGVsbG8');
    expect(productIdFromCode('é')).toBe('txt_w6k');
    expect(productIdFromCode('???')).toBe('txt_Pz8_');
    expect(productIdFromCode('>>>')).toBe('txt_Pj4-');
  });
  it('produces safe ids for hostile input', () => {
    for (const code of ['/', '.', '..', '__x__', '__', '../etc', 'a/b', '', ' ', '😀 lečo', '__name__']) {
      const id = productIdFromCode(code);
      expect(unsafe(id)).toBe(false);
      expect(id).toMatch(/^(gtin|txt|txh)_[A-Za-z0-9_-]*$/);
    }
  });
  it('hashes long text and stays within 400 chars', () => {
    const long = 'ž'.repeat(1000);
    const id = productIdFromCode(long);
    expect(id).toMatch(/^txh_[0-9a-f]{16}_1000$/);
    expect(id).toBe(productIdFromCode(long));
    expect(productIdFromCode(`${long}x`)).not.toBe(id);
    expect(productIdFromCode('a'.repeat(5000)).length).toBeLessThanOrEqual(400);
  });
});
