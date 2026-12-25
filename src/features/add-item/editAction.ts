import type { NavigateFunction } from 'react-router';
import { sk } from '../../i18n/sk';
import type { ToastOptions } from '../../ui/toast-context';

/** `?focus=` value that opens the edit form on the remaining amount. */
export const REMAINING = 'remaining';

/** Toast action after adding: jump to the new item's edit form, e.g. to set how much is used up. */
export function editAction(navigate: NavigateFunction, itemId: string | undefined): ToastOptions | undefined {
  if (!itemId) return undefined;
  return { action: { label: sk.common.edit, onClick: () => void navigate(`/item/${itemId}/edit?focus=${REMAINING}`) } };
}
