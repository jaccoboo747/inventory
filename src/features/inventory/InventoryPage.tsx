import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useToday } from '../../app/hooks';
import { useWarnDays } from '../../app/preferences';
import { useStore } from '../../app/store-context';
import { expiryState } from '../../domain/expiry';
import { selectUseFirst, sortItems, type SortMode } from '../../domain/fefo';
import { groupItems } from '../../domain/grouping';
import { filterItems } from '../../domain/search';
import { sk } from '../../i18n/sk';
import { Button, IconButton } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Card, EmptyState, Page, Section, pageStyles } from '../../ui/Page';
import { FiltersSheet, type FilterState } from './FiltersSheet';
import { ItemRow } from './ItemRow';
import s from './Inventory.module.css';

const URGENT_PREVIEW = 5;
const SORTS: SortMode[] = ['expiry', 'name', 'added'];

function useSessionFlag(key: string): [boolean, (v: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      return sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  const set = (v: boolean) => {
    setValue(v);
    try {
      if (v) sessionStorage.setItem(key, '1');
      else sessionStorage.removeItem(key);
    } catch {
      // Private mode without storage: the flag just is not remembered.
    }
  };
  return [value, set];
}

function useFilterParams() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const sortParam = params.get('sort') as SortMode | null;
  const filters: FilterState = {
    categoryIds: params.getAll('cat'),
    locationIds: params.getAll('loc'),
    sort: sortParam && SORTS.includes(sortParam) ? sortParam : 'expiry',
  };
  const update = (q: string, f: FilterState) => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    f.categoryIds.forEach((c) => next.append('cat', c));
    f.locationIds.forEach((l) => next.append('loc', l));
    if (f.sort !== 'expiry') next.set('sort', f.sort);
    setParams(next, { replace: true });
  };
  return { query, filters, update };
}

