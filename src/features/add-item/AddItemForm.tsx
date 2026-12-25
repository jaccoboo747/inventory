import { useMemo, useState, type FormEvent } from 'react';
import { getAddDefaults, setAddDefaults } from '../../app/preferences';
import { addStock, isShareableCode, newProductRef, type ProductInput, type SharedInput } from '../../data/repo';
import type { Ctx } from '../../data/repo';
import { categoryFromName } from '../../domain/categorize';
import { normalizeText, productMatches } from '../../domain/search';
import { parseQuantity, formatNumber } from '../../domain/quantity';
import { UNITS, type Category, type IsoDate, type Location, type Product, type Unit } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Chip, Segmented, Select, Stepper, TextInput } from '../../ui/Form';
import { Icon } from '../../ui/Icon';
import { DateField } from './DateField';
import s from './AddItem.module.css';

/** What the form starts from. */
export type ProductSeed =
  | { kind: 'existing'; product: Product }
  | {
      kind: 'new';
      name?: string;
      brand?: string;
      code?: string;
      quantity?: number;
      unit?: Unit;
      imageUrl?: string;
      /** Category suggestion by name (from the shared catalog). */
      categoryName?: string;
      source: 'off' | 'manual';
      notice?: { tone: 'info' | 'warn' | 'ok'; text: string };
    };

export interface AddItemFormProps {
  ctx: Ctx;
  seed: ProductSeed;
  products: Product[];
  categories: Category[];
  locations: Location[];
  today: IsoDate;
  /** Show "Save and scan next" as the primary action (quick mode). */
  quickMode?: boolean;
  onSaved: (result: { next: boolean; packages: number; productName: string; itemId?: string }) => void;
  onCancel?: () => void;
}

function defaultCategoryId(categories: Category[]): string {
  return (
    categories.find((c) => normalizeText(c.name) === 'ostatne')?.id ??
    categories[categories.length - 1]?.id ??
    ''
  );
}

