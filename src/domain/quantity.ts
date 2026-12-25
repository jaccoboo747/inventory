import type { Unit } from './types';

/** Rounds to 3 decimals, removing float noise (0.1 + 0.2 → 0.3). Never returns -0. */
export function roundQty(n: number): number {
  if (!Number.isFinite(n)) return n;
  // toPrecision(15) strips binary noise (1.0005 * 1000 = 1000.4999999999999).
  const scaled = Number((n * 1000).toPrecision(15));
  const r = (Math.sign(scaled) * Math.round(Math.abs(scaled))) / 1000;
  return r === 0 ? 0 : r;
}

export interface ConsumptionResult {
  quantity: number;
  consumedAmount: number;
  status: 'active' | 'consumed';
}

/** Consumes `amount` (clamped to [0, current]); quantity never drops below 0. */
export function applyConsumption(current: number, amount: number): ConsumptionResult {
  const cur = Math.max(0, roundQty(Number.isFinite(current) ? current : 0));
  const amt = Number.isFinite(amount) ? roundQty(amount) : 0;
  const consumedAmount = Math.min(Math.max(amt, 0), cur);
  const quantity = Math.max(0, roundQty(cur - consumedAmount));
  return { quantity, consumedAmount, status: quantity === 0 ? 'consumed' : 'active' };
}

/** Preset amounts for the consume dialog. */
export function quickAmounts(
  quantity: number,
  unit: Unit,
): { all: number; half: number; one: number | null } {
  const all = roundQty(quantity);
  return {
    all,
    half: roundQty(quantity / 2),
    one: (unit === 'ks' || unit === 'bal') && all >= 1 ? 1 : null,
  };
}

const QTY_RE = /^\d+(?:[.,]\d+)?$|^[.,]\d+$/;

/** Parses '1,5', '1.5', ' 2 '. Positive finite numbers only. */
export function parseQuantity(input: string): number | null {
  const s = input.trim().replace(/\s+/g, '');
  if (!QTY_RE.test(s)) return null;
  const n = roundQty(Number(s.replace(',', '.')));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/** Slovak decimal comma, max 3 decimals, no trailing zeros: '1,5', '400'. */
export function formatNumber(n: number): string {
  const r = roundQty(n);
  if (!Number.isFinite(r)) return String(r);
  const s = Math.abs(r) < 1e21 ? r.toFixed(3).replace(/\.?0+$/, '') : String(r);
  return s.replace('.', ',');
}

/** '400 ml', '1,5 kg', '3 ks' */
export function formatQuantity(q: number, unit: Unit): string {
  return `${formatNumber(q)} ${unit}`;
}
