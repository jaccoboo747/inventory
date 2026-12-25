import { expiryState } from './expiry';
import type { IsoDate, Item } from './types';

type FefoFields = Pick<Item, 'expiresOn' | 'opened' | 'addedOn'>;

export type SortMode = 'expiry' | 'name' | 'added';

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** First-expired-first-out: expiresOn ascending (null last), opened first, older addedOn first. */
export function compareFefo(a: FefoFields, b: FefoFields): number {
  if (a.expiresOn !== b.expiresOn) {
    if (a.expiresOn === null) return 1;
    if (b.expiresOn === null) return -1;
    return cmpStr(a.expiresOn, b.expiresOn);
  }
  if (a.opened !== b.opened) return a.opened ? -1 : 1;
  return cmpStr(a.addedOn, b.addedOn);
}

const collator = new Intl.Collator('sk', { sensitivity: 'base', numeric: true });

/** Returns a new sorted array. */
export function sortItems<T extends FefoFields & Pick<Item, 'productId'>>(
  items: T[],
  mode: SortMode,
  nameOf: (productId: string) => string,
): T[] {
  const copy = [...items];
  switch (mode) {
    case 'expiry':
      return copy.sort(compareFefo);
    case 'name': {
      const names = new Map<string, string>();
      const name = (id: string): string => {
        let n = names.get(id);
        if (n === undefined) {
          n = nameOf(id);
          names.set(id, n);
        }
        return n;
      };
      return copy.sort(
        (a, b) => collator.compare(name(a.productId), name(b.productId)) || compareFefo(a, b),
      );
    }
    case 'added':
      return copy.sort((a, b) => cmpStr(b.addedOn, a.addedOn) || compareFefo(a, b));
  }
}

/** Expired and soon-expiring items, FEFO sorted ("Spotrebovať ako prvé"). */
export function useFirst<T extends FefoFields>(items: T[], today: IsoDate, warnDays: number): T[] {
  return items
    .filter((i) => {
      const s = expiryState(i.expiresOn, today, warnDays);
      return s === 'expired' || s === 'soon';
    })
    .sort(compareFefo);
}

/**
 * Alias of {@link useFirst}. Not a React hook: use this name inside
 * useMemo/callbacks so eslint-plugin-react-hooks does not flag the call.
 */
export const selectUseFirst = useFirst;
