import type { NavigateFunction } from 'react-router';

/** True when the previous history entry belongs to this app (React Router keeps `idx` in history.state). */
export function canGoBack(): boolean {
  const state = window.history.state as { idx?: unknown } | null;
  return typeof state?.idx === 'number' && state.idx > 0;
}

/**
 * Returns to the previous screen (keeping its filters and scroll position),
 * or opens `fallback` when the app was entered directly on this screen.
 */
export function goBack(navigate: NavigateFunction, fallback = '/'): void {
  if (canGoBack()) void navigate(-1);
  else void navigate(fallback, { replace: true });
}
