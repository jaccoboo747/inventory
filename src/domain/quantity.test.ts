import { describe, expect, it } from 'vitest';
import {
  applyConsumption,
  formatNumber,
  formatQuantity,
  parseQuantity,
  quickAmounts,
  roundQty,
} from './quantity';

describe('roundQty', () => {
  it('removes float noise', () => {
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
    expect(roundQty(1 - 0.9)).toBe(0.1);
    expect(roundQty(1.0005)).toBe(1.001);
    expect(roundQty(2.34567)).toBe(2.346);
    expect(roundQty(400)).toBe(400);
  });
  it('never returns -0', () => {
    expect(Object.is(roundQty(-0), 0)).toBe(true);
    expect(Object.is(roundQty(-0.0001), 0)).toBe(true);
  });
});

describe('applyConsumption', () => {
  it('subtracts a partial amount', () => {
    expect(applyConsumption(400, 150)).toEqual({ quantity: 250, consumedAmount: 150, status: 'active' });
  });
  it('never goes below zero and marks consumed at zero', () => {
    expect(applyConsumption(2, 5)).toEqual({ quantity: 0, consumedAmount: 2, status: 'consumed' });
    expect(applyConsumption(2, 2)).toEqual({ quantity: 0, consumedAmount: 2, status: 'consumed' });
  });
  it('clamps negative or invalid amounts to zero', () => {
    expect(applyConsumption(2, -1)).toEqual({ quantity: 2, consumedAmount: 0, status: 'active' });
    expect(applyConsumption(2, Number.NaN)).toEqual({ quantity: 2, consumedAmount: 0, status: 'active' });
  });
  it('handles decimals exactly when chained', () => {
    const a = applyConsumption(1, 0.3);
    expect(a).toEqual({ quantity: 0.7, consumedAmount: 0.3, status: 'active' });
    const b = applyConsumption(a.quantity, 0.7);
    expect(b).toEqual({ quantity: 0, consumedAmount: 0.7, status: 'consumed' });

    let q = 1;
    for (let i = 0; i < 10; i++) q = applyConsumption(q, 0.1).quantity;
    expect(q).toBe(0);
    expect(applyConsumption(0.3, 0.1 + 0.2).status).toBe('consumed');
  });
});

describe('quickAmounts', () => {
  it('offers all, half and one piece', () => {
    expect(quickAmounts(3, 'ks')).toEqual({ all: 3, half: 1.5, one: 1 });
    expect(quickAmounts(2, 'bal')).toEqual({ all: 2, half: 1, one: 1 });
    expect(quickAmounts(0.5, 'ks')).toEqual({ all: 0.5, half: 0.25, one: null });
    expect(quickAmounts(400, 'ml')).toEqual({ all: 400, half: 200, one: null });
    expect(quickAmounts(0.333, 'kg').half).toBe(0.167);
  });
});

describe('parseQuantity', () => {
  it.each([
    ['1,5', 1.5],
    ['1.5', 1.5],
    [' 2 ', 2],
    ['400', 400],
    ['0,25', 0.25],
    [',5', 0.5],
    ['0.1234', 0.123],
  ])('%j → %d', (s, n) => expect(parseQuantity(s)).toBe(n));
  it.each(['', ' ', '0', '0,0', '-1', 'abc', '1,2,3', '1e3', 'Infinity', 'NaN', '1.', '0x10', '0,0001'])(
    'rejects %j',
    (s) => expect(parseQuantity(s)).toBeNull(),
  );
});

describe('formatNumber / formatQuantity', () => {
  it('uses Slovak decimal comma without trailing zeros', () => {
    expect(formatNumber(1.5)).toBe('1,5');
    expect(formatNumber(400)).toBe('400');
    expect(formatNumber(0.1 + 0.2)).toBe('0,3');
    expect(formatNumber(1.23456)).toBe('1,235');
    expect(formatNumber(10)).toBe('10');
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(-0)).toBe('0');
  });
  it('appends the unit', () => {
    expect(formatQuantity(400, 'ml')).toBe('400 ml');
    expect(formatQuantity(1.5, 'kg')).toBe('1,5 kg');
    expect(formatQuantity(3, 'ks')).toBe('3 ks');
  });
});
