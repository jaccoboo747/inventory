import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { BarcodeDetector } from 'barcode-detector/ponyfill';
import { normalizeManualCode, normalizeScannedCode } from '../../domain/ean';
import type { NormalizedCode } from '../../domain/ean';
import { beep, unlockAudio, vibrate } from './feedback';
import { scannerText as t } from './strings';
import { useCamera } from './useCamera';
import { getDetector } from './zxing';
import styles from './Scanner.module.css';

export interface ScannerProps {
  /** Called once per newly seen code (camera) or on manual submit. Never opens URLs. */
  onDetected: (code: NormalizedCode) => void;
  /** While true, detection stops (the stream keeps running for a fast continue). */
  paused?: boolean;
  /** Start the camera on mount; use only when the user already granted access this session. */
  autoStart?: boolean;
  className?: string;
}

/** ~8 detections per second, never concurrent. */
const FRAME_MS = 125;
const FLASH_MS = 600;
const MAX_SHOWN_CODE = 48;

function shortCode(code: string): string {
  return code.length > MAX_SHOWN_CODE ? `${code.slice(0, MAX_SHOWN_CODE - 1)}…` : code;
}

async function cameraPermissionDenied(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: 'camera' as PermissionName });
    return status?.state === 'denied';
  } catch {
    return false; // 'camera' not queryable (e.g. Firefox)
  }
}

