import { TZ } from "@/lib/dates";

const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
const year = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { year: "numeric", timeZone: TZ });
const noon = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00+03:00`);
const short = (d: string) => {
  const p = day.formatToParts(noon(d));
  const get = (t: Intl.DateTimeFormatPartTypes) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")}`;
};

/** «الخميس 4 مارس ← السبت 6 مارس 2027» (the arrow reads right-to-left). */
export function formatStayRange(checkIn: string, checkOut: string): string {
  return `${short(checkIn)} ← ${short(checkOut)} ${year.format(noon(checkOut)).replace(/[^\d]/g, "")}`;
}

export function nightsLabel(n: number): string {
  if (n === 1) return "ليلة واحدة";
  if (n === 2) return "ليلتان";
  if (n >= 3 && n <= 10) return `${n} ليالٍ`;
  return `${n} ليلة`;
}

export function maskPhone(phone: string): string {
  return phone.length >= 7 ? `${phone.slice(0, 3)}•••${phone.slice(-4)}` : phone;
}

const clock = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
/** "16:00" or "16:00:00" → «4:00 م». */
export function formatClock(hhmm: string): string {
  return clock.format(new Date(`1970-01-01T${hhmm.slice(0, 5)}:00Z`));
}

export type RefundRule = { days_before: number; refund_pct: number };
/** Cancellation rules as sentences, most generous first. */
export function policyLines(rules: RefundRule[] | null | undefined): string[] {
  return [...(rules ?? [])]
    .sort((a, b) => b.days_before - a.days_before)
    .map((r) => r.refund_pct === 0
      ? `لا استرداد عند الإلغاء قبل أقل من ${r.days_before === 0 ? "يوم" : `${r.days_before} أيام`} من الوصول`
      : `استرداد ${r.refund_pct}% عند الإلغاء قبل ${r.days_before} ${r.days_before === 1 ? "يوم" : "أيام"} أو أكثر من الوصول`);
}

const local = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function toLocal(ts: string): string {
  const iso = ts.trim().replace(/^"|"$/g, "").replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const p = Object.fromEntries(local.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** A Postgres tstzrange («["a","b")») → Riyadh-local "YYYY-MM-DDTHH:mm" check-in and checkout. */
export function parseStay(range: string): { checkIn: string; checkOut: string } {
  const [a, b] = range.slice(1, -1).split(",");
  return { checkIn: toLocal(a), checkOut: toLocal(b) };
}
