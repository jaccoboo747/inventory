import { productIdFromCode } from '../../domain/ean';
import type { Product, SharedProduct } from '../../domain/types';

/** Finds a product of this household by scanned/typed code. */
export function findProductByCode(
  code: string,
  productsById: Map<string, Product>,
  products: Product[],
): Product | undefined {
  return productsById.get(productIdFromCode(code)) ?? products.find((p) => p.code === code);
}

/** Looks a barcode up in the catalog shared by all users. */
export function findSharedByCode(code: string, sharedById: Map<string, SharedProduct>): SharedProduct | undefined {
  return sharedById.get(productIdFromCode(code));
}
