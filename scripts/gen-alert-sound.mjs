// Synthesizes public/sounds/jolt-alert.wav from ALERT_NOTES (44.1kHz, 16-bit mono, 0.6s, peak -3 dBFS).
import { writeFileSync } from "node:fs";
import { ALERT_NOTES } from "../src/lib/sound/alert.ts";

const RATE = 44100;
const LENGTH = 0.6;
const n = Math.round(RATE * LENGTH);
const buf = new Float64Array(n);

for (const note of ALERT_NOTES) {
  const s0 = Math.round(note.start * RATE);
  const len = Math.round(note.duration * RATE);
  for (let i = 0; i < len && s0 + i < n; i++) {
    const t = i / RATE;
    const attack = Math.min(1, t / 0.008);
    const env = attack * Math.exp(-t * 9);
    const w = 2 * Math.PI * note.freq * t;
    // sine fundamental + soft triangle-ish overtone for a bright, friendly chime
    const tri = (2 / Math.PI) * Math.asin(Math.sin(2 * w));
    buf[s0 + i] += env * (0.8 * Math.sin(w) + 0.15 * tri);
  }
}
const peak = Math.max(...buf.map(Math.abs));
const gain = 0.708 / peak; // -3 dBFS
const pcm = Buffer.alloc(44 + n * 2);
pcm.write("RIFF", 0); pcm.writeUInt32LE(36 + n * 2, 4); pcm.write("WAVE", 8);
pcm.write("fmt ", 12); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
pcm.writeUInt32LE(RATE, 24); pcm.writeUInt32LE(RATE * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34);
pcm.write("data", 36); pcm.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * gain)) * 32767), 44 + i * 2);
writeFileSync("public/sounds/jolt-alert.wav", pcm);
console.log(`wrote public/sounds/jolt-alert.wav (${pcm.length} bytes)`);
