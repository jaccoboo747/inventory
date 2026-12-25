import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreContext, type Store } from '../../app/store-context';
import type { Item, Product } from '../../domain/types';
import { ToastContext } from '../../ui/toast-context';

const updateGroup = vi.fn();
const saveProduct = vi.fn();
vi.mock('../../data/repo', () => ({
  updateGroup: (...a: unknown[]) => updateGroup(...a),
  saveProduct: (...a: unknown[]) => saveProduct(...a),
}));

const { EditItemPage } = await import('./EditItemPage');

const yeast: Product = { id: 'p1', name: 'Droždie', categoryId: 'c1', defaultUnit: 'ks', defaultQuantity: 1, source: 'manual' };
const pkg = (id: string, over: Partial<Item> = {}): Item => ({
  id,
  productId: 'p1',
  quantity: 1,
  initialQuantity: 1,
  unit: 'ks',
  locationId: 'l1',
  opened: false,
  addedOn: '2026-12-20',
  expiresOn: '2027-01-10',
  status: 'active',
  updatedAt: 1,
  ...over,
});

function setup(items: Item[], id: string, search = '') {
  const store = {
    ctx: { hid: 'h', email: 'a@b.sk' },
    loaded: true,
    items,
    products: [yeast],
    categories: [{ id: 'c1', name: 'Ostatné', order: 0 }],
    locations: [{ id: 'l1', name: 'Chladnička', order: 0 }],
    productsById: new Map([[yeast.id, yeast]]),
    categoriesById: new Map(),
    locationsById: new Map(),
    shared: [],
    sharedById: new Map(),
    hasPendingWrites: false,
    productName: () => 'Droždie',
  } as unknown as Store;
  render(
    <ToastContext.Provider value={() => {}}>
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[`/item/${id}/edit${search}`]}>
          <Routes>
            <Route path="/item/:id/edit" element={<EditItemPage />} />
          </Routes>
        </MemoryRouter>
      </StoreContext.Provider>
    </ToastContext.Provider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  updateGroup.mockReset();
  saveProduct.mockReset();
});

describe('EditItemPage package count', () => {
  it('shows the group size and saves a larger count for the whole group', async () => {
    const user = setup([pkg('a'), pkg('b'), pkg('x', { opened: true, quantity: 0.5 })], 'b');
    const stepper = screen.getByRole('group', { name: 'Počet balení' });
    expect(within(stepper).getByText('2')).toBeInTheDocument();
    expect(screen.getByText(/celú skupinu \(2 ×\)/)).toBeInTheDocument();
    await user.click(within(stepper).getByRole('button', { name: 'Viac' }));
    await user.click(within(stepper).getByRole('button', { name: 'Viac' }));
    await user.click(screen.getByRole('button', { name: 'Uložiť' }));
    const [, members, patch, name, packages] = updateGroup.mock.calls[0]!;
    expect((members as Item[]).map((i) => i.id)).toEqual(['b', 'a']);
    expect(patch).toMatchObject({ expiresOn: '2027-01-10', locationId: 'l1' });
    expect(name).toBe('Droždie');
    expect(packages).toBe(4);
  });

  it('edits a single item without touching others', async () => {
    const user = setup([pkg('a', { opened: true, quantity: 0.5 })], 'a');
    await user.click(screen.getByRole('button', { name: 'Uložiť' }));
    const [, members, , , packages] = updateGroup.mock.calls[0]!;
    expect((members as Item[]).map((i) => i.id)).toEqual(['a']);
    expect(packages).toBe(1);
  });

  it('opens on the remaining amount when coming from the "added" toast', async () => {
    const user = setup([pkg('a', { opened: true, quantity: 1 })], 'a', '?focus=remaining');
    const remaining = screen.getByLabelText('Zostáva');
    expect(remaining).toHaveFocus();
    await user.keyboard('0,3');
    await user.click(screen.getByRole('button', { name: 'Uložiť' }));
    expect(updateGroup.mock.calls[0]![2]).toMatchObject({ quantity: 0.3, initialQuantity: 1 });
  });
});
