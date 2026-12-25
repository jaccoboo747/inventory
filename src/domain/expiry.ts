import { daysBetween, isIsoDate } from './dates';
import type { ExpiryState, IsoDate } from './types';

/**
 * 'expired' before today, 'soon' within warnDays (today included),
 * 'ok' later, 'none' without a date.
 */
export function expiryState(
  expiresOn: IsoDate | null,
  today: IsoDate,
  warnDays: number,
): ExpiryState {
  // Malformed stored dates are treated as "no date" rather than crashing the list.
  if (expiresOn === null || !isIsoDate(expiresOn)) return 'none';
  const left = daysBetween(today, expiresOn);
  if (left < 0) return 'expired';
  if (left <= warnDays) return 'soon';
  return 'ok';
}

/** Slovak plural form selector: 1 / 2–4 / 0, 5+ (and non-integers). */
function pluralSk(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n);
  if (abs === 1) return one;
  if (Number.isInteger(abs) && abs >= 2 && abs <= 4) return few;
  return many;
}

/** '1 deň' / '2 dni' / '5 dní' */
export function daysLabel(n: number): string {
  return `${n} ${pluralSk(n, 'deň', 'dni', 'dní')}`;
}

/** Short Slovak relative label shown next to the colour badge. */
export function expiryLabel(expiresOn: IsoDate | null, today: IsoDate): string {
  if (expiresOn === null || !isIsoDate(expiresOn)) return 'bez dátumu';
  const left = daysBetween(today, expiresOn);
  if (left === 0) return 'dnes';
  if (left === 1) return 'zajtra';
  if (left === -1) return 'včera';
  if (left > 1) return `o ${daysLabel(left)}`;
  // Instrumental after "pred": 2+ → "dňami".
  return `pred ${-left} dňami`;
}
