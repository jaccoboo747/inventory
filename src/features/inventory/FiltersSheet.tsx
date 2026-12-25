import type { SortMode } from '../../domain/fefo';
import type { NamedOrdered } from '../../domain/types';
import { sk } from '../../i18n/sk';
import { Button } from '../../ui/Button';
import { Chip, Segmented } from '../../ui/Form';
import { sheetStyles } from '../../ui/sheet-styles';
import { Sheet } from '../../ui/Sheet';

export interface FilterState {
  categoryIds: string[];
  locationIds: string[];
  sort: SortMode;
}

function toggle(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export function FiltersSheet({
  open,
  onClose,
  value,
  onChange,
  categories,
  locations,
  counts,
}: {
  open: boolean;
  onClose: () => void;
  value: FilterState;
  onChange: (v: FilterState) => void;
  categories: NamedOrdered[];
  locations: NamedOrdered[];
  counts?: { category: Map<string, number>; location: Map<string, number> };
}) {
  const label = (t: NamedOrdered, m?: Map<string, number>) => {
    const n = m?.get(t.id);
    return n ? `${t.name} ${n}` : t.name;
  };
  return (
    <Sheet open={open} onClose={onClose} title={sk.inventory.filters}>
      <div style={sheetStyles.stack}>
        <div>
          <h3 style={sheetStyles.h3}>{sk.inventory.sort}</h3>
          <Segmented<SortMode>
            label={sk.inventory.sort}
            value={value.sort}
            onChange={(sort) => onChange({ ...value, sort })}
            options={[
              { value: 'expiry', label: sk.inventory.sortExpiryShort },
              { value: 'name', label: sk.inventory.sortNameShort },
              { value: 'added', label: sk.inventory.sortAddedShort },
            ]}
          />
        </div>
        <div>
          <h3 style={sheetStyles.h3}>{sk.inventory.location}</h3>
          <div style={sheetStyles.chips}>
            {locations.map((l) => (
              <Chip
                key={l.id}
                pressed={value.locationIds.includes(l.id)}
                onClick={() => onChange({ ...value, locationIds: toggle(value.locationIds, l.id) })}
              >
                {label(l, counts?.location)}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <h3 style={sheetStyles.h3}>{sk.inventory.category}</h3>
          <div style={sheetStyles.chips}>
            {categories.map((c) => (
              <Chip
                key={c.id}
                pressed={value.categoryIds.includes(c.id)}
                onClick={() => onChange({ ...value, categoryIds: toggle(value.categoryIds, c.id) })}
              >
                {label(c, counts?.category)}
              </Chip>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
          <Button
            variant="secondary"
            size="large"
            style={{ flex: 1 }}
            onClick={() => onChange({ ...value, categoryIds: [], locationIds: [] })}
          >
            {sk.inventory.clearFilters}
          </Button>
          <Button variant="primary" size="large" style={{ flex: 1 }} onClick={onClose}>
            {sk.common.confirm}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
