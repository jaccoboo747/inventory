import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { FiltersSheet, type FilterState } from './FiltersSheet';

const categories = [
  { id: 'c1', name: 'Zelenina', order: 0 },
  { id: 'c2', name: 'Mäso', order: 1 },
];
const locations = [
  { id: 'l1', name: 'Chladnička', order: 0 },
  { id: 'l2', name: 'Mraznička', order: 1 },
];

function Harness({ onState }: { onState: (s: FilterState) => void }) {
  const [v, setV] = useState<FilterState>({ categoryIds: [], locationIds: [], sort: 'expiry' });
  return (
    <FiltersSheet
      open
      onClose={() => undefined}
      value={v}
      onChange={(n) => {
        setV(n);
        onState(n);
      }}
      categories={categories}
      locations={locations}
      counts={{ category: new Map([['c1', 3]]), location: new Map() }}
    />
  );
}

describe('FiltersSheet', () => {
  it('combines category and location filters and sorting', async () => {
    const user = userEvent.setup();
    let state: FilterState | undefined;
    render(<Harness onState={(s) => (state = s)} />);

    await user.click(screen.getByRole('button', { name: 'Zelenina 3' }));
    await user.click(screen.getByRole('button', { name: 'Mraznička' }));
    await user.click(screen.getByRole('radio', { name: 'Názov' }));
    expect(state).toEqual({ categoryIds: ['c1'], locationIds: ['l2'], sort: 'name' });
    expect(screen.getByRole('button', { name: 'Zelenina 3' })).toHaveAttribute('aria-pressed', 'true');

    // toggling off
    await user.click(screen.getByRole('button', { name: 'Zelenina 3' }));
    expect(state?.categoryIds).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Zrušiť filtre' }));
    expect(state).toEqual({ categoryIds: [], locationIds: [], sort: 'name' });
  });
});
