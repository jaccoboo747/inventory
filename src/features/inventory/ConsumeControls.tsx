import { useState } from 'react';
import { formatQuantity, parseQuantity, quickAmounts } from '../../domain/quantity';
import type { Item } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { TextInput } from '../../ui/Form';
import s from './Detail.module.css';

/** "Spotrebované celé / Polovicu / 1 ks / Iné množstvo" for one item (detail and scan). */
export function ConsumeControls({ item, onConsume }: { item: Item; onConsume: (amount: number) => void }) {
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const [customErr, setCustomErr] = useState<string | null>(null);
  const quick = quickAmounts(item.quantity, item.unit);

  const consume = (amount: number) => {
    setCustomOpen(false);
    setCustom('');
    onConsume(amount);
  };

  const doCustom = () => {
    const q = parseQuantity(custom);
    if (q === null || q <= 0) {
      setCustomErr(sk.add.quantityInvalid);
      return;
    }
    setCustomErr(null);
    consume(Math.min(q, item.quantity));
  };

  return (
    <>
      <div className={s.quick}>
        <button type="button" className={[s.quickBtn, s.quickPrimary].join(' ')} onClick={() => consume(quick.all)}>
          {sk.detail.consumeAll}
          <small>{formatQuantity(quick.all, item.unit)}</small>
        </button>
        {quick.half > 0 && quick.half < quick.all && (
          <button type="button" className={s.quickBtn} onClick={() => consume(quick.half)}>
            {sk.detail.consumeHalf}
            <small>{formatQuantity(quick.half, item.unit)}</small>
          </button>
        )}
        {quick.one !== null && quick.one < quick.all && (
          <button type="button" className={s.quickBtn} onClick={() => consume(1)}>
            {sk.detail.consumeOne}
            <small>{formatQuantity(1, item.unit)}</small>
          </button>
        )}
        <button type="button" className={s.quickBtn} aria-expanded={customOpen} onClick={() => setCustomOpen((v) => !v)}>
          {sk.detail.consumeCustom}
          <small>{sk.detail.customHint}</small>
        </button>
      </div>
      {customOpen && (
        <form
          className={s.custom}
          onSubmit={(e) => {
            e.preventDefault();
            doCustom();
          }}
        >
          <TextInput
            label={`${sk.detail.customAmount} (${item.unit})`}
            inputMode="decimal"
            autoFocus
            value={custom}
            error={customErr}
            onChange={(e) => setCustom(e.target.value)}
          />
          <Button type="submit" variant="primary" style={{ minHeight: 48 }}>
            {sk.detail.consume}
          </Button>
        </form>
      )}
    </>
  );
}
