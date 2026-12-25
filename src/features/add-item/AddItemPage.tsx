import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useToday } from '../../app/hooks';
import { useStore } from '../../app/store-context';
import { normalizeManualCode } from '../../domain/ean';
import { sk } from '../../i18n/sk';
import { IconButton } from '../../ui/Button';
import { Page } from '../../ui/Page';
import { useToast } from '../../ui/toast-context';
import { editAction } from './editAction';
import { findProductByCode } from '../catalog/catalog';
import { AddItemForm, type ProductSeed } from './AddItemForm';

/** Manual add (homemade products, no code, or picking from the catalog). */
export function AddItemPage() {
  const store = useStore();
  const today = useToday();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const productId = params.get('product');
  const rawCode = params.get('code');

  const seed = useMemo<ProductSeed>(() => {
    const p = productId ? store.productsById.get(productId) : undefined;
    if (p) return { kind: 'existing', product: p };
    if (rawCode) {
      const c = normalizeManualCode(rawCode);
      const known = findProductByCode(c.code, store.productsById, store.products);
      if (known) return { kind: 'existing', product: known };
      return { kind: 'new', code: c.code, source: 'manual' };
    }
    return { kind: 'new', source: 'manual' };
    // Seed once per page load; later catalog updates must not reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.loaded]);

  return (
    <Page
      title={sk.add.titleNew}
      back="/"
      actions={
        <Link to="/scan" aria-label={sk.inventory.scan} tabIndex={-1}>
          <IconButton icon="scan" label={sk.inventory.scan} />
        </Link>
      }
    >
      {store.loaded && (
        <AddItemForm
          key={seed.kind === 'existing' ? seed.product.id : 'new'}
          ctx={store.ctx}
          seed={seed}
          products={store.products}
          categories={store.categories}
          locations={store.locations}
          today={today}
          onSaved={({ packages, productName, itemId }) => {
            toast(`${sk.add.saved(packages)}: ${productName}`, editAction(navigate, itemId));
            void navigate('/', { replace: true });
          }}
        />
      )}
    </Page>
  );
}
