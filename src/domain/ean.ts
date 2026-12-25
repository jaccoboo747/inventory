// Barcode / QR code normalisation. Pure string handling: nothing here ever
// fetches or opens a URL.

const DIGITS_RE = /^\d+$/;
const GTIN_LENGTHS = new Set([8, 12, 13, 14]);
const MAX_TEXT_CODE = 500;

export interface NormalizedCode {
  code: string;
  kind: 'gtin' | 'text';
  valid: boolean;
}

function isDigits(s: string): boolean {
  return DIGITS_RE.test(s);
}

/** Mod-10 check digit for the given body (all digits except the check digit). */
function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    // Weight 3 for the digit right before the check digit, then alternating.
    const digit = body.charCodeAt(body.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** GTIN-8/12/13/14 with a valid mod-10 check digit. */
export function isValidGtin(digits: string): boolean {
  if (!isDigits(digits) || !GTIN_LENGTHS.has(digits.length)) return false;
  const body = digits.slice(0, -1);
  return gtinCheckDigit(body) === Number(digits[digits.length - 1]);
}

/** Expands the 6 data digits of UPC-E into the 10 manufacturer+product digits of UPC-A. */
function expandUpcEData(d: string): string {
  const [d1, d2, d3, d4, d5, d6] = d.split('') as [string, string, string, string, string, string];
  switch (d6) {
    case '0':
    case '1':
    case '2':
      return `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
    case '3':
      return `${d1}${d2}${d3}00000${d4}${d5}`;
    case '4':
      return `${d1}${d2}${d3}${d4}00000${d5}`;
    default:
      return `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  }
}

/** 8-digit UPC-E (number system 0/1) → 12-digit UPC-A; null if malformed or bad check digit. */
export function expandUpcE(upcE: string): string | null {
  if (upcE.length !== 8 || !isDigits(upcE)) return null;
  const ns = upcE[0];
  if (ns !== '0' && ns !== '1') return null;
  const body = `${ns}${expandUpcEData(upcE.slice(1, 7))}`;
  const check = gtinCheckDigit(body);
  if (String(check) !== upcE[7]) return null;
  return `${body}${check}`;
}

/**
 * Canonical storage form: EAN-8 stays 8, UPC-A is padded to 13,
 * GTIN-14 with a leading 0 becomes 13 (6 leading zeros → EAN-8).
 */
function canonicalGtin(digits: string): string | null {
  switch (digits.length) {
    case 8:
    case 13:
      return digits;
    case 12:
      return `0${digits}`;
    case 14:
      if (digits.startsWith('000000')) return digits.slice(6);
      if (digits.startsWith('0')) return digits.slice(1);
      return digits;
    default:
      return null;
  }
}

function gtinResult(digits: string): NormalizedCode | null {
  const code = canonicalGtin(digits);
  if (code === null) return null;
  return { code, kind: 'gtin', valid: isValidGtin(code) };
}

function textResult(text: string): NormalizedCode {
  return { code: text.slice(0, MAX_TEXT_CODE), kind: 'text', valid: true };
}

const SYMBOLOGY_PREFIX_RE = /^\](?:Q3|C1|d2)/;
const ELEMENT_STRING_RE = /^(?:\(01\)|01)(\d{14})/;
const DIGITAL_LINK_RE = /\/(?:01|gtin)\/(\d{8,14})(?=\/|$)/;

/** Extracts a GTIN from GS1 Digital Link URLs or GS1 element strings. Never fetches anything. */
export function extractGtinFromQr(text: string): string | null {
  const s = text.trim().replace(SYMBOLOGY_PREFIX_RE, '');

  const element = ELEMENT_STRING_RE.exec(s);
  if (element?.[1]) return canonicalGtin(element[1]);

  if (!/^https?:\/\//i.test(s)) return null;
  let path: string;
  try {
    // URL parsing is purely syntactic; no network access.
    path = new URL(s).pathname;
  } catch {
    return null;
  }
  const link = DIGITAL_LINK_RE.exec(path);
  if (!link?.[1]) return null;
  const digits = link[1];
  // Digital Link allows GTIN-8/12/13/14 only (9–11 digits would be ambiguous).
  if (!GTIN_LENGTHS.has(digits.length)) return null;
  return canonicalGtin(digits);
}

function fromQrOrText(text: string): NormalizedCode {
  const gtin = extractGtinFromQr(text);
  if (gtin !== null) return { code: gtin, kind: 'gtin', valid: isValidGtin(gtin) };
  return textResult(text);
}

/** Normalises a code returned by BarcodeDetector (format: 'ean_13', 'upc_e', 'qr_code', ...). */
export function normalizeScannedCode(raw: string, format?: string): NormalizedCode {
  const s = raw.trim();
  if (format === 'qr_code' || !isDigits(s)) return fromQrOrText(s);

  if (format === 'upc_e') {
    // Some decoders omit the number system and check digit.
    const eight = s.length === 6 ? upcEWithCheck(`0${s}`) : s;
    const upcA = eight === null ? null : expandUpcE(eight);
    if (upcA !== null) return { code: `0${upcA}`, kind: 'gtin', valid: true };
    return { code: s, kind: 'gtin', valid: false };
  }

  const res = gtinResult(s);
  if (res !== null) return res;
  // Unexpected length from a barcode reader: keep it, flag as invalid.
  if (format !== undefined) return { code: s, kind: 'gtin', valid: false };
  return textResult(s);
}

/** Appends the check digit to 7 UPC-E digits (number system + 6 data digits). */
function upcEWithCheck(seven: string): string | null {
  const ns = seven[0];
  if (ns !== '0' && ns !== '1') return null;
  const body = `${ns}${expandUpcEData(seven.slice(1))}`;
  return `${seven}${gtinCheckDigit(body)}`;
}

/** Normalises a manually typed code; spaces and dashes inside digit codes are ignored. */
export function normalizeManualCode(input: string): NormalizedCode {
  const s = input.trim();
  const compact = s.replace(/[\s-]+/g, '');
  if (compact !== '' && isDigits(compact)) {
    const res = gtinResult(compact);
    if (res !== null) return res;
  }
  return fromQrOrText(s);
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    const n = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);
    out += B64URL[(n >> 18) & 63];
    out += B64URL[(n >> 12) & 63];
    if (b1 !== undefined) out += B64URL[(n >> 6) & 63];
    if (b2 !== undefined) out += B64URL[n & 63];
  }
  return out;
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

function fnv1a64Hex(bytes: Uint8Array): string {
  let h = FNV_OFFSET;
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * FNV_PRIME) & MASK_64;
  }
  return h.toString(16).padStart(16, '0');
}

const MAX_ID_LENGTH = 400;

/**
 * Deterministic Firestore-safe document id for a product code:
 * 'gtin_<digits>', 'txt_<base64url>' or 'txh_<fnv1a64>_<length>' for long texts.
 * Never contains '/', is never '.'/'..' and never matches /^__.*__$/.
 */
export function productIdFromCode(code: string): string {
  if (code !== '' && isDigits(code) && code.length <= MAX_ID_LENGTH - 5) return `gtin_${code}`;
  const bytes = new TextEncoder().encode(code);
  const id = `txt_${base64url(bytes)}`;
  if (id.length <= MAX_ID_LENGTH) return id;
  return `txh_${fnv1a64Hex(bytes)}_${code.length}`;
}
