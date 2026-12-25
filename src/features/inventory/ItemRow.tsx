import { Link } from 'react-router';
import { expiryLabel, expiryState } from '../../domain/expiry';
import { groupLabel, type ItemGroup } from '../../domain/grouping';
import { formatQuantity } from '../../domain/quantity';
import type { Product } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { ExpiryBadge } from '../../ui/Page';
import s from './Inventory.module.css';

export function ProductThumb({ product }: { product?: Product }) {
  const letter = (product?.name ?? '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span className={s.thumb} aria-hidden="true">
      {product?.imageUrl ? (
        <img src={product.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        letter
      )}
    </span>
  );
}

export function ItemRow({
  group,
  product,
  locationName,
  today,
  warnDays,
}: {
  group: ItemGroup;
  product?: Product;
  locationName?: string;
  today: string;
  warnDays: number;
}) {
  const first = group.items[0]!;
  const state = expiryState(group.expiresOn, today, warnDays);
  const qty =
    group.count > 1 || first.quantity === first.initialQuantity
      ? groupLabel(group)
      : `${formatQuantity(first.quantity, first.unit)} / ${formatQuantity(first.initialQuantity, first.unit)}`;
  return (
    <Link to={`/item/${first.id}`} className={s.row} data-state={state}>
      <ProductThumb product={product} />
      <span className={s.main}>
        <span className={s.name}>{product?.name ?? sk.common.unknownProduct}</span>
        <span className={s.sub}>
          <span>{[product?.brand, locationName ?? '—'].filter(Boolean).join(' · ')}</span>
          {group.opened && <span className={s.openTag}>· {sk.inventory.opened}</span>}
        </span>
      </span>
      <span className={s.right}>
        <ExpiryBadge state={state} label={expiryLabel(group.expiresOn, today)} />
        <span className={s.qty}>{qty}</span>
      </span>
    </Link>
  );
}
