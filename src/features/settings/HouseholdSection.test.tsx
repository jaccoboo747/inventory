import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionContext, type SessionApi } from '../../app/session-context';
import type { HouseholdInfo } from '../../data/repo';
import { ToastContext } from '../../ui/toast-context';

const addMember = vi.fn();
const removeMember = vi.fn();
const switchHousehold = vi.fn(() => Promise.resolve());
let households: HouseholdInfo[] = [];
vi.mock('../../data/repo', () => ({
  addMember: (...a: unknown[]) => addMember(...a),
  removeMember: (...a: unknown[]) => removeMember(...a),
  switchHousehold: (...a: unknown[]) => switchHousehold(...(a as [])),
  subscribeMyHouseholds: (_email: string, cb: (rows: HouseholdInfo[]) => void) => {
    cb(households);
    return () => undefined;
  },
}));

const { HouseholdSection } = await import('./HouseholdSection');

const ME = { uid: 'u-me', email: 'ja@gmail.com', displayName: 'Ja' };
const own: HouseholdInfo = { id: 'u-me', name: 'Moja domácnosť', ownerId: 'u-me', memberEmails: ['ja@gmail.com', 'k@gmail.com'] };
const theirs: HouseholdInfo = { id: 'u-x', name: 'Moja domácnosť', ownerId: 'u-x', memberEmails: ['x@gmail.com', 'ja@gmail.com'] };

function setup(hid: string) {
  const retry = vi.fn();
  const toast = vi.fn();
  const share = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  const api = {
    session: { status: 'ready', user: ME, hid, householdName: 'Moja domácnosť' },
    retry,
    markDenied: () => undefined,
  } as unknown as SessionApi;
  render(
    <ToastContext.Provider value={toast}>
      <SessionContext.Provider value={api}>
        <HouseholdSection />
      </SessionContext.Provider>
    </ToastContext.Provider>,
  );
  return { user: userEvent.setup(), retry, toast, share };
}

beforeEach(() => {
  vi.clearAllMocks();
  households = [own, theirs];
});

describe('HouseholdSection', () => {
  it('owner invites a member and gets a share sheet with the invitation', async () => {
    const { user, share, toast } = setup('u-me');
    await user.type(screen.getByLabelText('Pozvať e-mailom'), ' Nova@Gmail.com ');
    await user.click(screen.getByRole('button', { name: 'Pozvať' }));
    expect(addMember).toHaveBeenCalledWith('u-me', 'nova@gmail.com');
    expect(toast).toHaveBeenCalledWith('Pozvaný: nova@gmail.com');
    const shared = (share.mock.calls[0] as unknown as [{ text: string }])[0];
    expect(shared.text).toContain('nova@gmail.com');
    expect(shared.text).toContain(window.location.origin);
  });

  it('rejects invalid and duplicate e-mails', async () => {
    const { user } = setup('u-me');
    const input = screen.getByLabelText('Pozvať e-mailom');
    await user.type(input, 'nieco');
    await user.click(screen.getByRole('button', { name: 'Pozvať' }));
    expect(screen.getByText('Zadaj platný e-mail.')).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, 'K@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Pozvať' }));
    expect(screen.getByText('Tento e-mail už je členom.')).toBeInTheDocument();
    expect(addMember).not.toHaveBeenCalled();
  });

  it('owner removes a member with undo, but never themselves', async () => {
    const { user, toast } = setup('u-me');
    expect(screen.queryByRole('button', { name: 'Odobrať: ja@gmail.com' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Odobrať: k@gmail.com' }));
    expect(removeMember).toHaveBeenCalledWith('u-me', 'k@gmail.com');
    const opts = toast.mock.calls[0]![1] as { action: { onClick: () => void } };
    opts.action.onClick();
    expect(addMember).toHaveBeenCalledWith('u-me', 'k@gmail.com');
  });

  it('member sees members read-only and can switch back to the own household', async () => {
    const { user, retry } = setup('u-x');
    expect(screen.queryByLabelText('Pozvať e-mailom')).toBeNull();
    expect(screen.getByText('Členov pozýva a odoberá vlastník domácnosti.')).toBeInTheDocument();
    const ownRow = screen.getByText('Moja domácnosť (vlastná)').closest('div')!.parentElement!;
    await user.click(within(ownRow).getByRole('button', { name: 'Prepnúť' }));
    expect(switchHousehold).toHaveBeenCalledWith('u-me', 'u-me');
    await vi.waitFor(() => expect(retry).toHaveBeenCalled());
  });
});
