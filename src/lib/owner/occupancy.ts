/** Share of open nights that were booked, as an integer 0–100 (0 when nothing was open). */
export function occupancyPct(bookedNights: number, openNights: number): number {
  if (openNights <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((bookedNights / openNights) * 100)));
}
