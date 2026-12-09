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