export function InventoryPage() {
  const store = useStore();
  const today = useToday();
  const [warnDays] = useWarnDays();
  const { query, filters, update } = useFilterParams();
  const [sheetOpen, setSheetOpen] = useState(false);
  // Kept for the session so the list keeps its height when coming back to it.
  const [showAllUrgent, setShowAllUrgent] = useSessionFlag('inventory.showAllUrgent');

  const { items, productsById, locationsById, categoriesById, productName } = store;

  const urgent = useMemo(() => groupItems(selectUseFirst(items, today, warnDays)), [items, today, warnDays]);

  const stats = useMemo(() => {
    let soon = 0;
    let expired = 0;
    const locs = new Set<string>();
    for (const it of items) {
      const st = expiryState(it.expiresOn, today, warnDays);
      if (st === 'soon') soon++;
      if (st === 'expired') expired++;
      locs.add(it.locationId);
    }
    return { soon, expired, locations: locs.size };
  }, [items, today, warnDays]);

  const counts = useMemo(() => {
    const category = new Map<string, number>();
    const location = new Map<string, number>();
    for (const it of items) {
      location.set(it.locationId, (location.get(it.locationId) ?? 0) + 1);
      const c = productsById.get(it.productId)?.categoryId;
      if (c) category.set(c, (category.get(c) ?? 0) + 1);
    }
    return { category, location };
  }, [items, productsById]);

  const catKey = filters.categoryIds.join('|');
  const locKey = filters.locationIds.join('|');
  const sort = filters.sort;
  const groups = useMemo(() => {
    const filtered = filterItems(items, productsById, {
      query,
      categoryIds: catKey ? catKey.split('|') : [],
      locationIds: locKey ? locKey.split('|') : [],
    });
    return groupItems(sortItems(filtered, sort, productName));
  }, [items, productsById, query, catKey, locKey, sort, productName]);

  const activeFilterCount = filters.categoryIds.length + filters.locationIds.length;
  const hasAnyItems = items.length > 0;

  const rowProps = (g: (typeof groups)[number]) => ({
    group: g,
    product: productsById.get(g.productId),
    locationName: locationsById.get(g.locationId)?.name,
    today,
    warnDays,
  });

  return (
    <Page title={sk.inventory.title}>
      {!store.loaded ? (
        <p style={{ color: 'var(--text-3)', padding: 'var(--space-5) 0' }}>{sk.common.loading}</p>
      ) : !hasAnyItems ? (
        <EmptyState icon="leaf" title={sk.inventory.emptyTitle} text={sk.inventory.emptyText}>
          <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', justifyContent: 'center' }}>
            <Link to="/scan" style={{ textDecoration: 'none' }}>
              <Button variant="primary" size="large" icon="scan" tabIndex={-1}>
                {sk.inventory.scan}
              </Button>
            </Link>
            <Link to="/add" style={{ textDecoration: 'none' }}>
              <Button variant="secondary" size="large" icon="plus" tabIndex={-1}>
                {sk.inventory.addManual}
              </Button>
            </Link>
          </div>
        </EmptyState>
      ) : (
        <>
          <div className={s.stats}>
            <div className={s.stat}>
              <span className={s.statValue}>{items.length}</span>
              <span className={s.statLabel}>{sk.inventory.statItems}</span>
            </div>
            <div
              className={[s.stat, stats.expired ? s.statDanger : stats.soon ? s.statWarn : ''].join(' ')}
            >
              <span className={s.statValue}>{stats.soon + stats.expired}</span>
              <span className={s.statLabel}>
                {sk.inventory.statSoon}
                {stats.expired > 0 && ` · ${stats.expired} po dátume`}
              </span>
            </div>
            <div className={s.stat}>
              <span className={s.statValue}>{stats.locations}</span>
              <span className={s.statLabel}>{sk.inventory.statLocations}</span>
            </div>
          </div>

          <Section title={sk.inventory.useFirst}>
            <Card className={urgent.length ? s.urgent : undefined}>
              {urgent.length === 0 ? (
                <div className={s.urgentEmpty}>
                  <Icon name="check" />
                  {sk.inventory.useFirstEmpty}
                </div>
              ) : (
                <>
                  <ul className={pageStyles.list}>
                    {(showAllUrgent ? urgent : urgent.slice(0, URGENT_PREVIEW)).map((g) => (
                      <li key={g.key}>
                        <ItemRow {...rowProps(g)} />
                      </li>
                    ))}
                  </ul>
                  {urgent.length > URGENT_PREVIEW && (
                    <button type="button" className={s.more} onClick={() => setShowAllUrgent(!showAllUrgent)}>
                      {showAllUrgent ? 'Zobraziť menej' : `Zobraziť všetky (${urgent.length})`}
                    </button>
                  )}
                </>
              )}
            </Card>
          </Section>

          <Section title={sk.inventory.all}>
            <div className={s.searchRow}>
              <label className={s.search}>
                <span className="visually-hidden">{sk.inventory.search}</span>
                <Icon name="search" size={20} />
                <input
                  type="search"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  placeholder={sk.inventory.search}
                  value={query}
                  onChange={(e) => update(e.target.value, filters)}
                />
                {query && (
                  <IconButton
                    className={s.clear}
                    icon="x"
                    label={sk.inventory.clearSearch}
                    onClick={() => update('', filters)}
                  />
                )}
              </label>
              <button
                type="button"
                className={s.filterBtn}
                data-active={activeFilterCount > 0 || filters.sort !== 'expiry'}
                aria-label={`${sk.inventory.filters}${activeFilterCount ? ` (${activeFilterCount})` : ''}`}
                onClick={() => setSheetOpen(true)}
              >
                <Icon name="filter" />
                {activeFilterCount > 0 && <span className={s.dot}>{activeFilterCount}</span>}
              </button>
            </div>

            {activeFilterCount > 0 && (
              <div className={s.activeFilters}>
                {filters.locationIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={s.filterChip}
                    onClick={() =>
                      update(query, { ...filters, locationIds: filters.locationIds.filter((x) => x !== id) })
                    }
                    aria-label={`Zrušiť filter ${locationsById.get(id)?.name ?? ''}`}
                  >
                    <Icon name="pin" size={15} />
                    {locationsById.get(id)?.name ?? '—'}
                    <Icon name="x" size={16} />
                  </button>
                ))}
                {filters.categoryIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={s.filterChip}
                    onClick={() =>
                      update(query, { ...filters, categoryIds: filters.categoryIds.filter((x) => x !== id) })
                    }
                    aria-label={`Zrušiť filter ${categoriesById.get(id)?.name ?? ''}`}
                  >
                    <Icon name="tag" size={15} />
                    {categoriesById.get(id)?.name ?? '—'}
                    <Icon name="x" size={16} />
                  </button>
                ))}
              </div>
            )}

            <div className={s.listMeta}>
              <span>{sk.inventory.count(groups.reduce((n, g) => n + g.count, 0))}</span>
              <span>
                {filters.sort === 'expiry'
                  ? sk.inventory.sortExpiry
                  : filters.sort === 'name'
                    ? sk.inventory.sortName
                    : sk.inventory.sortAdded}
              </span>
            </div>

            {groups.length === 0 ? (
              <EmptyState icon="search" title={sk.inventory.noResults}>
                <Button variant="soft" onClick={() => update('', { ...filters, categoryIds: [], locationIds: [] })}>
                  {sk.inventory.clearFilters}
                </Button>
              </EmptyState>
            ) : (
              <Card>
                <ul className={pageStyles.list}>
                  {groups.map((g) => (
                    <li key={g.key}>
                      <ItemRow {...rowProps(g)} />
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </Section>
        </>
      )}

      <div className={s.fabs}>
        <Link to="/add" className={s.fabSmall} aria-label={sk.inventory.addManual} title={sk.inventory.addManual}>
          <Icon name="plus" size={24} />
        </Link>
        <Link to="/scan" className={s.fab}>
          <Icon name="scan" size={24} />
          {sk.inventory.scan}
        </Link>
      </div>

      <FiltersSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        value={filters}
        onChange={(f) => update(query, f)}
        categories={store.categories}
        locations={store.locations}
        counts={counts}
      />
    </Page>
  );
}
