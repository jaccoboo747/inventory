import { useEffect, useState } from 'react';
import type { Sub } from '../data/repo';

/** Subscribes to a repository query; `sub` must be memoized by the caller. */
export function useSubscription<T>(sub: Sub<T>): { rows: T[]; loaded: boolean; error: unknown } {
  const [state, setState] = useState<{ rows: T[]; loaded: boolean; error: unknown; sub: Sub<T> }>({
    rows: [],
    loaded: false,
    error: null,
    sub,
  });
  // Reset when the query changes (derived state, avoids an effect-driven reset).
  if (state.sub !== sub) setState({ rows: [], loaded: false, error: null, sub });
  useEffect(
    () =>
      sub(
        (rows) => setState({ rows, loaded: true, error: null, sub }),
        (error) => setState((s) => ({ ...s, loaded: true, error })),
      ),
    [sub],
  );
  return state;
}
