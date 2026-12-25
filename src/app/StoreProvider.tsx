import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  isPermissionDenied,
  subscribeActiveItems,
  subscribeCategories,
  subscribeLocations,
  subscribeProducts,
  subscribeSharedCatalog,
  type SnapMeta,
  type Sub,
} from '../data/repo';
import type { Category, Item, Location, Product, SharedProduct } from '../domain/types';
import { sk } from '../i18n/sk';
import { useReadySession, useSession } from './session-context';
import { StoreContext, type Store } from './store-context';
import { useToast } from '../ui/toast-context';

interface Slice<T> {
  rows: T[];
  loaded: boolean;
  pending: boolean;
}

function useSlice<T>(sub: Sub<T>, onError: (e: unknown) => void): Slice<T> {
  const [state, setState] = useState<Slice<T>>({ rows: [], loaded: false, pending: false });
  useEffect(() => {
    return sub(
      (rows, meta: SnapMeta) => setState({ rows, loaded: true, pending: meta.hasPendingWrites }),
      onError,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub]);
  return state;
}

const byOrder = (a: { order: number; name: string }, b: { order: number; name: string }) =>
  a.order - b.order || a.name.localeCompare(b.name, 'sk');

export function StoreProvider({ children }: { children: ReactNode }) {
  const session = useReadySession();
  const { markDenied } = useSession();
  const toast = useToast();
  const { hid } = session;

  const subs = useMemo(
    () => ({
      items: subscribeActiveItems(hid),
      products: subscribeProducts(hid),
      categories: subscribeCategories(hid),
      locations: subscribeLocations(hid),
    }),
    [hid],
  );

  const onError = useMemo(
    () => (e: unknown) => {
      console.error(e);
      if (isPermissionDenied(e)) markDenied();
      else toast(sk.errors.generic, { kind: 'error' });
    },
    [markDenied, toast],
  );

  const items = useSlice<Item>(subs.items, onError);
  const products = useSlice<Product>(subs.products, onError);
  const categories = useSlice<Category>(subs.categories, onError);
  const locations = useSlice<Location>(subs.locations, onError);
  // The shared catalog is optional: a failure must not lock the user out.
  const sharedOnError = useMemo(() => (e: unknown) => console.warn('Shared catalog unavailable', e), []);
  const shared = useSlice<SharedProduct>(subscribeSharedCatalog, sharedOnError);

  const value = useMemo<Store>(() => {
    const productsById = new Map(products.rows.map((p) => [p.id, p]));
    const sortedCats = [...categories.rows].sort(byOrder);
    const sortedLocs = [...locations.rows].sort(byOrder);
    return {
      ctx: { hid, email: session.user.email },
      loaded: items.loaded && products.loaded && categories.loaded && locations.loaded,
      items: items.rows,
      products: products.rows,
      categories: sortedCats,
      locations: sortedLocs,
      productsById,
      categoriesById: new Map(sortedCats.map((c) => [c.id, c])),
      locationsById: new Map(sortedLocs.map((l) => [l.id, l])),
      shared: shared.rows,
      sharedById: new Map(shared.rows.map((p) => [p.id, p])),
      hasPendingWrites: items.pending || products.pending || categories.pending || locations.pending,
      productName: (id) => productsById.get(id)?.name ?? sk.common.unknownProduct,
    };
  }, [hid, session.user.email, items, products, categories, locations, shared]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
