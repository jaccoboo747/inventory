import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  daysBetween,
  formatDateSk,
  isIsoDate,
  lastDayOfMonth,
  parseUserDate,
  todayIso,
} from './dates';

describe('todayIso', () => {
  it('uses the local calendar date', () => {
    expect(todayIso(new Date(2026, 2, 5, 0, 5))).toBe('2026-03-05');
    expect(todayIso(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
  it('defaults to now', () => {
    expect(isIsoDate(todayIso())).toBe(true);
  });
});

describe('isIsoDate', () => {
  it.each([
    ['2024-02-29', true],
    ['2025-02-29', false],
    ['2025-02-28', true],
    ['2025-13-01', false],
    ['2025-00-10', false],
    ['2025-04-31', false],
    ['2025-4-1', false],
    ['05.03.2026', false],
    ['', false],
  ])('%s → %s', (s, ok) => expect(isIsoDate(s)).toBe(ok));
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2025-01-31', 1)).toBe('2025-02-01');
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2026-03-05', 7)).toBe('2026-03-12');
  });
  it('is DST-safe', () => {
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
  });
});

describe('addMonths', () => {
  it('clamps to end of month', () => {
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2025-03-31', 1)).toBe('2025-04-30');
  });
  it('handles year rollover and negatives', () => {
    expect(addMonths('2025-08-15', 6)).toBe('2026-02-15');
    expect(addMonths('2025-12-31', 2)).toBe('2026-02-28');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
  });
});

describe('lastDayOfMonth', () => {
  it('knows leap years', () => {
    expect(lastDayOfMonth(2024, 2)).toBe('2024-02-29');
    expect(lastDayOfMonth(2025, 2)).toBe('2025-02-28');
    expect(lastDayOfMonth(2000, 2)).toBe('2000-02-29');
    expect(lastDayOfMonth(2100, 2)).toBe('2100-02-28');
    expect(lastDayOfMonth(2025, 4)).toBe('2025-04-30');
    expect(lastDayOfMonth(2025, 12)).toBe('2025-12-31');
  });
});

describe('daysBetween', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-03-05', '2026-03-05')).toBe(0);
    expect(daysBetween('2026-03-05', '2026-03-06')).toBe(1);
    expect(daysBetween('2026-03-05', '2026-03-04')).toBe(-1);
    expect(daysBetween('2024-02-01', '2024-03-01')).toBe(29);
    expect(daysBetween('2025-02-01', '2025-03-01')).toBe(28);
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
  });
  it('is DST-safe', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });
});

describe('formatDateSk', () => {
  it('pads day and month', () => {
    expect(formatDateSk('2026-03-05')).toBe('05.03.2026');
    expect(formatDateSk('2026-12-31')).toBe('31.12.2026');
  });
});

describe('parseUserDate', () => {
  it.each([
    ['05.03.2026', '2026-03-05'],
    ['5.3.2026', '2026-03-05'],
    ['5. 3. 2026', '2026-03-05'],
    ['  05.03.2026  ', '2026-03-05'],
    ['05/03/2026', '2026-03-05'],
    ['05-03-2026', '2026-03-05'],
    ['05.03.26', '2026-03-05'],
    ['29.02.2024', '2024-02-29'],
    ['31.12.2099', '2099-12-31'],
    ['2026-03-05', '2026-03-05'],
  ])('DD.MM.RRRR form %s → %s', (input, out) => expect(parseUserDate(input)).toBe(out));

  it.each([
    ['03.2026', '2026-03-31'],
    ['3.2026', '2026-03-31'],
    ['03/2026', '2026-03-31'],
    ['02.2024', '2024-02-29'],
    ['02.2025', '2025-02-28'],
    ['4.2025', '2025-04-30'],
    ['12.2025', '2025-12-31'],
  ])('MM.RRRR form %s → last day %s', (input, out) => expect(parseUserDate(input)).toBe(out));

  it.each([
    '',
    '   ',
    '31.02.2025',
    '29.02.2025',
    '30.02.2024',
    '31.04.2025',
    '00.03.2026',
    '05.00.2026',
    '05.13.2026',
    '13.2026',
    '0.2026',
    '05.03.1999',
    '05.03.2100',
    '1999-12-31',
    '2025-02-29',
    '05.03.026',
    'zajtra',
    '5.3',
    '05.03.2026x',
  ])('rejects %j', (input) => expect(parseUserDate(input)).toBeNull());
});
