import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NormalizedCode } from '../../domain/ean';

const detect = vi.fn<(source: unknown) => Promise<{ rawValue: string; format: string }[]>>();

vi.mock('./zxing', () => ({
  getDetector: () => Promise.resolve({ detect }),
}));

const { Scanner } = await import('./Scanner');

interface FakeTrack {
  stop: ReturnType<typeof vi.fn>;
  getCapabilities: () => { torch?: boolean };
  applyConstraints: ReturnType<typeof vi.fn>;
  addEventListener: () => void;
}

function fakeStream(torch = false) {
  const track: FakeTrack = {
    stop: vi.fn(),
    getCapabilities: () => (torch ? { torch: true } : {}),
    applyConstraints: vi.fn(async () => undefined),
    addEventListener: () => undefined,
  };
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, track };
}

function namedError(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

const getUserMedia = vi.fn<(c: MediaStreamConstraints) => Promise<MediaStream>>();

beforeEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1280 });
  detect.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  getUserMedia.mockReset();
  detect.mockReset();
  vi.restoreAllMocks();
});

describe('Scanner', () => {
  it('does not touch the camera until the user taps', async () => {
    render(<Scanner onDetected={() => undefined} />);
    expect(screen.getByRole('button', { name: /Zapnúť kameru/ })).toBeInTheDocument();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('starts the rear camera, shows torch only when supported, toggles it', async () => {
    const { stream, track } = fakeStream(true);
    getUserMedia.mockResolvedValue(stream);
    render(<Scanner onDetected={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));

    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    const torch = await screen.findByRole('button', { name: 'Zapnúť baterku' });
    await userEvent.click(torch);
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
    expect(screen.getByRole('button', { name: 'Vypnúť baterku' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides the torch when not supported', async () => {
    getUserMedia.mockResolvedValue(fakeStream(false).stream);
    render(<Scanner onDetected={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));
    await screen.findByText(/Namier kameru/);
    expect(screen.queryByRole('button', { name: /baterku/ })).not.toBeInTheDocument();
  });

  it('explains a denied permission', async () => {
    getUserMedia.mockRejectedValue(namedError('NotAllowedError'));
    render(<Scanner onDetected={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));
    expect(await screen.findByText(/Nastavenia → Safari → Kamera/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Prístup ku kamere je zamietnutý');
  });

  it('retries once without facingMode, then reports unavailable', async () => {
    getUserMedia.mockRejectedValue(namedError('OverconstrainedError'));
    render(<Scanner onDetected={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));
    expect(await screen.findByText('Kamera nie je dostupná', { selector: 'p:not([role])' })).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia.mock.calls[1]?.[0]).toEqual({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  });

  it('reports unavailable without mediaDevices (insecure context)', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    render(<Scanner onDetected={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Kamera nie je dostupná');
  });

  it('stops all tracks on unmount and when the page is hidden', async () => {
    const first = fakeStream();
    getUserMedia.mockResolvedValue(first.stream);
    const { unmount } = render(<Scanner onDetected={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));
    await screen.findByText(/Namier kameru/);

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(first.track.stop).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Zapnúť kameru/ })).toBeInTheDocument();
    visibility.mockRestore();

    const second = fakeStream();
    getUserMedia.mockResolvedValue(second.stream);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));
    await screen.findByText(/Namier kameru/);
    unmount();
    expect(second.track.stop).toHaveBeenCalled();
  });

  it('accepts a manually entered code', async () => {
    const onDetected = vi.fn<(c: NormalizedCode) => void>();
    render(<Scanner onDetected={onDetected} />);
    await userEvent.click(screen.getByRole('button', { name: 'Zadať kód ručne' }));
    await userEvent.click(screen.getByRole('button', { name: 'Použiť kód' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Zadaj kód.');
    await userEvent.type(screen.getByLabelText('Kód z obalu'), '1234 5670');
    await userEvent.click(screen.getByRole('button', { name: 'Použiť kód' }));
    expect(onDetected).toHaveBeenCalledWith({ code: '12345670', kind: 'gtin', valid: true });
  });

  it('reports a detected code once until the parent un-pauses', async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    detect.mockResolvedValue([{ rawValue: '5901234123457', format: 'ean_13' }]);
    const onDetected = vi.fn<(c: NormalizedCode) => void>();
    const { rerender } = render(<Scanner onDetected={onDetected} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));

    await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(1));
    expect(onDetected).toHaveBeenCalledWith({ code: '5901234123457', kind: 'gtin', valid: true });
    // Keeps detecting the same code, but does not report it again.
    await waitFor(() => expect(detect.mock.calls.length).toBeGreaterThan(3));
    expect(onDetected).toHaveBeenCalledTimes(1);

    rerender(<Scanner onDetected={onDetected} paused />);
    expect(screen.getByRole('status')).toHaveTextContent('Načítaný kód 5901234123457');
    rerender(<Scanner onDetected={onDetected} paused={false} />);
    await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(2));
  });

  it('passes QR text through without opening it', async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    detect.mockResolvedValue([{ rawValue: 'https://evil.example/x', format: 'qr_code' }]);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const onDetected = vi.fn<(c: NormalizedCode) => void>();
    render(<Scanner onDetected={onDetected} />);
    await userEvent.click(screen.getByRole('button', { name: /Zapnúť kameru/ }));
    await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(1));
    expect(onDetected.mock.calls[0]?.[0].kind).toBe('text');
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
