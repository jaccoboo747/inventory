import { productIdFromCode } from '../../domain/ean';
import type { Product } from '../../domain/types';

/** Finds a product of this household by scanned/typed code. */
export function findProductByCode(
  code: string,
  productsById: Map<string, Product>,
  products: Product[],
): Product | undefined {
  return productsById.get(productIdFromCode(code)) ?? products.find((p) => p.code === code);
}
