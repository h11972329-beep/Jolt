/** Jolt's original provider alert: three rising notes (E5 → G#5 → B5, an E-major arpeggio). */
export const ALERT_NOTES = [
  { freq: 659.25, start: 0, duration: 0.22 },
  { freq: 830.61, start: 0.14, duration: 0.22 },
  { freq: 987.77, start: 0.28, duration: 0.22 },
] as const;

export interface AlertLoop {
  start(): Promise<void>;
  stop(): void;
}

/**
 * Plays the alert file repeatedly until stopped.
 * start() rejects with Error("AUDIO_BLOCKED") when the browser blocks autoplay;
 * the UI then shows a "تفعيل الصوت" button that calls start() from a user gesture.
 */
export function createAlertLoop(src = "/sounds/jolt-alert.wav", intervalMs = 2000): AlertLoop {
  let audio: HTMLAudioElement | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const playOnce = async () => {
    if (!audio) return;
    audio.currentTime = 0;
    await audio.play();
  };

  return {
    async start() {
      audio ??= new Audio(src);
      try {
        await playOnce();
      } catch {
        throw new Error("AUDIO_BLOCKED");
      }
      timer ??= setInterval(() => void playOnce().catch(() => {}), intervalMs);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      audio?.pause();
    },
  };
}
