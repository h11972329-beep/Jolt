/** Milliseconds left until `until`, never below zero. */
export function remainingMs(until: string | Date, now: number): number {
  return Math.max(0, new Date(until).getTime() - now);
}

const two = (n: number) => String(n).padStart(2, "0");

/** mm:ss under an hour, h:mm:ss above (whole seconds, rounded down). */
export function formatRemaining(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}

/** When the provider is expected to arrive: «on the way» plus the city's travel time; null before that. */
export function etaDeadline(o: { on_the_way_at: string | null; eta_minutes: number | null }): Date | null {
  if (!o.on_the_way_at || !o.eta_minutes) return null;
  return new Date(new Date(o.on_the_way_at).getTime() + o.eta_minutes * 60e3);
}
