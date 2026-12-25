import type { CSSProperties } from 'react';

/** Small layout helpers for content inside a Sheet. */
export const sheetStyles: Record<'stack' | 'h3' | 'chips' | 'actions', CSSProperties> = {
  stack: { display: 'flex', flexDirection: 'column', gap: 'var(--space-5)', paddingTop: 'var(--space-2)' },
  h3: {
    fontSize: 13,
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    color: 'var(--text-3)',
    marginBottom: 'var(--space-2)',
  },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' },
  actions: { display: 'flex', gap: 'var(--space-3)' },
};
