import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

export type CameraState = 'idle' | 'starting' | 'running' | 'denied' | 'unavailable' | 'error';

export interface UseCamera {
  videoRef: RefObject<HTMLVideoElement | null>;
  state: CameraState;
  /** Starts the rear camera. Call only from a user gesture (or when permission was already granted). */
  start: () => Promise<void>;
  /** Stops all tracks and returns to 'idle'. */
  stop: () => void;
  torchSupported: boolean;
  torchOn: boolean;
  setTorch: (on: boolean) => Promise<void>;
}

const SIZE = { width: { ideal: 1280 }, height: { ideal: 720 } } as const;

const PRIMARY: MediaStreamConstraints = {
  video: { facingMode: { ideal: 'environment' }, ...SIZE },
  audio: false,
};

// Fallback for devices that reject the facingMode constraint.
const FALLBACK: MediaStreamConstraints = { video: { ...SIZE }, audio: false };

function errorName(err: unknown): string {
  return typeof err === 'object' && err !== null && 'name' in err && typeof err.name === 'string'
    ? err.name
    : '';
}

function isDenied(err: unknown): boolean {
  const name = errorName(err);
  return name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError';
}

function isMissing(err: unknown): boolean {
  const name = errorName(err);
  return (
    name === 'NotFoundError' ||
    name === 'OverconstrainedError' ||
    name === 'DevicesNotFoundError' ||
    name === 'ConstraintNotSatisfiedError'
  );
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => t.stop());
}

function hasTorch(track: MediaStreamTrack | undefined): boolean {
  if (!track || typeof track.getCapabilities !== 'function') return false;
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: unknown };
    return caps.torch === true || (Array.isArray(caps.torch) && caps.torch.includes(true));
  } catch {
    return false;
  }
}

async function acquire(): Promise<MediaStream> {
  const md = navigator.mediaDevices;
  try {
    return await md.getUserMedia(PRIMARY);
  } catch (err) {
    if (!isMissing(err)) throw err;
    return md.getUserMedia(FALLBACK);
  }
}

export function useCamera(): UseCamera {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Bumped on every start/stop; a pending start whose id is stale discards its stream.
  const generationRef = useRef(0);
  const startingRef = useRef(false);
  const [state, setState] = useState<CameraState>('idle');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const release = useCallback(() => {
    generationRef.current += 1;
    startingRef.current = false;
    stopStream(streamRef.current);
    streamRef.current = null;
    const video = videoRef.current;
    if (video) video.srcObject = null;
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const stop = useCallback(() => {
    release();
    setState('idle');
  }, [release]);

  const start = useCallback(async () => {
    if (streamRef.current || startingRef.current) return;
    release();
    const generation = generationRef.current;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      // Missing API = insecure context (http) or a very old browser.
      setState('unavailable');
      return;
    }

    startingRef.current = true;
    setState('starting');
    let stream: MediaStream;
    try {
      stream = await acquire();
    } catch (err) {
      if (generation !== generationRef.current) return;
      startingRef.current = false;
      setState(isDenied(err) ? 'denied' : isMissing(err) ? 'unavailable' : 'error');
      return;
    }

    if (generation !== generationRef.current) {
      // Stopped, unmounted or hidden while the permission prompt was open.
      stopStream(stream);
      return;
    }

    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    track?.addEventListener('ended', () => {
      if (streamRef.current === stream) stop();
    });

    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // autoplay attribute + muted normally handles this; ignore AbortError on fast stop.
      }
    }
    if (generation !== generationRef.current) return;

    startingRef.current = false;
    setTorchSupported(hasTorch(track));
    setState('running');
  }, [release, stop]);

  const setTorch = useCallback(async (on: boolean) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorchOn(on);
    } catch {
      setTorchOn(false);
    }
  }, []);

  // Always release the camera when the page is hidden, closed or the component unmounts.
  useEffect(() => {
    // Only an active or pending camera is reset; an error message stays visible.
    const stopIfActive = () => {
      if (streamRef.current || startingRef.current) stop();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stopIfActive();
    };
    const onPageHide = stopIfActive;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      release();
    };
  }, [stop, release]);

  return { videoRef, state, start, stop, torchSupported, torchOn, setTorch };
}
