import type { IsoDate } from './types';

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function toIso(year: number, month1: number, day: number): IsoDate {
  return `${pad4(year)}-${pad2(month1)}-${pad2(day)}`;
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

function isValidYmd(year: number, month1: number, day: number): boolean {
  return (
    Number.isInteger(year) &&
    Number.isInteger(month1) &&
    Number.isInteger(day) &&
    month1 >= 1 &&
    month1 <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month1)
  );
}

/** Parses a strict ISO date into parts; throws on invalid input. */
function parts(iso: IsoDate): [number, number, number] {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!isValidYmd(y, mo, d)) throw new Error(`Invalid ISO date: ${iso}`);
  return [y, mo, d];
}

function fromUtcMs(ms: number): IsoDate {
  const d = new Date(ms);
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function utcMs(iso: IsoDate): number {
  const [y, m, d] = parts(iso);
  // Date.UTC maps years 0–99 to 1900+; setUTCFullYear avoids that quirk.
  const date = new Date(Date.UTC(2000, m - 1, d));
  date.setUTCFullYear(y);
  return date.getTime();
}

/** Today's local calendar date as 'YYYY-MM-DD' (not UTC). */
export function todayIso(now: Date = new Date()): IsoDate {
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Strict check: 'YYYY-MM-DD' and an existing calendar date. */
export function isIsoDate(s: string): boolean {
  const m = ISO_RE.exec(s);
  if (!m) return false;
  return isValidYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function addDays(iso: IsoDate, n: number): IsoDate {
  return fromUtcMs(utcMs(iso) + Math.trunc(n) * 86_400_000);
}

/** Adds calendar months; clamps the day to the end of the target month. */
export function addMonths(iso: IsoDate, n: number): IsoDate {
  const [y, m, d] = parts(iso);
  const total = y * 12 + (m - 1) + Math.trunc(n);
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12 + 1;
  return toIso(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function lastDayOfMonth(year: number, month1: number): IsoDate {
  return toIso(year, month1, daysInMonth(year, month1));
}

/** Integer number of calendar days from `fromIso` to `toIso` (negative if before). */
export function daysBetween(fromIso: IsoDate, toIso: IsoDate): number {
  return Math.round((utcMs(toIso) - utcMs(fromIso)) / 86_400_000);
}

/** '2026-03-05' → '05.03.2026' */
export function formatDateSk(iso: IsoDate): string {
  const [y, m, d] = parts(iso);
  return `${pad2(d)}.${pad2(m)}.${pad4(y)}`;
}

const MIN_YEAR = 2000;
const MAX_YEAR = 2099;

const DMY_RE = /^(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2}|\d{4})$/;
const MY_RE = /^(\d{1,2})\s*[./-]\s*(\d{4})$/;

/**
 * Parses user-typed dates: 'DD.MM.RRRR', 'D.M.RRRR', 'DD.MM.RR', 'MM.RRRR'
 * (→ last day of month) and ISO 'YYYY-MM-DD'. Returns null if invalid.
 */
export function parseUserDate(input: string): IsoDate | null {
  const s = input.trim();
  if (s === '') return null;

  const iso = ISO_RE.exec(s);
  if (iso) {
    const y = Number(iso[1]);
    if (y < MIN_YEAR || y > MAX_YEAR) return null;
    return isIsoDate(s) ? s : null;
  }

  const dmy = DMY_RE.exec(s);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const yRaw = dmy[3] ?? '';
    const y = yRaw.length === 2 ? 2000 + Number(yRaw) : Number(yRaw);
    if (y < MIN_YEAR || y > MAX_YEAR) return null;
    if (!isValidYmd(y, m, d)) return null;
    return toIso(y, m, d);
  }

  const my = MY_RE.exec(s);
  if (my) {
    const m = Number(my[1]);
    const y = Number(my[2]);
    if (y < MIN_YEAR || y > MAX_YEAR) return null;
    if (m < 1 || m > 12) return null;
    return lastDayOfMonth(y, m);
  }

  return null;
}
