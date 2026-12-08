import { vi } from "vitest";
import { ALERT_NOTES, createAlertLoop } from "@/lib/sound/alert";

test("three strictly rising notes", () => {
  expect(ALERT_NOTES).toHaveLength(3);
  expect(ALERT_NOTES[0].freq).toBeLessThan(ALERT_NOTES[1].freq);
  expect(ALERT_NOTES[1].freq).toBeLessThan(ALERT_NOTES[2].freq);
});

test("start rejects with AUDIO_BLOCKED when autoplay is blocked", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
  const loop = createAlertLoop();
  await expect(loop.start()).rejects.toThrow("AUDIO_BLOCKED");
  loop.stop();
  vi.restoreAllMocks();
});

test("stop pauses playback after start", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const loop = createAlertLoop();
  await loop.start();
  loop.stop();
  expect(pause).toHaveBeenCalled();
  vi.restoreAllMocks();
});
