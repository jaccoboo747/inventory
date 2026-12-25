import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category, Location, Product } from '../../domain/types';

const addStock = vi.fn();
vi.mock('../../data/repo', () => ({
  addStock: (...args: unknown[]) => addStock(...args),
  newProductRef: (_hid: string, code?: string) => ({ id: code ? `gtin_${code}` : 'auto-id' }),
  isShareableCode: (c?: string) => !!c && /^\d{8,14}$/.test(c),
}));

const { AddItemForm } = await import('./AddItemForm');

const categories: Category[] = [
  { id: 'cat-01', name: 'Zelenina', order: 0 },
  { id: 'cat-11', name: 'Ostatné', order: 10 },
];
const locations: Location[] = [
  { id: 'loc-01', name: 'Chladnička', order: 0 },
  { id: 'loc-03', name: 'Špajza', order: 2 },
];
const milk: Product = {
  id: 'gtin_8586000000001',
  name: 'Mlieko',
  code: '8586000000001',
  categoryId: 'cat-01',
  defaultUnit: 'l',
  defaultQuantity: 1,
  defaultLocationId: 'loc-01',
  source: 'off',
};
const ctx = { hid: 'h1', email: 'a@b.sk' };
const today = '2026-03-10';

function setup(props: Partial<Parameters<typeof AddItemForm>[0]> = {}) {
  const onSaved = vi.fn();
  render(
    <AddItemForm
      ctx={ctx}
      seed={{ kind: 'new', source: 'manual' }}
      products={[milk]}
      categories={categories}
      locations={locations}
      today={today}
      onSaved={onSaved}
      {...props}
    />,
  );
  return { onSaved, user: userEvent.setup() };
}

beforeEach(() => {
  addStock.mockReset();
  addStock.mockReturnValue(['new-item', 'new-item-2']);
  localStorage.clear();
});

