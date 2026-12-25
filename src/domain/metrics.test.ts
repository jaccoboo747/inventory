import { describe, expect, it } from 'vitest';
import { addDurationMedianMs, countExpired, discardShare, median } from './metrics';

describe('median', () => {
  it('handles odd, even and empty lists', () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it('does not mutate input', () => {
    const xs = [3, 1, 2];
    median(xs);
    expect(xs).toEqual([3, 1, 2]);
  });
});

describe('addDurationMedianMs', () => {
  it('uses only added events with a duration', () => {
    expect(
      addDurationMedianMs([
        { type: 'added', durationMs: 4000 },
        { type: 'added', durationMs: 10000 },
        { type: 'added' },
        { type: 'consumed', durationMs: 1 },
        { type: 'added', durationMs: 6000 },
      ]),
    ).toBe(6000);
    expect(addDurationMedianMs([{ type: 'added' }])).toBeNull();
  });
});

describe('discardShare', () => {
  it('computes discarded / (consumed + discarded)', () => {
    expect(discardShare([])).toBeNull();
    expect(discardShare([{ type: 'added' }, { type: 'edited' }])).toBeNull();
    expect(
      discardShare([{ type: 'consumed' }, { type: 'consumed' }, { type: 'consumed' }, { type: 'discarded' }]),
    ).toBe(0.25);
    expect(discardShare([{ type: 'discarded' }])).toBe(1);
  });
});

describe('countExpired', () => {
  it('counts active items before today', () => {
    expect(
      countExpired(
        [
          { expiresOn: '2026-03-04', status: 'active' },
          { expiresOn: '2026-03-05', status: 'active' },
          { expiresOn: '2025-12-31', status: 'active' },
          { expiresOn: '2026-03-01', status: 'consumed' },
          { expiresOn: '2026-03-01', status: 'discarded' },
          { expiresOn: null, status: 'active' },
        ],
        '2026-03-05',
      ),
    ).toBe(2);
  });
});
