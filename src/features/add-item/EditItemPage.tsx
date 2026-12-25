import { useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useToday } from '../../app/hooks';
import { useStore } from '../../app/store-context';
import { saveProduct, updateGroup } from '../../data/repo';
import { groupItems } from '../../domain/grouping';
import { formatNumber, parseQuantity } from '../../domain/quantity';
import { UNITS, type Item, type IsoDate, type Product, type Unit } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Chip, Select, Stepper, Switch, TextInput } from '../../ui/Form';
import { Card, EmptyState, Page, Section } from '../../ui/Page';
import { useToast } from '../../ui/toast-context';
import { DateField } from './DateField';
import { REMAINING } from './editAction';
import s from './AddItem.module.css';

export function EditItemPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const store = useStore();
  const navigate = useNavigate();
  const item = store.items.find((i) => i.id === id);
  const product = item ? store.productsById.get(item.productId) : undefined;

  if (!store.loaded) {
    return (
      <Page title={sk.add.titleEdit} back>
        <p style={{ color: 'var(--text-3)', padding: 'var(--space-5) 0' }}>{sk.common.loading}</p>
      </Page>
    );
  }
  if (!item) {
    return (
      <Page title={sk.add.titleEdit} back="/">
        <EmptyState icon="info" title={sk.detail.notFound}>
          <Button variant="primary" onClick={() => void navigate('/')}>
            {sk.errors.home}
          </Button>
        </EmptyState>
      </Page>
    );
  }
  return <EditForm key={item.id} item={item} product={product} focusRemaining={params.get('focus') === REMAINING} />;
}

function EditForm({ item, product, focusRemaining }: { item: Item; product?: Product; focusRemaining?: boolean }) {
  const store = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const today = useToday();

  const [name, setName] = useState(product?.name ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? store.categories[0]?.id ?? '');
  const [locationId, setLocationId] = useState(item.locationId);
  const [qty, setQty] = useState(formatNumber(item.quantity));
  const [initial, setInitial] = useState(formatNumber(item.initialQuantity));
  const [unit, setUnit] = useState<Unit>(item.unit);
  const [opened, setOpened] = useState(item.opened);
  const [expiresOn, setExpiresOn] = useState<IsoDate | null>(item.expiresOn);
  const [addedOn, setAddedOn] = useState<IsoDate | null>(item.addedOn || today);
  // Identical untouched packages shown as one row ("2 × 1 ks"), edited together.
  const [members] = useState<Item[]>(() => {
    const group = groupItems(store.items).find((g) => g.items.some((i) => i.id === item.id));
    const others = (group?.items ?? []).filter((i) => i.id !== item.id);
    return [item, ...others];
  });
  const [packages, setPackages] = useState(members.length);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = parseQuantity(qty);
    const iq = parseQuantity(initial);
    const errs: Record<string, string> = {};
    if (product && !name.trim()) errs.name = sk.add.nameRequired;
    if (q === null || q <= 0) errs.qty = sk.add.quantityInvalid;
    if (iq === null || iq <= 0) errs.initial = sk.add.quantityInvalid;
    setErrors(errs);
    if (Object.keys(errs).length || q === null || iq === null) return;

    if (
      product &&
      (name.trim() !== product.name ||
        (brand.trim() || undefined) !== product.brand ||
        categoryId !== product.categoryId)
    ) {
      const { id: productId, ...rest } = product;
      saveProduct(store.ctx, productId, {
        ...rest,
        name: name.trim(),
        brand: brand.trim() || undefined,
        categoryId,
      });
    }

    updateGroup(
      store.ctx,
      members,
      {
        quantity: q,
        initialQuantity: Math.max(iq, q),
        unit,
        locationId,
        opened,
        expiresOn,
        addedOn: addedOn ?? item.addedOn,
      },
      name.trim() || product?.name || sk.common.unknownProduct,
      packages,
    );
    toast(sk.add.saved(packages));
    void navigate(-1);
  };

  return (
    <Page title={sk.add.titleEdit} back>
      <form className={s.form} onSubmit={submit} noValidate>
        {product && (
          <Section title={sk.add.product}>
            <Card pad>
              <div className={s.form} style={{ paddingTop: 0 }}>
                <TextInput
                  label={sk.add.name}
                  value={name}
                  error={errors.name}
                  onChange={(e) => setName(e.target.value)}
                  hint={product.code ? `${sk.add.code}: ${product.code}` : undefined}
                />
                <div className={s.grid2}>
                  <TextInput label={sk.add.brand} value={brand} onChange={(e) => setBrand(e.target.value)} />
                  <Select
                    label={sk.add.category}
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    options={store.categories.map((c) => ({ value: c.id, label: c.name }))}
                  />
                </div>
                <p className={s.hint}>Zmena produktu sa prejaví pri všetkých jeho zásobách.</p>
              </div>
            </Card>
          </Section>
        )}

        <Section title={sk.detail.package}>
          <Card pad>
            <div className={s.form} style={{ paddingTop: 0 }}>
              <DateField value={expiresOn} onChange={setExpiresOn} today={today} />
              <div className={s.dateField}>
                <span className={s.label}>{sk.add.location}</span>
                <div className={s.locationChips} role="group" aria-label={sk.add.location}>
                  {store.locations.map((l) => (
                    <Chip key={l.id} pressed={l.id === locationId} onClick={() => setLocationId(l.id)}>
                      {l.name}
                    </Chip>
                  ))}
                </div>
              </div>
              <Stepper label={sk.add.packages} value={packages} min={1} max={50} onChange={setPackages} />
              {(members.length > 1 || packages > members.length) && (
                <p className={s.hint}>
                  {members.length > 1 ? sk.add.groupEditHint(members.length) : sk.add.packagesEditHint}
                </p>
              )}
              <div className={s.grid3}>
                <TextInput
                  label={sk.detail.remaining}
                  inputMode="decimal"
                  autoFocus={focusRemaining}
                  onFocus={focusRemaining ? (e) => e.currentTarget.select() : undefined}
                  value={qty}
                  error={errors.qty}
                  onChange={(e) => setQty(e.target.value)}
                />
                <TextInput
                  label={sk.add.content}
                  inputMode="decimal"
                  value={initial}
                  error={errors.initial}
                  onChange={(e) => setInitial(e.target.value)}
                />
                <Select
                  label={sk.add.unit}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as Unit)}
                  options={UNITS.map((u) => ({ value: u, label: sk.units[u] }))}
                />
              </div>
              <Switch label={sk.add.opened} checked={opened} onChange={setOpened} />
              <DateField
                label={sk.add.addedOn}
                value={addedOn}
                onChange={setAddedOn}
                today={today}
                allowNone={false}
                quickPicks={false}
              />
            </div>
          </Card>
        </Section>

        <div className={s.footer}>
          <Button type="submit" variant="primary" size="large" block icon="check">
            {sk.common.save}
          </Button>
        </div>
      </form>
    </Page>
  );
}
