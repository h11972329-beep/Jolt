export const TZ = "Asia/Riyadh";

const dateFmt = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TZ,
});

function toDate(d: Date | string): Date {
  // Plain ISO dates are treated as noon Riyadh time so the calendar day never shifts.
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00+03:00`) : new Date(d);
}

export function formatDateAr(d: Date | string): string {
  const parts = dateFmt.formatToParts(toDate(d));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")}`;
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  const ms = Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`);
  const nights = Math.round(ms / 86_400_000);
  if (!Number.isFinite(nights) || nights <= 0) throw new RangeError("checkOut must be after checkIn");
  return nights;
}