export function Scanner({ onDetected, paused = false, autoStart = false, className }: ScannerProps) {
  const camera = useCamera();
  const { videoRef, state, start, torchSupported, torchOn, setTorch } = camera;

  const [detector, setDetector] = useState<BarcodeDetector | null>(null);
  const [detectorFailed, setDetectorFailed] = useState(false);
  const [detectorAttempt, setDetectorAttempt] = useState(0);

  const [lastDetected, setLastDetected] = useState<NormalizedCode | null>(null);
  const [flash, setFlash] = useState(false);
  const lastCodeRef = useRef<string | null>(null);
  const flashTimerRef = useRef<number | undefined>(undefined);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualValue, setManualValue] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [textKeyboard, setTextKeyboard] = useState(false);
  const inputId = useId();
  const errorId = useId();

  const running = state === 'running';

  // Load the WASM detector as soon as the scanner is shown (precached, works offline).
  useEffect(() => {
    let cancelled = false;
    getDetector().then(
      (d) => {
        if (!cancelled) setDetector(d);
      },
      () => {
        if (!cancelled) setDetectorFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [detectorAttempt]);

  // Optional auto start (the "save and scan next" flow).
  useEffect(() => {
    if (!autoStart) return;
    let cancelled = false;
    void cameraPermissionDenied().then((denied) => {
      if (!cancelled && !denied) void start();
    });
    return () => {
      cancelled = true;
    };
  }, [autoStart, start]);

  // A new round starts when the parent un-pauses: the same code may be scanned again.
  const prevPausedRef = useRef(paused);
  useEffect(() => {
    if (prevPausedRef.current && !paused) lastCodeRef.current = null;
    prevPausedRef.current = paused;
  }, [paused]);

  useEffect(
    () => () => {
      window.clearTimeout(flashTimerRef.current);
    },
    [],
  );

  const handleHit = useEffectEvent((raw: string, format: string) => {
    const normalized = normalizeScannedCode(raw, format);
    if (normalized.code === '' || normalized.code === lastCodeRef.current) return;
    lastCodeRef.current = normalized.code;
    beep();
    vibrate();
    setLastDetected(normalized);
    setFlash(true);
    window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlash(false), FLASH_MS);
    onDetected(normalized);
  });

  // Detection loop: one detect() at a time, throttled, only with a decodable frame.
  useEffect(() => {
    if (!detector || state !== 'running' || paused) return;
    let cancelled = false;
    let timer: number | undefined;

    const tick = async () => {
      const startedAt = performance.now();
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const results = await detector.detect(video);
          if (cancelled) return;
          const hit = results.find((r) => r.rawValue.trim() !== '');
          if (hit) handleHit(hit.rawValue, hit.format);
        } catch {
          // Transient decode errors (e.g. frame not ready) are ignored.
        }
      }
      if (cancelled) return;
      const wait = Math.max(0, FRAME_MS - (performance.now() - startedAt));
      timer = window.setTimeout(() => void tick(), wait);
    };

    timer = window.setTimeout(() => void tick(), 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detector, state, paused, videoRef]);

  const onStartClick = () => {
    unlockAudio();
    void start();
  };

  const onRetryDetector = () => {
    unlockAudio();
    setDetectorFailed(false);
    setDetectorAttempt((n) => n + 1);
  };

  const onManualSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    unlockAudio();
    const normalized = normalizeManualCode(manualValue);
    if (normalized.code === '') {
      setManualError(t.manualEmpty);
      return;
    }
    lastCodeRef.current = normalized.code;
    setLastDetected(normalized);
    setManualValue('');
    setManualError(null);
    setManualOpen(false);
    onDetected(normalized);
  };

  let status: string;
  if (state === 'starting') status = t.starting;
  else if (state === 'denied') status = t.deniedTitle;
  else if (state === 'unavailable') status = t.unavailableTitle;
  else if (state === 'error') status = t.errorTitle;
  else if (state === 'idle') status = '';
  else if (detectorFailed) status = t.detectorErrorTitle;
  else if (!detector) status = t.loadingDetector;
  else if (lastDetected && (paused || flash)) {
    status = t.detected(shortCode(lastDetected.code));
    if (lastDetected.kind === 'gtin' && !lastDetected.valid) status += `. ${t.invalidCheckDigit}`;
  } else if (paused) status = t.paused;
  else status = t.aim;

  const rootClass = [styles.root, className].filter(Boolean).join(' ');
  const frameClass = [styles.frame, flash && styles.frameFlash, paused && styles.framePaused]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClass} onPointerDown={unlockAudio}>
      <div className={styles.viewport} role="group" aria-label={t.viewportLabel}>
        <video
          ref={videoRef}
          className={running ? styles.video : `${styles.video} ${styles.videoHidden}`}
          playsInline
          muted
          autoPlay
          disablePictureInPicture
          aria-hidden="true"
        />

        {running && (
          <div className={styles.overlay} aria-hidden="true">
            <div className={frameClass}>
              <span className={`${styles.corner} ${styles.cornerTl}`} />
              <span className={`${styles.corner} ${styles.cornerTr}`} />
              <span className={`${styles.corner} ${styles.cornerBl}`} />
              <span className={`${styles.corner} ${styles.cornerBr}`} />
              {detector && !paused && <span className={styles.scanline} />}
            </div>
          </div>
        )}

        {running && torchSupported && (
          <button
            type="button"
            className={torchOn ? `${styles.torch} ${styles.torchOn}` : styles.torch}
            aria-pressed={torchOn}
            aria-label={torchOn ? t.torchOff : t.torchOn}
            onClick={() => void setTorch(!torchOn)}
          >
            <TorchIcon />
          </button>
        )}

        {running && detectorFailed && (
          <div className={`${styles.panel} ${styles.panelOverlay}`}>
            <p className={styles.panelTitle}>{t.detectorErrorTitle}</p>
            <p className={styles.panelText}>{t.detectorErrorText}</p>
            <button type="button" className={styles.secondaryBtn} onClick={onRetryDetector}>
              {t.retry}
            </button>
          </div>
        )}

        {!running && (
          <div className={styles.panel}>
            {state === 'idle' && (
              <>
                <span className={styles.panelIcon} aria-hidden="true">
                  <CameraIcon />
                </span>
                <button type="button" className={styles.primaryBtn} onClick={onStartClick}>
                  <CameraIcon />
                  {t.start}
                </button>
                <p className={styles.panelText}>{t.startHint}</p>
              </>
            )}

            {state === 'starting' && (
              <>
                <span className={styles.spinner} aria-hidden="true" />
                <p className={styles.panelText}>{t.starting}</p>
              </>
            )}

            {state === 'denied' && (
              <>
                <span className={`${styles.panelIcon} ${styles.panelIconWarn}`} aria-hidden="true">
                  <CameraOffIcon />
                </span>
                <p className={styles.panelTitle}>{t.deniedTitle}</p>
                <p className={styles.panelText}>{t.deniedText}</p>
                <ul className={styles.hints}>
                  <li>{t.deniedIos}</li>
                  <li>{t.deniedAndroid}</li>
                </ul>
                <button type="button" className={styles.secondaryBtn} onClick={onStartClick}>
                  {t.retry}
                </button>
              </>
            )}

            {(state === 'unavailable' || state === 'error') && (
              <>
                <span className={`${styles.panelIcon} ${styles.panelIconWarn}`} aria-hidden="true">
                  <CameraOffIcon />
                </span>
                <p className={styles.panelTitle}>
                  {state === 'unavailable' ? t.unavailableTitle : t.errorTitle}
                </p>
                <p className={styles.panelText}>
                  {state === 'unavailable' ? t.unavailableText : t.errorText}
                </p>
                <button type="button" className={styles.secondaryBtn} onClick={onStartClick}>
                  {t.retry}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <p
        className={
          lastDetected && !lastDetected.valid && (paused || flash)
            ? `${styles.status} ${styles.statusWarn}`
            : styles.status
        }
        role="status"
        aria-live="polite"
      >
        {status}
      </p>

      <div className={styles.manual}>
        {!manualOpen ? (
          <button
            type="button"
            className={styles.manualToggle}
            aria-expanded={false}
            onClick={() => setManualOpen(true)}
          >
            <KeyboardIcon />
            {t.manualOpen}
          </button>
        ) : (
          <form className={styles.manualForm} onSubmit={onManualSubmit} noValidate>
            <label htmlFor={inputId} className={styles.manualLabel}>
              {t.manualLabel}
            </label>
            <div className={styles.manualRow}>
              <input
                id={inputId}
                className={styles.input}
                type="text"
                inputMode={textKeyboard ? 'text' : 'numeric'}
                enterKeyHint="done"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={500}
                placeholder={t.manualPlaceholder}
                value={manualValue}
                aria-invalid={manualError ? true : undefined}
                aria-describedby={manualError ? errorId : undefined}
                autoFocus
                onChange={(e) => {
                  setManualValue(e.target.value);
                  if (manualError) setManualError(null);
                }}
              />
              <button
                type="button"
                className={styles.kbdToggle}
                aria-label={t.keyboardToggleLabel}
                onClick={() => setTextKeyboard((v) => !v)}
              >
                {textKeyboard ? t.keyboardDigits : t.keyboardText}
              </button>
            </div>
            {manualError && (
              <p id={errorId} className={styles.manualError} role="alert">
                {manualError}
              </p>
            )}
            <div className={styles.manualActions}>
              <button
                type="button"
                className={styles.ghostBtn}
                aria-expanded={true}
                onClick={() => {
                  setManualOpen(false);
                  setManualError(null);
                }}
              >
                {t.manualClose}
              </button>
              <button type="submit" className={styles.submitBtn}>
                {t.manualSubmit}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8a2 2 0 0 1 2-2h1.5l1.2-1.8A1 1 0 0 1 9.5 4h5a1 1 0 0 1 .8.4L16.5 6H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </svg>
  );
}

function CameraOffIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3l18 18" />
      <path d="M9 4h5.5a1 1 0 0 1 .8.4L16.5 6H18a2 2 0 0 1 2 2v8.5M17.5 19H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h.5" />
      <path d="M9.9 10.1A3.5 3.5 0 0 0 14 15.4" />
    </svg>
  );
}

function TorchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 3h10v3l-2 4v10a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V10L7 6z" />
      <path d="M7 6h10M12 13v2" />
    </svg>
  );
}

function KeyboardIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
    </svg>
  );
}
