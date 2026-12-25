import { useMemo, useState, type FormEvent } from 'react';
import { useStore } from '../../app/store-context';
import { deleteShared, isShareableCode, saveShared, shareMany, type SharedInput } from '../../data/repo';
import { formatNumber, formatQuantity, parseQuantity } from '../../domain/quantity';
import { productMatches } from '../../domain/search';
import { UNITS, type SharedProduct, type Unit } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Select, TextInput } from '../../ui/Form';
import { Icon } from '../../ui/Icon';
import { Card, EmptyState, Page, Section, pageStyles } from '../../ui/Page';
import { ConfirmSheet, Sheet } from '../../ui/Sheet';
import { useToast } from '../../ui/toast-context';
import s from './Catalog.module.css';

export function SharedCatalogPage() {
  const store = useStore();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<SharedProduct | null>(null);

  const list = useMemo(
    () => store.shared.filter((p) => productMatches(p, query)).sort((a, b) => a.name.localeCompare(b.name, 'sk')),
    [store.shared, query],
  );

  /** Household products with a barcode that the shared catalog doesn't have yet. */
  const unshared = useMemo(
    () => store.products.filter((p) => isShareableCode(p.code) && !store.sharedById.has(p.id)),
    [store.products, store.sharedById],
  );

  const shareMine = () => {
    const entries: SharedInput[] = unshared.map((p) => ({
      name: p.name,
      brand: p.brand,
      code: p.code!,
      defaultUnit: p.defaultUnit,
      defaultQuantity: p.defaultQuantity,
      imageUrl: p.imageUrl,
      categoryName: store.categoriesById.get(p.categoryId)?.name,
    }));
    shareMany(store.ctx, entries);
    toast(sk.shared.shared(entries.length));
  };

  return (
    <Page title={sk.shared.title} back="/settings">
      <label className={s.search}>
        <span className="visually-hidden">{sk.shared.search}</span>
        <Icon name="search" size={20} />
        <input
          type="search"
          autoComplete="off"
          placeholder={sk.shared.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <p className={s.help}>
        {sk.catalog.count(store.shared.length)} · {sk.shared.help}
      </p>

      {unshared.length > 0 && (
        <Section>
          <Button variant="soft" block icon="sync" onClick={shareMine}>
            {sk.shared.shareMine(unshared.length)}
          </Button>
        </Section>
      )}

      <Section>
        {store.shared.length === 0 ? (
          <EmptyState icon="box" title={sk.shared.empty} />
        ) : list.length === 0 ? (
          <EmptyState icon="search" title={sk.shared.noResults} />
        ) : (
          <Card>
            <ul className={pageStyles.list}>
              {list.map((p) => (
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
                        {[p.brand, formatQuantity(p.defaultQuantity, p.defaultUnit), sk.shared.by(p.updatedByEmail.split('@')[0] ?? '')]
                          .filter(Boolean)
                          .join(' · ')}
                        {' · '}
                        <span className={s.code}>{p.code}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Section>

      {editing && <SharedSheet key={editing.id} entry={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function SharedSheet({ entry, onClose }: { entry: SharedProduct; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [name, setName] = useState(entry.name);
  const [brand, setBrand] = useState(entry.brand ?? '');
  const [qty, setQty] = useState(formatNumber(entry.defaultQuantity));
  const [unit, setUnit] = useState<Unit>(entry.defaultUnit);
  const [categoryName, setCategoryName] = useState(entry.categoryName ?? '');
  const [errors, setErrors] = useState<{ name?: string; qty?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const categoryOptions = useMemo(() => {
    const names = new Set(store.categories.map((c) => c.name));
    if (entry.categoryName) names.add(entry.categoryName);
    return [{ value: '', label: sk.shared.noCategory }, ...[...names].map((n) => ({ value: n, label: n }))];
  }, [store.categories, entry.categoryName]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = parseQuantity(qty);
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = sk.add.nameRequired;
    if (q === null || q <= 0) errs.qty = sk.add.quantityInvalid;
    setErrors(errs);
    if (errs.name || errs.qty || q === null) return;
    saveShared(store.ctx, {
      name: name.trim(),
      brand: brand.trim() || undefined,
      code: entry.code,
      defaultUnit: unit,
      defaultQuantity: q,
      imageUrl: entry.imageUrl,
      categoryName: categoryName || undefined,
    });
    toast(sk.add.saved(1));
    onClose();
  };

  return (
    <>
      <Sheet open={!confirmDelete} onClose={onClose} title={sk.shared.edit}>
        <form className={s.form} onSubmit={submit} noValidate>
          <TextInput label={sk.add.name} value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
          <TextInput label={sk.add.brand} value={brand} onChange={(e) => setBrand(e.target.value)} />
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
            label={sk.shared.categoryHint}
            value={categoryName}
            onChange={(e) => setCategoryName(e.target.value)}
            options={categoryOptions}
          />
          <p className={s.note}>
            {sk.add.code}: <span className={s.code}>{entry.code}</span>
            <br />
            {sk.shared.by(entry.updatedByEmail)}
          </p>
          <Button type="submit" variant="primary" size="large" block icon="check">
            {sk.common.save}
          </Button>
          <Button variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
            {sk.common.delete}
          </Button>
        </form>
      </Sheet>
      <ConfirmSheet
        open={confirmDelete}
        title={sk.shared.deleteTitle(entry.name)}
        text={sk.shared.deleteText}
        confirmLabel={sk.common.delete}
        onConfirm={() => {
          deleteShared(entry.id);
          toast(sk.shared.deleted);
          onClose();
        }}
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}
