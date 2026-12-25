import { createContext, useContext } from 'react';
import type { Ctx } from '../data/repo';
import type { Category, Item, Location, Product, SharedProduct } from '../domain/types';

export interface Store {
  ctx: Ctx;
  loaded: boolean;
  items: Item[];
  products: Product[];
  categories: Category[];
  locations: Location[];
  productsById: Map<string, Product>;
  categoriesById: Map<string, Category>;
  locationsById: Map<string, Location>;
  shared: SharedProduct[];
  sharedById: Map<string, SharedProduct>;
  hasPendingWrites: boolean;
  productName: (productId: string) => string;
}

export const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const v = useContext(StoreContext);
  if (!v) throw new Error('StoreContext missing');
  return v;
}
