import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from '../../app/store-context';
import { deleteProduct, saveProduct } from '../../data/repo';
import { formatNumber, formatQuantity, parseQuantity } from '../../domain/quantity';
import { productMatches } from '../../domain/search';
import { UNITS, type Product, type Unit } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Select, TextInput } from '../../ui/Form';
import { Icon } from '../../ui/Icon';
import { Card, EmptyState, Page, Section, pageStyles } from '../../ui/Page';
import { ConfirmSheet, Sheet } from '../../ui/Sheet';
import { useToast } from '../../ui/toast-context';
import s from './Catalog.module.css';

export function CatalogPage() {
  const store = useStore();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);

  const stock = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of store.items) m.set(it.productId, (m.get(it.productId) ?? 0) + 1);
    return m;
  }, [store.items]);

  const list = useMemo(
    () =>
      store.products
        .filter((p) => productMatches(p, query))
        .sort((a, b) => a.name.localeCompare(b.name, 'sk')),
    [store.products, query],
  );

  return (
    <Page title={sk.catalog.title} back="/settings">
      <label className={s.search}>
        <span className="visually-hidden">{sk.catalog.search}</span>
        <Icon name="search" size={20} />
        <input
          type="search"
          autoComplete="off"
          placeholder={sk.catalog.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <p className={s.help}>
        {sk.catalog.count(store.products.length)} · {sk.catalog.help}
      </p>

      <Section>
        {!store.loaded ? (
          <p style={{ color: 'var(--text-3)' }}>{sk.common.loading}</p>
        ) : store.products.length === 0 ? (
          <EmptyState icon="box" title={sk.catalog.empty} />
        ) : list.length === 0 ? (
          <EmptyState icon="search" title={sk.catalog.noResults} />
        ) : (
          <Card>
            <ul className={pageStyles.list}>
              {list.map((p) => {
                const n = stock.get(p.id) ?? 0;
                const category = store.categoriesById.get(p.categoryId)?.name;
                return (
                  <li key={p.id}>
                    <button type="button" className={s.row} onClick={() => setEditing(p)}>
                      <span className={s.thumb} aria-hidden="true">
                        {p.imageUrl ? (
                          <img src={p.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                        ) : (
                          p.name.charAt(0).toUpperCase()
                        )}
                      </span>
                      <span className={s.main}>
                        <span className={s.name} style={{ display: 'block' }}>
                          {p.name}
                        </span>
                        <span className={s.meta} style={{ display: 'block' }}>
                          {[p.brand, category, formatQuantity(p.defaultQuantity, p.defaultUnit)]
                            .filter(Boolean)
                            .join(' · ')}
                          {p.code && (
                            <>
                              {' · '}
                              <span className={s.code}>{p.code.length > 20 ? `${p.code.slice(0, 19)}…` : p.code}</span>
                            </>
                          )}
                        </span>
                      </span>
                      {n > 0 && <span className={s.stock}>{sk.catalog.inStock(n)}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </Section>

      {editing && (
        <ProductSheet
          key={editing.id}
          product={editing}
          stockCount={stock.get(editing.id) ?? 0}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  );
}

function ProductSheet({
  product,
  stockCount,
  onClose,
}: {
  product: Product;
  stockCount: number;
  onClose: () => void;
}) {
  const store = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState(product.name);
  const [brand, setBrand] = useState(product.brand ?? '');
  const [categoryId, setCategoryId] = useState(product.categoryId);
  const [unit, setUnit] = useState<Unit>(product.defaultUnit);
  const [qty, setQty] = useState(formatNumber(product.defaultQuantity));
  const [locationId, setLocationId] = useState(product.defaultLocationId ?? '');
  const [errors, setErrors] = useState<{ name?: string; qty?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = parseQuantity(qty);
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = sk.add.nameRequired;
    if (q === null || q <= 0) errs.qty = sk.add.quantityInvalid;
    setErrors(errs);
    if (errs.name || errs.qty || q === null) return;
    const { id, ...rest } = product;
    saveProduct(store.ctx, id, {
      ...rest,
      name: name.trim(),
      brand: brand.trim() || undefined,
      categoryId,
      defaultUnit: unit,
      defaultQuantity: q,
      defaultLocationId: locationId || undefined,
    });
    toast(sk.add.saved(1));
    onClose();
  };

  const remove = () => {
    deleteProduct(store.ctx, product.id);
    toast(`${sk.catalog.deleted}: ${product.name}`);
    setConfirmDelete(false);
    onClose();
  };

  return (
    <>
      <Sheet open={!confirmDelete} onClose={onClose} title={sk.catalog.edit}>
        <form className={s.form} onSubmit={submit} noValidate>
          <TextInput label={sk.add.name} value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
          <div className={s.grid2}>
            <TextInput label={sk.add.brand} value={brand} onChange={(e) => setBrand(e.target.value)} />
            <Select
              label={sk.add.category}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              options={store.categories.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <div className={s.grid2}>
            <TextInput
              label={sk.add.content}
              inputMode="decimal"
              value={qty}
              error={errors.qty}
              onChange={(e) => setQty(e.target.value)}
            />
            <Select
              label={sk.add.unit}
              value={unit}
              onChange={(e) => setUnit(e.target.value as Unit)}
              options={UNITS.map((u) => ({ value: u, label: sk.units[u] }))}
            />
          </div>
          <Select
            label={sk.catalog.defaultLocation}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            options={[
              { value: '', label: sk.catalog.noDefaultLocation },
              ...store.locations.map((l) => ({ value: l.id, label: l.name })),
            ]}
          />
          <p className={s.note}>
            {product.code && (
              <>
                {sk.add.code}: <span className={s.code}>{product.code}</span>
                <br />
              </>
            )}
            {sk.catalog.source}: {product.source === 'off' ? sk.catalog.sourceOff : sk.catalog.sourceManual}
          </p>
          <Button type="submit" variant="primary" size="large" block icon="check">
            {sk.common.save}
          </Button>
          <div className={s.actions}>
            <Button variant="secondary" icon="plus" onClick={() => void navigate(`/add?product=${encodeURIComponent(product.id)}`)}>
              {sk.catalog.addStock}
            </Button>
            <Button variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
              {sk.common.delete}
            </Button>
          </div>
        </form>
      </Sheet>
      <ConfirmSheet
        open={confirmDelete}
        title={sk.catalog.deleteTitle(product.name)}
        text={stockCount > 0 ? sk.catalog.deleteBlocked(stockCount) : sk.catalog.deleteText}
        confirmLabel={sk.common.delete}
        onConfirm={stockCount > 0 ? () => setConfirmDelete(false) : remove}
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}
