import { describe, expect, it } from 'vitest';
import { daysLabel, expiryLabel, expiryState } from './expiry';

const today = '2026-03-05';

describe('expiryState', () => {
  it('handles boundaries', () => {
    expect(expiryState(null, today, 7)).toBe('none');
    expect(expiryState('2026-03-04', today, 7)).toBe('expired');
    expect(expiryState('2025-12-31', today, 7)).toBe('expired');
    expect(expiryState('2026-03-05', today, 7)).toBe('soon');
    expect(expiryState('2026-03-06', today, 7)).toBe('soon');
    expect(expiryState('2026-03-12', today, 7)).toBe('soon');
    expect(expiryState('2026-03-13', today, 7)).toBe('ok');
  });
  it('treats today as soon even with warnDays 0', () => {
    expect(expiryState(today, today, 0)).toBe('soon');
    expect(expiryState('2026-03-06', today, 0)).toBe('ok');
  });
  it('works across month end and leap day', () => {
    expect(expiryState('2024-03-01', '2024-02-28', 1)).toBe('ok');
    expect(expiryState('2025-03-01', '2025-02-28', 1)).toBe('soon');
    expect(expiryState('2026-01-31', '2026-02-01', 7)).toBe('expired');
  });
  it('treats malformed dates as no date', () => {
    expect(expiryState('garbage', today, 7)).toBe('none');
  });
});

describe('daysLabel', () => {
  it.each([
    [0, '0 dní'],
    [1, '1 deň'],
    [2, '2 dni'],
    [3, '3 dni'],
    [4, '4 dni'],
    [5, '5 dní'],
    [21, '21 dní'],
    [22, '22 dní'],
    [100, '100 dní'],
  ])('%i → %s', (n, s) => expect(daysLabel(n)).toBe(s));
});

describe('expiryLabel', () => {
  it.each([
    [null, 'bez dátumu'],
    ['2026-03-05', 'dnes'],
    ['2026-03-06', 'zajtra'],
    ['2026-03-07', 'o 2 dni'],
    ['2026-03-08', 'o 3 dni'],
    ['2026-03-09', 'o 4 dni'],
    ['2026-03-10', 'o 5 dní'],
    ['2026-03-26', 'o 21 dní'],
    ['2026-05-19', 'o 75 dní'],
    ['2026-03-04', 'včera'],
    ['2026-03-03', 'pred 2 dňami'],
    ['2026-02-28', 'pred 5 dňami'],
  ])('%s → %s', (d, s) => expect(expiryLabel(d, today)).toBe(s));
});
