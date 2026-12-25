import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OFF_ATTRIBUTION,
  OFF_RATE_LIMIT,
  OFF_TIMEOUT_MS,
  buildOffUrl,
  lookupOpenFoodFacts,
  parseOffResponse,
  resetOffRateLimit,
} from './openFoodFacts';

const EAN = '8586000000016';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fakeFetch(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () => jsonResponse(body, status));
}

function product(p: Record<string, unknown>) {
  return { status: 1, code: EAN, product: p };
}

beforeEach(() => {
  resetOffRateLimit();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('buildOffUrl', () => {
  it('matches the spec URL and encodes the code', () => {
    const url = buildOffUrl(EAN);
    expect(url).toBe(
      `https://world.openfoodfacts.org/api/v2/product/${EAN}.json` +
        '?fields=product_name,product_name_sk,brands,product_quantity,product_quantity_unit,image_front_small_url,categories_tags' +
        '&app_name=domaci-inventar&app_version=0.1.0',
    );
    expect(buildOffUrl('a/b?c')).toContain('/product/a%2Fb%3Fc.json?');
  });
});

describe('lookupOpenFoodFacts', () => {
  it('returns the Slovak name, first brand, quantity and https image', async () => {
    const fetchImpl = fakeFetch(
      product({
        product_name_sk: '  Bryndza  ',
        product_name: 'Sheep cheese',
        brands: 'Salaš, Other Brand',
        product_quantity: 125,
        product_quantity_unit: 'g',
        image_front_small_url: 'https://images.openfoodfacts.org/images/products/1.jpg',
      }),
    );
    const res = await lookupOpenFoodFacts(EAN, { fetchImpl });
    expect(res).toEqual({
      status: 'found',
      name: 'Bryndza',
      brand: 'Salaš',
      quantity: 125,
      unit: 'g',
      imageUrl: 'https://images.openfoodfacts.org/images/products/1.jpg',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(buildOffUrl(EAN));
    expect(init?.credentials).toBe('omit');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('falls back to product_name when the Slovak name is missing or blank', async () => {
    const res = await lookupOpenFoodFacts(EAN, {
      fetchImpl: fakeFetch(product({ product_name_sk: '   ', product_name: 'Kimchi' })),
    });
    expect(res).toEqual({ status: 'found', name: 'Kimchi' });
  });

  it('treats a product without any name as not found', async () => {
    const res = await lookupOpenFoodFacts(EAN, {
      fetchImpl: fakeFetch(product({ product_name: '', brands: 'X' })),
    });
    expect(res).toEqual({ status: 'not_found' });
  });

  it('maps JSON status 0 to not_found', async () => {
    const res = await lookupOpenFoodFacts(EAN, {
      fetchImpl: fakeFetch({ status: 0, status_verbose: 'product not found' }),
    });
    expect(res).toEqual({ status: 'not_found' });
  });

  it('maps HTTP 404 to not_found', async () => {
    const res = await lookupOpenFoodFacts(EAN, { fetchImpl: fakeFetch({ status: 0 }, 404) });
    expect(res).toEqual({ status: 'not_found' });
  });

  it('maps HTTP 429 to rate_limited', async () => {
    const res = await lookupOpenFoodFacts(EAN, { fetchImpl: fakeFetch({}, 429) });
    expect(res).toEqual({ status: 'error', reason: 'rate_limited' });
  });

  it('maps HTTP 5xx and invalid JSON to network errors', async () => {
    expect(await lookupOpenFoodFacts(EAN, { fetchImpl: fakeFetch({}, 503) })).toEqual({
      status: 'error',
      reason: 'network',
    });
    const badJson = vi.fn<typeof fetch>(async () => new Response('<html>', { status: 200 }));
    expect(await lookupOpenFoodFacts(EAN, { fetchImpl: badJson })).toEqual({
      status: 'error',
      reason: 'network',
    });
  });

  it('maps a rejected fetch to a network error', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await lookupOpenFoodFacts(EAN, { fetchImpl })).toEqual({ status: 'error', reason: 'network' });
  });

  it('times out after 5 s and aborts the request', async () => {
    vi.useFakeTimers();
    let seenSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          seenSignal = init?.signal ?? undefined;
          seenSignal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    const pending = lookupOpenFoodFacts(EAN, { fetchImpl });
    await vi.advanceTimersByTimeAsync(OFF_TIMEOUT_MS - 1);
    expect(seenSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ status: 'error', reason: 'timeout' });
    expect(seenSignal?.aborted).toBe(true);
  });

  it('propagates the caller abort signal', async () => {
    const outer = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    const pending = lookupOpenFoodFacts(EAN, { fetchImpl, signal: outer.signal });
    outer.abort();
    await expect(pending).resolves.toEqual({ status: 'error', reason: 'network' });
  });

  it('returns offline without fetching when the browser is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchImpl = fakeFetch(product({ product_name: 'X' }));
    expect(await lookupOpenFoodFacts(EAN, { fetchImpl })).toEqual({ status: 'error', reason: 'offline' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('limits to 15 requests per rolling minute without fetching', async () => {
    let t = 1_000_000;
    const now = () => t;
    const fetchImpl = fakeFetch(product({ product_name: 'X' }));
    for (let i = 0; i < OFF_RATE_LIMIT; i++) {
      expect((await lookupOpenFoodFacts(EAN, { fetchImpl, now })).status).toBe('found');
      t += 1000;
    }
    expect(await lookupOpenFoodFacts(EAN, { fetchImpl, now })).toEqual({
      status: 'error',
      reason: 'rate_limited',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(OFF_RATE_LIMIT);

    // The first request (at t0) leaves the 60 s window.
    t = 1_000_000 + 60_000;
    expect((await lookupOpenFoodFacts(EAN, { fetchImpl, now })).status).toBe('found');
    expect(fetchImpl).toHaveBeenCalledTimes(OFF_RATE_LIMIT + 1);
  });

  it('drops non-https image URLs', async () => {
    for (const url of [
      'http://images.openfoodfacts.org/x.jpg',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      '//images.openfoodfacts.org/x.jpg',
      42,
    ]) {
      resetOffRateLimit();
      const res = await lookupOpenFoodFacts(EAN, {
        fetchImpl: fakeFetch(product({ product_name: 'X', image_front_small_url: url })),
      });
      expect(res).toEqual({ status: 'found', name: 'X' });
    }
  });

  it('never fetches for text codes or malformed digits', async () => {
    const fetchImpl = fakeFetch(product({ product_name: 'X' }));
    for (const code of ['https://example.com/x', 'ABC123', '123', '1234567890', '', '8586000000016x']) {
      expect(await lookupOpenFoodFacts(code, { fetchImpl })).toEqual({ status: 'not_found' });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('accepts EAN-8', async () => {
    const fetchImpl = fakeFetch(product({ product_name: 'X' }));
    expect((await lookupOpenFoodFacts('96385074', { fetchImpl })).status).toBe('found');
  });
});

describe('parseOffResponse', () => {
  const parse = (p: Record<string, unknown>) => parseOffResponse(product({ product_name: 'X', ...p }));

  it('keeps only well-formed category tags', () => {
    const r = parse({ categories_tags: ['en:fats', 'en:olive-oils', 'EN:Bad', '<script>', 42, 'sk:olej'] });
    expect(r).toEqual({ status: 'found', name: 'X', categoryTags: ['en:fats', 'en:olive-oils', 'sk:olej'] });
    expect(parse({ categories_tags: 'en:fats' })).toEqual({ status: 'found', name: 'X' });
  });

  it.each([
    [500, 'g', 500, 'g'],
    ['500', 'g', 500, 'g'],
    [1.5, 'kg', 1.5, 'kg'],
    [330, 'ml', 330, 'ml'],
    [33, 'cl', 330, 'ml'],
    [5, 'dl', 500, 'ml'],
    [1, 'L', 1, 'l'],
    [0.7, 'l', 0.7, 'l'],
    [500, 'mg', 0.5, 'g'],
  ])('maps %s %s → %s %s', (q, u, quantity, unit) => {
    expect(parse({ product_quantity: q, product_quantity_unit: u })).toEqual({
      status: 'found',
      name: 'X',
      quantity,
      unit,
    });
  });

  it.each([
    [500, 'oz'],
    [0, 'g'],
    [-1, 'g'],
    ['abc', 'g'],
    [500, undefined],
    [Number.NaN, 'g'],
  ])('omits quantity for %s %s', (q, u) => {
    expect(parse({ product_quantity: q, product_quantity_unit: u })).toEqual({ status: 'found', name: 'X' });
  });

  it('rejects non-object payloads defensively', () => {
    for (const json of [null, 'x', 1, [], { status: 1 }, { status: 1, product: 'x' }, { status: '1', product: {} }]) {
      expect(parseOffResponse(json)).toEqual({ status: 'not_found' });
    }
  });

  it('ignores non-string names and brands and caps lengths', () => {
    expect(parse({ product_name_sk: 42, brands: ['a'] })).toEqual({ status: 'found', name: 'X' });
    const long = parse({ product_name: 'n'.repeat(500), brands: 'b'.repeat(500) });
    expect(long.status === 'found' && long.name.length).toBe(200);
    expect(long.status === 'found' && long.brand?.length).toBe(200);
  });

  it('strips control characters and collapses whitespace', () => {
    expect(parse({ product_name: 'Kys\u0000lá\n  kapusta\u202e' })).toEqual({
      status: 'found',
      name: 'Kys lá kapusta',
    });
  });

  it('skips empty brand entries', () => {
    expect(parse({ brands: ' , Hamé ,x' })).toEqual({ status: 'found', name: 'X', brand: 'Hamé' });
  });
});

describe('OFF_ATTRIBUTION', () => {
  it('mentions the source and ODbL', () => {
    expect(OFF_ATTRIBUTION).toBe('Údaje o produktoch: Open Food Facts (openfoodfacts.org), licencia ODbL.');
  });
});