describe('AddItemForm', () => {
  it('requires a name for a new product', async () => {
    const { user, onSaved } = setup();
    await user.click(screen.getByRole('button', { name: /Uložiť/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Zadaj názov.');
    expect(addStock).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('saves a homemade product with packages, date quick pick and location', async () => {
    const { user, onSaved } = setup();
    await user.type(screen.getByLabelText('Názov'), 'Kyslá kapusta');
    await user.click(screen.getByRole('button', { name: '+7 dní' }));
    await user.click(screen.getByRole('button', { name: 'Špajza' }));
    await user.click(screen.getByRole('button', { name: 'Viac' }));
    const content = screen.getByLabelText('Obsah balenia');
    await user.clear(content);
    await user.type(content, '0,7');
    await user.selectOptions(screen.getByLabelText('Jednotka'), 'kg');
    await user.click(screen.getByRole('button', { name: /Uložiť/ }));

    expect(addStock).toHaveBeenCalledTimes(1);
    const input = addStock.mock.calls[0]![1];
    expect(input).toMatchObject({
      packages: 2,
      quantityEach: 0.7,
      unit: 'kg',
      locationId: 'loc-03',
      addedOn: today,
      expiresOn: '2026-03-17',
      opened: false,
      product: { id: 'auto-id', name: 'Kyslá kapusta' },
    });
    // Category is guessed from the name; the chosen location is remembered.
    expect(input.product.save).toMatchObject({ categoryId: 'cat-01', defaultLocationId: 'loc-03', source: 'manual' });
    expect(input.product.save.code).toBeUndefined();
    expect(typeof input.durationMs).toBe('number');
    expect(onSaved).toHaveBeenCalledWith({ next: false, packages: 2, productName: 'Kyslá kapusta', itemId: 'new-item' });
  });

  it('known product: only a date and save (no product write)', async () => {
    const { user, onSaved } = setup({ seed: { kind: 'existing', product: milk }, quickMode: true });
    await user.type(screen.getByLabelText('Spotrebovať do'), '03.2026');
    await user.click(screen.getByRole('button', { name: /Uložiť a skenovať ďalší/ }));
    const input = addStock.mock.calls[0]![1];
    expect(input.product).toEqual({ id: milk.id, name: 'Mlieko', save: undefined });
    expect(input).toMatchObject({ unit: 'l', quantityEach: 1, locationId: 'loc-01', expiresOn: '2026-03-31' });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ next: true }));
  });

  it('shares a new barcode product and preselects the suggested category', async () => {
    const { user } = setup({
      seed: { kind: 'new', code: '8435409338478', name: 'Tamarind', categoryName: 'zelenina', source: 'manual' },
    });
    expect(screen.getByLabelText('Kategória')).toHaveValue('cat-01');
    await user.click(screen.getByRole('button', { name: /Uložiť/ }));
    const input = addStock.mock.calls[0]![1];
    expect(input.product.id).toBe('gtin_8435409338478');
    expect(input.share).toMatchObject({ code: '8435409338478', name: 'Tamarind', categoryName: 'Zelenina' });
  });

  it('guesses the category from the name until the user picks one', async () => {
    const { user } = setup();
    const name = screen.getByLabelText('Názov');
    const category = screen.getByLabelText('Kategória');
    expect(category).toHaveValue('cat-11');
    await user.type(name, 'Cibuľa');
    expect(category).toHaveValue('cat-01');
    await user.clear(name);
    await user.type(name, 'Droždie');
    expect(category).toHaveValue('cat-11');
    await user.selectOptions(category, 'cat-01');
    await user.clear(name);
    await user.type(name, 'Čokoláda');
    expect(category).toHaveValue('cat-01');
  });

  it('keeps an OFF suggestion when the name is edited', async () => {
    const { user } = setup({ seed: { kind: 'new', code: '5900000000008', name: 'Rajčiny', categoryName: 'Zelenina', source: 'off' } });
    expect(screen.getByLabelText('Kategória')).toHaveValue('cat-01');
    await user.type(screen.getByLabelText('Názov'), ' XYZ');
    expect(screen.getByLabelText('Kategória')).toHaveValue('cat-01');
  });

  it('does not share products without a barcode', async () => {
    const { user } = setup({ seed: { kind: 'new', name: 'Kimchi', source: 'manual' } });
    await user.click(screen.getByRole('button', { name: /Uložiť/ }));
    expect(addStock.mock.calls[0]![1].share).toBeUndefined();
  });

  it('offers +1 year quick pick', async () => {
    const { user } = setup({ seed: { kind: 'existing', product: milk } });
    await user.click(screen.getByRole('button', { name: '+1 rok' }));
    await user.click(screen.getByRole('button', { name: /Uložiť/ }));
    expect(addStock.mock.calls[0]![1].expiresOn).toBe('2027-03-10');
  });

  it('rejects an invalid typed date', async () => {
    const { user } = setup({ seed: { kind: 'existing', product: milk } });
    await user.type(screen.getByLabelText('Spotrebovať do'), '31.02.2026');
    await user.tab();
    expect(screen.getByText(/Neplatný dátum/)).toBeInTheDocument();
  });

  it('remembers the location for the next add, but not the package count or the date', async () => {
    const first = setup({ seed: { kind: 'existing', product: { ...milk, defaultLocationId: undefined } } });
    await first.user.click(screen.getByRole('button', { name: 'Špajza' }));
    await first.user.click(screen.getByRole('button', { name: 'Viac' }));
    await first.user.click(screen.getByRole('button', { name: '+1 mesiac' }));
    await first.user.click(screen.getByRole('button', { name: /Uložiť/ }));
    document.body.innerHTML = '';

    const second = setup({ seed: { kind: 'new', name: 'Ryža', source: 'manual' } });
    await second.user.click(screen.getByRole('button', { name: /Uložiť/ }));
    const input = addStock.mock.calls[1]![1];
    expect(input).toMatchObject({ locationId: 'loc-03', packages: 1, expiresOn: null });
  });

  it('adds as new by default and as opened when chosen', async () => {
    const first = setup({ seed: { kind: 'existing', product: milk } });
    await first.user.click(screen.getByRole('button', { name: /Uložiť/ }));
    expect(addStock.mock.calls[0]![1].opened).toBe(false);
    document.body.innerHTML = '';

    const second = setup({ seed: { kind: 'existing', product: milk } });
    expect(screen.getByRole('radio', { name: 'Nové' })).toHaveAttribute('aria-checked', 'true');
    await second.user.click(screen.getByRole('radio', { name: 'Otvorené' }));
    await second.user.click(screen.getByRole('button', { name: /Uložiť/ }));
    expect(addStock.mock.calls[1]![1].opened).toBe(true);
  });

  it('product default location wins over the remembered one', async () => {
    localStorage.setItem('add-defaults', JSON.stringify({ locationId: 'loc-03' }));
    const { user } = setup({ seed: { kind: 'existing', product: milk } });
    await user.click(screen.getByRole('button', { name: /Uložiť/ }));
    expect(addStock.mock.calls[0]![1].locationId).toBe('loc-01');
  });

  it('offers existing catalog products while typing a name', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('Názov'), 'mlie');
    await user.click(screen.getByRole('button', { name: /Mlieko/ }));
    await user.click(screen.getByRole('button', { name: /Uložiť/ }));
    expect(addStock.mock.calls[0]![1].product).toEqual({ id: milk.id, name: 'Mlieko', save: undefined });
  });
});
