import { useState } from 'react';
import { expiryLabel } from '../../domain/expiry';
import { compareFefo } from '../../domain/fefo';
import { formatQuantity } from '../../domain/quantity';
import type { IsoDate, Item, Location, Product } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Form';
import { Card } from '../../ui/Page';
import { ConsumeControls } from './ConsumeControls';
import s from './Detail.module.css';

export interface ConsumeScanPanelProps {
  product: Product;
  /** Active items of the product, any order. */
  items: Item[];
  locationsById: Map<string, Location>;
  today: IsoDate;
  onConsume: (item: Item, amount: number) => void;
  onDiscard: (item: Item) => void;
  onCancel: () => void;
}

/** After a scan in consume mode: pick the package (FEFO first) and how much was used. */
export function ConsumeScanPanel({
  product,
  items,
  locationsById,
  today,
  onConsume,
  onDiscard,
  onCancel,
}: ConsumeScanPanelProps) {
  const sorted = [...items].sort(compareFefo);
  const [selectedId, setSelectedId] = useState(sorted[0]?.id);
  const item = sorted.find((i) => i.id === selectedId) ?? sorted[0];
  if (!item) return null;

  const label = (i: Item) =>
    [
      locationsById.get(i.locationId)?.name ?? '—',
      expiryLabel(i.expiresOn, today),
      formatQuantity(i.quantity, i.unit),
      i.opened ? sk.inventory.opened : '',
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <div className={s.scanConsume}>
      <Card className={s.hero}>
        <div>
          <h2 className={s.name}>{product.name}</h2>
          {product.brand && <p className={s.brand}>{product.brand}</p>}
        </div>
        {sorted.length > 1 ? (
          <div>
            <p className={s.consumeHelp}>{sk.scan.pickPackage}</p>
            <div className={s.packageChips} role="group" aria-label={sk.scan.pickPackage}>
              {sorted.map((i) => (
                <Chip key={i.id} pressed={i.id === item.id} onClick={() => setSelectedId(i.id)}>
                  {label(i)}
                </Chip>
              ))}
            </div>
          </div>
        ) : (
          <p className={s.consumeHelp}>{label(item)}</p>
        )}
      </Card>

      <div>
        <p className={s.consumeHelp}>{sk.detail.consumeHelp}</p>
        <ConsumeControls key={item.id} item={item} onConsume={(amount) => onConsume(item, amount)} />
      </div>

      <div className={s.actions}>
        <Button variant="secondary" icon="scan" onClick={onCancel}>
          {sk.scan.scanNext}
        </Button>
        <Button variant="danger" icon="bin" onClick={() => onDiscard(item)}>
          {sk.detail.discard}
        </Button>
      </div>
    </div>
  );
}
