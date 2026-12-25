// Read-only Open Food Facts lookup. The response is untrusted input: every field is
// type-checked, trimmed and length-capped. This function never throws.
import type { Unit } from '../../domain/types';

export type OffResult =
  | {
      status: 'found';
      name: string;
      brand?: string;
      quantity?: number;
      unit?: Unit;
      imageUrl?: string;
      /** OFF taxonomy ids like "en:olive-oils", general to specific. */
      categoryTags?: string[];
    }
  | { status: 'not_found' }
  | { status: 'error'; reason: 'offline' | 'timeout' | 'rate_limited' | 'network' };

export interface OffLookupOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export const OFF_ATTRIBUTION = 'Údaje o produktoch: Open Food Facts (openfoodfacts.org), licencia ODbL.';

const API_BASE = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS =
  'product_name,product_name_sk,brands,product_quantity,product_quantity_unit,image_front_small_url,categories_tags';
const APP_NAME = 'domaci-inventar';
const APP_VERSION: string =
  typeof import.meta.env.VITE_APP_VERSION === 'string' && import.meta.env.VITE_APP_VERSION !== ''
    ? import.meta.env.VITE_APP_VERSION
    : '0.1.0';

export const OFF_TIMEOUT_MS = 5000;
/** OFF allows 15 product reads per minute per IP; we stay within it on the client. */
export const OFF_RATE_LIMIT = 15;
export const OFF_RATE_WINDOW_MS = 60_000;

const MAX_NAME = 200;
const MAX_BRAND = 200;
const MAX_URL = 2048;
const MAX_TAGS = 60;
const TAG_RE = /^[a-z]{2,3}:[a-z0-9-]{1,80}$/;

/** GTIN-8 / UPC-A / EAN-13 / GTIN-14 digits only. */
const GTIN_RE = /^(?:\d{8}|\d{12,14})$/;

let requestTimes: number[] = [];

/** Test helper: clears the client-side rate limiter. */
export function resetOffRateLimit(): void {
  requestTimes = [];
}

export function buildOffUrl(code: string): string {
  const params = new URLSearchParams({
    fields: FIELDS,
    app_name: APP_NAME,
    app_version: APP_VERSION,
  });
  // URLSearchParams encodes ',' as %2C, which OFF accepts; keep the spec's literal commas.
  return `${API_BASE}${encodeURIComponent(code)}.json?${params.toString().replace(/%2C/g, ',')}`;
}

function takeRateSlot(now: number): boolean {
  requestTimes = requestTimes.filter((t) => now - t < OFF_RATE_WINDOW_MS && t <= now);
  if (requestTimes.length >= OFF_RATE_LIMIT) return false;
  requestTimes.push(now);
  return true;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g;

function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
  if (s === '') return undefined;
  return Array.from(s).slice(0, max).join('').trim();
}

function firstBrand(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  for (const part of v.split(',')) {
    const brand = cleanText(part, MAX_BRAND);
    if (brand) return brand;
  }
  return undefined;
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && /^\s*\d+(?:[.,]\d+)?\s*$/.test(v)) {
    return Number(v.trim().replace(',', '.'));
  }
  return undefined;
}

const UNIT_MAP: Record<string, { unit: Unit; factor: number }> = {
  g: { unit: 'g', factor: 1 },
  gr: { unit: 'g', factor: 1 },
  kg: { unit: 'kg', factor: 1 },
  mg: { unit: 'g', factor: 0.001 },
  ml: { unit: 'ml', factor: 1 },
  cl: { unit: 'ml', factor: 10 },
  dl: { unit: 'ml', factor: 100 },
  l: { unit: 'l', factor: 1 },
};

/** Rounds to 3 decimals to avoid float noise like 330.00000000000006. */
function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function mapQuantity(rawQty: unknown, rawUnit: unknown): { quantity: number; unit: Unit } | undefined {
  const qty = toNumber(rawQty);
  if (qty === undefined || qty <= 0 || qty > 1_000_000) return undefined;
  if (typeof rawUnit !== 'string') return undefined;
  const mapping = UNIT_MAP[rawUnit.trim().toLowerCase()];
  if (!mapping) return undefined;
  const quantity = round3(qty * mapping.factor);
  return quantity > 0 ? { quantity, unit: mapping.unit } : undefined;
}

function categoryTags(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const tags = v.filter((t): t is string => typeof t === 'string' && TAG_RE.test(t)).slice(0, MAX_TAGS);
  return tags.length > 0 ? tags : undefined;
}

export const OFF_IMAGE_HOSTS = ['images.openfoodfacts.org', 'static.openfoodfacts.org'];

function safeImageUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (!s.startsWith('https://') || s.length > MAX_URL) return undefined;
  try {
    const url = new URL(s);
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return undefined;
    // Only Open Food Facts image hosts (also enforced by firestore.rules and the CSP).
    if (!OFF_IMAGE_HOSTS.includes(url.hostname)) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

/** Parses an OFF v2 product response. Exported for tests. */
export function parseOffResponse(json: unknown): OffResult {
  if (!isRecord(json) || json.status !== 1 || !isRecord(json.product)) return { status: 'not_found' };
  const p = json.product;
  const name = cleanText(p.product_name_sk, MAX_NAME) ?? cleanText(p.product_name, MAX_NAME);
  if (!name) return { status: 'not_found' };

  const result: Extract<OffResult, { status: 'found' }> = { status: 'found', name };
  const brand = firstBrand(p.brands);
  if (brand) result.brand = brand;
  const qty = mapQuantity(p.product_quantity, p.product_quantity_unit);
  if (qty) {
    result.quantity = qty.quantity;
    result.unit = qty.unit;
  }
  const imageUrl = safeImageUrl(p.image_front_small_url);
  if (imageUrl) result.imageUrl = imageUrl;
  const tags = categoryTags(p.categories_tags);
  if (tags) result.categoryTags = tags;
  return result;
}

export async function lookupOpenFoodFacts(code: string, opts: OffLookupOptions = {}): Promise<OffResult> {
  const trimmed = code.trim();
  // Text codes (QR content) are never sent anywhere.
  if (!GTIN_RE.test(trimmed)) return { status: 'not_found' };
  if (isOffline()) return { status: 'error', reason: 'offline' };
  if (opts.signal?.aborted) return { status: 'error', reason: 'network' };

  const now = opts.now ?? Date.now;
  if (!takeRateSlot(now())) return { status: 'error', reason: 'rate_limited' };

  const fetchImpl = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  if (!fetchImpl) return { status: 'error', reason: 'network' };

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, OFF_TIMEOUT_MS);
  const onOuterAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    const res = await fetchImpl(buildOffUrl(trimmed), {
      method: 'GET',
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 429) return { status: 'error', reason: 'rate_limited' };
    if (res.status === 404) return { status: 'not_found' };
    if (!res.ok) return { status: 'error', reason: 'network' };
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      if (timedOut) return { status: 'error', reason: 'timeout' };
      return { status: 'error', reason: 'network' };
    }
    return parseOffResponse(json);
  } catch {
    if (timedOut) return { status: 'error', reason: 'timeout' };
    if (isOffline()) return { status: 'error', reason: 'offline' };
    return { status: 'error', reason: 'network' };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onOuterAbort);
  }
}
