import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useToday } from '../../app/hooks';
import { useWarnDays } from '../../app/preferences';
import { useStore } from '../../app/store-context';
import { consumeItem, deleteItem, discardItem, undo, updateItem } from '../../data/repo';
import { fmtDate } from '../../ui/format';
import { expiryLabel, expiryState } from '../../domain/expiry';
import { groupItems } from '../../domain/grouping';
import { formatQuantity, parseQuantity, quickAmounts } from '../../domain/quantity';
import { sk } from '../../i18n/sk';
import { Button, IconButton } from '../../ui/Button';
import { TextInput } from '../../ui/Form';
import { Icon } from '../../ui/Icon';
import { Card, EmptyState, ExpiryBadge, Page, Section } from '../../ui/Page';
import { ConfirmSheet } from '../../ui/Sheet';
import { useToast } from '../../ui/toast-context';
import s from './Detail.module.css';

export function ItemDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const store = useStore();
  const toast = useToast();
  const today = useToday();
  const [warnDays] = useWarnDays();
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const [customErr, setCustomErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const item = store.items.find((i) => i.id === id);
  const product = item ? store.productsById.get(item.productId) : undefined;
  const siblings = item
    ? (groupItems(store.items).find((gr) => gr.items.some((i) => i.id === item.id))?.count ?? 1)
    : 0;

  if (!store.loaded) {
    return (
      <Page title={sk.detail.title} back="/">
        <p style={{ color: 'var(--text-3)', padding: 'var(--space-5) 0' }}>{sk.common.loading}</p>
      </Page>
    );
  }

  if (!item) {
    return (
      <Page title={sk.detail.title} back="/">
        <EmptyState icon="info" title={sk.detail.notFound}>
          <Button variant="primary" onClick={() => void navigate('/')}>
            {sk.errors.home}
          </Button>
        </EmptyState>
      </Page>
    );
  }

  const name = product?.name ?? sk.common.unknownProduct;
  const state = expiryState(item.expiresOn, today, warnDays);
  const quick = quickAmounts(item.quantity, item.unit);
  const pct = item.initialQuantity > 0 ? Math.max(0, Math.min(100, (item.quantity / item.initialQuantity) * 100)) : 0;

  const doConsume = (amount: number) => {
    const willEmpty = amount >= item.quantity;
    const token = consumeItem(store.ctx, item, amount, name);
    if (!token) return;
    toast(sk.detail.consumed(formatQuantity(token.amount, item.unit)), {
      action: { label: sk.common.undo, onClick: () => undo(store.ctx, token) },
    });
    setCustomOpen(false);
    setCustom('');
    if (willEmpty) void navigate('/', { replace: true });
  };

  const doCustom = () => {
    const q = parseQuantity(custom);
    if (q === null || q <= 0) {
      setCustomErr(sk.add.quantityInvalid);
      return;
    }
    setCustomErr(null);
    doConsume(Math.min(q, item.quantity));
  };

  const doDiscard = () => {
    const token = discardItem(store.ctx, item, name);
    toast(`${sk.detail.discarded}: ${name}`, {
      action: { label: sk.common.undo, onClick: () => undo(store.ctx, token) },
    });
    void navigate('/', { replace: true });
  };

  const doDelete = () => {
    deleteItem(store.ctx, item, name);
    setConfirmDelete(false);
    toast(`${sk.detail.deleted}: ${name}`);
    void navigate('/', { replace: true });
  };

  const toggleOpened = () => {
    updateItem(store.ctx, item, { opened: !item.opened }, name);
  };

  const location = store.locationsById.get(item.locationId)?.name ?? '—';
  const category = product ? (store.categoriesById.get(product.categoryId)?.name ?? '—') : '—';

  return (
    <Page
      title={sk.detail.title}
      back="/"
      actions={
        <IconButton icon="edit" label={sk.common.edit} onClick={() => void navigate(`/item/${item.id}/edit`)} />
      }
    >
      <Card className={s.hero}>
        <div className={s.heroTop}>
          <span className={s.thumb} aria-hidden="true">
            {product?.imageUrl ? (
              <img src={product.imageUrl} alt="" referrerPolicy="no-referrer" />
            ) : (
              name.charAt(0).toUpperCase()
            )}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className={s.name}>{name}</h2>
            {product?.brand && <p className={s.brand}>{product.brand}</p>}
            <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <ExpiryBadge state={state} label={expiryLabel(item.expiresOn, today)} />
              {item.opened && <ExpiryBadge state="ok" label={sk.inventory.opened} />}
            </div>
          </div>
        </div>
        <div>
          <div className={s.qtyRow}>
            <span>
              <span className="visually-hidden">{sk.detail.remaining}: </span>
              <span className={s.qtyBig}>{formatQuantity(item.quantity, item.unit)}</span>
            </span>
            <span className={s.qtyOf}>
              {sk.detail.of} {formatQuantity(item.initialQuantity, item.unit)}
            </span>
          </div>
          <div
            className={s.bar}
            role="progressbar"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={sk.detail.remaining}
          >
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
        {siblings > 1 && (
          <p className={s.group}>
            <Icon name="box" size={18} />
            {sk.detail.groupOf(siblings)}
          </p>
        )}
      </Card>

      <Section title={sk.detail.consume}>
        <p className={s.consumeHelp}>{sk.detail.consumeHelp}</p>
        <div className={s.quick}>
          <button type="button" className={[s.quickBtn, s.quickPrimary].join(' ')} onClick={() => doConsume(quick.all)}>
            {sk.detail.consumeAll}
            <small>{formatQuantity(quick.all, item.unit)}</small>
          </button>
          {quick.half > 0 && quick.half < quick.all && (
            <button type="button" className={s.quickBtn} onClick={() => doConsume(quick.half)}>
              {sk.detail.consumeHalf}
              <small>{formatQuantity(quick.half, item.unit)}</small>
            </button>
          )}
          {quick.one !== null && quick.one < quick.all && (
            <button type="button" className={s.quickBtn} onClick={() => doConsume(1)}>
              {sk.detail.consumeOne}
              <small>{formatQuantity(1, item.unit)}</small>
            </button>
          )}
          <button
            type="button"
            className={s.quickBtn}
            aria-expanded={customOpen}
            onClick={() => setCustomOpen((v) => !v)}
          >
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
      </Section>

      <Section>
        <div className={s.actions}>
          <Button variant="secondary" icon="open" onClick={toggleOpened}>
            {item.opened ? sk.detail.markClosed : sk.detail.markOpened}
          </Button>
          <Button variant="danger" icon="bin" onClick={doDiscard}>
            {sk.detail.discard}
          </Button>
        </div>
      </Section>

      <Section>
        <Card>
          <dl className={s.info}>
            <dt>{sk.detail.location}</dt>
            <dd>{location}</dd>
            <dt>{sk.detail.category}</dt>
            <dd>{category}</dd>
            <dt>{sk.detail.expires}</dt>
            <dd>{item.expiresOn ? fmtDate(item.expiresOn) : sk.expiry.none}</dd>
            <dt>{sk.detail.added}</dt>
            <dd>{fmtDate(item.addedOn)}</dd>
            {product?.code && (
              <>
                <dt>{sk.detail.code}</dt>
                <dd style={{ fontFamily: 'ui-monospace, monospace', fontSize: 14 }}>{product.code}</dd>
              </>
            )}
          </dl>
        </Card>
      </Section>

      <Section>
        <div className={s.actions}>
          <Button variant="secondary" icon="edit" onClick={() => void navigate(`/item/${item.id}/edit`)}>
            {sk.common.edit}
          </Button>
          <Button variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
            {sk.common.delete}
          </Button>
        </div>
      </Section>

      <ConfirmSheet
        open={confirmDelete}
        title={sk.detail.deleteConfirmTitle}
        text={sk.detail.deleteConfirmText}
        confirmLabel={sk.common.delete}
        onConfirm={doDelete}
        onClose={() => setConfirmDelete(false)}
      />
    </Page>
  );
}
