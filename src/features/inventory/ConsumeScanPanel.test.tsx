import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Item, Location, Product } from '../../domain/types';
import { ConsumeScanPanel } from './ConsumeScanPanel';

const yogurt: Product = { id: 'p1', name: 'Jogurt', categoryId: 'c', defaultUnit: 'g', defaultQuantity: 150, source: 'off' };
const locations = new Map<string, Location>([
  ['l1', { id: 'l1', name: 'Chladnička', order: 0 }],
  ['l2', { id: 'l2', name: 'Špajza', order: 1 }],
]);
const item = (id: string, over: Partial<Item>): Item => ({
  id,
  productId: 'p1',
  quantity: 150,
  initialQuantity: 150,
  unit: 'g',
  locationId: 'l1',
  opened: false,
  addedOn: '2026-12-01',
  expiresOn: null,
  status: 'active',
  updatedAt: 1,
  ...over,
});

function setup(items: Item[]) {
  const onConsume = vi.fn();
  const onDiscard = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConsumeScanPanel
      product={yogurt}
      items={items}
      locationsById={locations}
      today="2026-12-25"
      onConsume={onConsume}
      onDiscard={onDiscard}
      onCancel={onCancel}
    />,
  );
  return { onConsume, onDiscard, onCancel, user: userEvent.setup() };
}

describe('ConsumeScanPanel', () => {
  it('preselects the package to use first and consumes it whole', async () => {
    const { user, onConsume } = setup([
      item('late', { expiresOn: '2027-01-10' }),
      item('soon', { expiresOn: '2026-12-27', locationId: 'l2' }),
    ]);
    const chips = screen.getByRole('group', { name: /Ktoré balenie/ });
    expect(within(chips).getByRole('button', { name: /Špajza · o 2 dni/ })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /Spotrebované celé/ }));
    expect(onConsume).toHaveBeenCalledWith(expect.objectContaining({ id: 'soon' }), 150);
  });

  it('lets the user pick another package and a part of it', async () => {
    const { user, onConsume } = setup([
      item('a', { expiresOn: '2026-12-27' }),
      item('b', { expiresOn: '2027-01-10', locationId: 'l2' }),
    ]);
    await user.click(screen.getByRole('button', { name: /Špajza/ }));
    await user.click(screen.getByRole('button', { name: /Polovicu/ }));
    expect(onConsume).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }), 75);
  });

  it('shows a single package without a picker and offers discard and scan next', async () => {
    const { user, onDiscard, onCancel } = setup([item('only', { opened: true, quantity: 100 })]);
    expect(screen.queryByRole('group', { name: /Ktoré balenie/ })).toBeNull();
    expect(screen.getByText(/Chladnička · bez dátumu · 100 g · otvorené/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Vyhodiť' }));
    expect(onDiscard).toHaveBeenCalledWith(expect.objectContaining({ id: 'only' }));
    await user.click(screen.getByRole('button', { name: 'Skenovať ďalší' }));
    expect(onCancel).toHaveBeenCalled();
  });
});
