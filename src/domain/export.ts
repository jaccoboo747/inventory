import { formatDateSk, isIsoDate } from './dates';
import { formatNumber } from './quantity';
import type { Category, InventoryEvent, Item, ItemStatus, Location, Product } from './types';

const BOM = '\uFEFF';
const SEP = ';';
const EOL = '\r\n';

/** Characters that make spreadsheet apps treat a cell as a formula. */
const FORMULA_START_RE = /^[=+\-@\t\r]/;
const NEEDS_QUOTES_RE = /[;"\r\n]/;

/** Escapes one CSV cell (';' separator), neutralising formula injection. */
export function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s: string;
  if (typeof v === 'string') {
    s = FORMULA_START_RE.test(v) ? `'${v}` : v;
  } else if (typeof v === 'number') {
    s = Number.isFinite(v) ? formatNumber(v) : '';
  } else if (typeof v === 'boolean' || typeof v === 'bigint') {
    s = String(v);
  } else if (v instanceof Date) {
    s = Number.isNaN(v.getTime()) ? '' : v.toISOString();
  } else {
    s = JSON.stringify(v) ?? '';
    if (FORMULA_START_RE.test(s)) s = `'${s}`;
  }
  return NEEDS_QUOTES_RE.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** UTF-8 BOM + ';'-separated rows with CRLF line endings (Slovak Excel friendly). */
export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvEscape).join(SEP));
  return BOM + lines.join(EOL) + EOL;
}

const STATUS_SK: Record<ItemStatus, string> = {
  active: 'aktívne',
  consumed: 'spotrebované',
  discarded: 'vyhodené',
};

function dateSk(iso: string | null): string {
  return iso !== null && isIsoDate(iso) ? formatDateSk(iso) : (iso ?? '');
}

export const ITEMS_CSV_HEADER = [
  'Názov',
  'Značka',
  'Kód',
  'Kategória',
  'Lokácia',
  'Množstvo',
  'Pôvodné množstvo',
  'Jednotka',
  'Otvorené',
  'Pridané',
  'Spotrebovať do',
  'Stav',
];

export function itemsToCsv(
  items: Item[],
  products: Map<string, Product>,
  categories: Map<string, Category>,
  locations: Map<string, Location>,
): string {
  const rows = items.map((i) => {
    const p = products.get(i.productId);
    return [
      p?.name ?? '',
      p?.brand ?? '',
      p?.code ?? '',
      (p && categories.get(p.categoryId)?.name) ?? '',
      locations.get(i.locationId)?.name ?? '',
      i.quantity,
      i.initialQuantity,
      i.unit,
      i.opened ? 'áno' : 'nie',
      dateSk(i.addedOn),
      dateSk(i.expiresOn),
      STATUS_SK[i.status] ?? i.status,
    ];
  });
  return toCsv(ITEMS_CSV_HEADER, rows);
}

export interface JsonExportData {
  exportedAt: string;
  household: { id: string; name: string };
  products: Product[];
  items: Item[];
  categories: Category[];
  locations: Location[];
  events: InventoryEvent[];
}

export const JSON_EXPORT_FORMAT = 'domaci-inventar-export';
export const JSON_EXPORT_VERSION = 1;

/** Pretty-printed full backup. */
export function buildJsonExport(data: JsonExportData): string {
  return JSON.stringify(
    {
      format: JSON_EXPORT_FORMAT,
      version: JSON_EXPORT_VERSION,
      exportedAt: data.exportedAt,
      household: { id: data.household.id, name: data.household.name },
      categories: data.categories,
      locations: data.locations,
      products: data.products,
      items: data.items,
      events: data.events,
    },
    null,
    2,
  );
}
