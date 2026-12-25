// Success feedback: a short beep (WebAudio) and a vibration.
// iOS only allows audio from a context created/resumed inside a user gesture, so
// `unlockAudio()` must be called from a tap handler; the context is reused for the session.

type AudioCtor = typeof AudioContext;

let ctx: AudioContext | null = null;

function audioCtor(): AudioCtor | undefined {
  const g = globalThis as typeof globalThis & {
    AudioContext?: AudioCtor;
    webkitAudioContext?: AudioCtor;
  };
  return g.AudioContext ?? g.webkitAudioContext;
}

/** Call synchronously from a user gesture (tap). Safe to call repeatedly. */
export function unlockAudio(): void {
  try {
    if (!ctx) {
      const Ctor = audioCtor();
      if (!Ctor) return;
      ctx = new Ctor();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    ctx = null;
  }
}

export function beep(): void {
  const c = ctx;
  if (!c) return;
  try {
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    const t = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046, t); // C6: short and clearly audible
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  } catch {
    /* audio is a nice-to-have */
  }
}

export function vibrate(): void {
  try {
    navigator.vibrate?.(60);
  } catch {
    /* unsupported (iOS) */
  }
}
