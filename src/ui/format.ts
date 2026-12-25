import { formatDateSk, isIsoDate } from '../domain/dates';

/** Never throws on a malformed stored date. */
export function fmtDate(iso: string | null | undefined): string {
  return iso && isIsoDate(iso) ? formatDateSk(iso) : '—';
}

export function fmtDateTime(ms: number | null): string {
  if (ms === null) return '…';
  return new Intl.DateTimeFormat('sk-SK', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}
