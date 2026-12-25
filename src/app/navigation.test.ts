import { afterEach, describe, expect, it, vi } from 'vitest';
import { goBack } from './navigation';

afterEach(() => window.history.replaceState(null, ''));

describe('goBack', () => {
  it('goes back when the previous entry is in the app', () => {
    window.history.replaceState({ idx: 2 }, '');
    const navigate = vi.fn();
    goBack(navigate);
    expect(navigate).toHaveBeenCalledWith(-1);
  });

  it('opens the fallback when the app was opened on this screen', () => {
    window.history.replaceState({ idx: 0 }, '');
    const navigate = vi.fn();
    goBack(navigate, '/history');
    expect(navigate).toHaveBeenCalledWith('/history', { replace: true });
  });
});