export function AddItemForm({
  ctx,
  seed,
  products,
  categories,
  locations,
  today,
  quickMode,
  onSaved,
  onCancel,
}: AddItemFormProps) {
  const [openedAt] = useState(() => performance.now());
  const remembered = useMemo(() => getAddDefaults(), []);

  const [existing, setExisting] = useState<Product | null>(seed.kind === 'existing' ? seed.product : null);
  const seedNew = seed.kind === 'new' ? seed : undefined;

  const [name, setName] = useState(seedNew?.name ?? '');
  const [brand, setBrand] = useState(seedNew?.brand ?? '');
  const [code] = useState(seedNew?.code ?? '');
  const categoryByName = (hint: string | undefined) => {
    const h = hint ? normalizeText(hint) : '';
    return h ? categories.find((c) => normalizeText(c.name) === h)?.id : undefined;
  };
  // Suggested by the shared catalog or OFF; otherwise guessed from the name and
  // kept in step with it until the user picks a category.
  const seedCategory = categoryByName(seedNew?.categoryName);
  const [categoryId, setCategoryId] = useState(
    () => seedCategory ?? categoryByName(categoryFromName(seedNew?.name ?? '')) ?? defaultCategoryId(categories),
  );
  const [categoryPicked, setCategoryPicked] = useState(seedCategory !== undefined);
  const changeName = (value: string) => {
    setName(value);
    if (!categoryPicked) {
      setCategoryId(categoryByName(categoryFromName(value)) ?? defaultCategoryId(categories));
    }
  };

  const initialProduct = seed.kind === 'existing' ? seed.product : undefined;
  const pickLocation = (p?: Product) => {
    const candidates = [p?.defaultLocationId, remembered.locationId, locations[0]?.id];
    return candidates.find((id) => id && locations.some((l) => l.id === id)) ?? '';
  };
  const [locationId, setLocationId] = useState(() => pickLocation(initialProduct));
  const [packages, setPackages] = useState(1);
  const [opened, setOpened] = useState(false);
  const [qtyText, setQtyText] = useState(() =>
    formatNumber(initialProduct?.defaultQuantity ?? seedNew?.quantity ?? 1),
  );
  const [unit, setUnit] = useState<Unit>(initialProduct?.defaultUnit ?? seedNew?.unit ?? 'ks');
  const [expiresOn, setExpiresOn] = useState<IsoDate | null>(null);

  const [nameErr, setNameErr] = useState<string | null>(null);
  const [qtyErr, setQtyErr] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);

  const suggestions = useMemo(() => {
    if (existing || name.trim().length < 2) return [];
    return products.filter((p) => productMatches(p, name)).slice(0, 6);
  }, [existing, name, products]);

  const chooseExisting = (p: Product) => {
    setExisting(p);
    setLocationId(pickLocation(p));
    setQtyText(formatNumber(p.defaultQuantity));
    setUnit(p.defaultUnit);
    setNameErr(null);
  };

  const submit = (next: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    const qty = parseQuantity(qtyText);
    let ok = true;
    if (!existing && !name.trim()) {
      setNameErr(sk.add.nameRequired);
      ok = false;
    }
    if (qty === null || qty <= 0) {
      setQtyErr(sk.add.quantityInvalid);
      ok = false;
    }
    if (!ok || qty === null) return;

    let productId: string;
    let productName: string;
    let save: ProductInput | undefined;
    let share: SharedInput | undefined;
    if (existing) {
      productId = existing.id;
      productName = existing.name;
    } else {
      const trimmedCode = code.trim() || undefined;
      productId = newProductRef(ctx.hid, trimmedCode).id;
      productName = name.trim();
      save = {
        name: productName,
        brand: brand.trim() || undefined,
        code: trimmedCode,
        categoryId,
        defaultUnit: unit,
        defaultQuantity: qty,
        defaultLocationId: locationId || undefined,
        imageUrl: seedNew?.imageUrl,
        source: seedNew?.source ?? 'manual',
      };
      if (isShareableCode(trimmedCode)) {
        share = {
          name: productName,
          brand: save.brand,
          code: trimmedCode,
          defaultUnit: unit,
          defaultQuantity: qty,
          imageUrl: seedNew?.imageUrl,
          categoryName: categories.find((c) => c.id === categoryId)?.name,
        };
      }
    }

    const [itemId] = addStock(ctx, {
      product: { id: productId, name: productName, save },
      share,
      packages,
      quantityEach: qty,
      unit,
      locationId,
      addedOn: today,
      expiresOn,
      opened,
      durationMs: performance.now() - openedAt,
    });
    setAddDefaults({ locationId });
    onSaved({ next, packages, productName, itemId });
  };

  const notice = seedNew?.notice;

  return (
    <form className={s.form} onSubmit={submit(!!quickMode)} noValidate>
      {notice && (
        <p
          className={[s.notice, notice.tone === 'warn' && s.noticeWarn, notice.tone === 'ok' && s.noticeOk]
            .filter(Boolean)
            .join(' ')}
          role="status"
        >
          <Icon name={notice.tone === 'ok' ? 'check' : 'info'} size={18} />
          {notice.text}
        </p>
      )}

      {existing ? (
        <div className={s.productCard}>
          <span className={s.productThumb} aria-hidden="true">
            {existing.imageUrl ? (
              <img src={existing.imageUrl} alt="" referrerPolicy="no-referrer" />
            ) : (
              existing.name.charAt(0).toUpperCase()
            )}
          </span>
          <div className={s.productInfo}>
            <p className={s.productName}>{existing.name}</p>
            <p className={s.productMeta}>
              {[existing.brand, categories.find((c) => c.id === existing.categoryId)?.name]
                .filter(Boolean)
                .join(' · ') || sk.add.knownProduct}
            </p>
          </div>
          {seed.kind !== 'existing' && (
            <Button variant="ghost" size="small" onClick={() => setExisting(null)}>
              {sk.add.changeProduct}
            </Button>
          )}
        </div>
      ) : (
        <>
          <div>
            <TextInput
              label={sk.add.name}
              placeholder={sk.add.namePlaceholder}
              value={name}
              error={nameErr}
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="next"
              autoFocus={!name && !quickMode}
              onFocus={() => setNameFocused(true)}
              onBlur={() => window.setTimeout(() => setNameFocused(false), 150)}
              onChange={(e) => {
                changeName(e.target.value);
                if (nameErr) setNameErr(null);
              }}
              hint={!code ? sk.add.homemade : undefined}
            />
            {nameFocused && suggestions.length > 0 && (
              <ul className={s.suggest} aria-label={sk.add.pickExisting}>
                {suggestions.map((p) => (
                  <li key={p.id}>
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => chooseExisting(p)}>
                      <Icon name="box" size={18} />
                      <span>{p.name}</span>
                      {p.brand && <small>{p.brand}</small>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={s.grid2}>
            <TextInput label={sk.add.brand} value={brand} onChange={(e) => setBrand(e.target.value)} autoComplete="off" />
            <Select
              label={sk.add.category}
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setCategoryPicked(true);
              }}
              options={categories.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          {code && (
            <p className={s.hint}>
              {sk.add.code}: <code>{code}</code>
              {isShareableCode(code) && (
                <>
                  <br />
                  {sk.add.sharedNote}
                </>
              )}
            </p>
          )}
        </>
      )}

      <DateField value={expiresOn} onChange={setExpiresOn} today={today} autoFocus={false} />

      <div className={s.dateField}>
        <span className={s.label}>{sk.add.location}</span>
        <div className={s.locationChips} role="group" aria-label={sk.add.location}>
          {locations.map((l) => (
            <Chip key={l.id} pressed={l.id === locationId} onClick={() => setLocationId(l.id)}>
              {l.name}
            </Chip>
          ))}
        </div>
      </div>

      <div className={s.dateField}>
        <span className={s.label}>{sk.add.condition}</span>
        <Segmented<'new' | 'opened'>
          label={sk.add.condition}
          value={opened ? 'opened' : 'new'}
          onChange={(v) => setOpened(v === 'opened')}
          options={[
            { value: 'new', label: sk.add.conditionNew },
            { value: 'opened', label: sk.add.conditionOpened },
          ]}
        />
      </div>

      <div className={s.grid3}>
        <Stepper label={sk.add.packages} value={packages} min={1} max={50} onChange={setPackages} />
        <TextInput
          label={sk.add.content}
          inputMode="decimal"
          value={qtyText}
          error={qtyErr}
          onChange={(e) => {
            setQtyText(e.target.value);
            if (qtyErr) setQtyErr(null);
          }}
        />
        <Select
          label={sk.add.unit}
          value={unit}
          onChange={(e) => setUnit(e.target.value as Unit)}
          options={UNITS.map((u) => ({ value: u, label: sk.units[u] }))}
        />
      </div>

      <div className={s.footer}>
        {quickMode ? (
          <>
            <Button type="submit" variant="primary" size="large" block icon="scan">
              {sk.add.saveAndScan}
            </Button>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              {onCancel && (
                <Button variant="ghost" style={{ flex: 1 }} onClick={onCancel}>
                  {sk.common.cancel}
                </Button>
              )}
              <Button variant="secondary" style={{ flex: 1 }} onClick={() => submit(false)()}>
                {sk.add.save}
              </Button>
            </div>
          </>
        ) : (
          <Button type="submit" variant="primary" size="large" block icon="check">
            {sk.add.save}
          </Button>
        )}
      </div>
    </form>
  );
}
