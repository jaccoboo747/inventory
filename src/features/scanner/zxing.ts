// ZXing (WASM) barcode detector, served from our own origin so scanning works offline.
//
// We always use the ponyfill instead of a native `BarcodeDetector`:
// - iOS Safari has no native implementation, so the ponyfill is needed there anyway;
// - Chrome on Android exposes a native detector whose format support and UPC/EAN
//   reporting differs per device (Google Play services), which would make
//   behaviour inconsistent between the household's phones;
// - one code path = one thing to test by hand (see CHECKLIST.md).
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import type { BarcodeFormat, DetectedBarcode } from 'barcode-detector/ponyfill';
// Same zxing-wasm version as the JS glue bundled in barcode-detector (pinned dependency).
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

export type { DetectedBarcode };

export const SCAN_FORMATS: BarcodeFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code'];

// One stable object: zxing-wasm compares overrides shallowly to reuse the module.
const overrides = {
  locateFile: (path: string, prefix: string): string =>
    path.endsWith('.wasm') ? wasmUrl : prefix + path,
};

let detectorPromise: Promise<BarcodeDetector> | null = null;

/**
 * Lazily loads the WASM module and returns a shared detector.
 * Rejects if the WASM cannot be loaded; the next call retries.
 */
export function getDetector(): Promise<BarcodeDetector> {
  detectorPromise ??= (async () => {
    // Eager instantiation so loading errors surface here, not in the first detect().
    await prepareZXingModule({ overrides, fireImmediately: true });
    return new BarcodeDetector({ formats: SCAN_FORMATS });
  })().catch((err: unknown) => {
    detectorPromise = null;
    throw err;
  });
  return detectorPromise;
}

/** Warm-up hint (e.g. when the scan screen opens) without waiting for the result. */
export function preloadDetector(): void {
  getDetector().catch(() => {
    /* reported again when the scanner actually needs it */
  });
}
