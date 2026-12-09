const dayMonth = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "long", timeZone: "UTC" });
const monthYear = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { month: "long", year: "numeric", timeZone: "UTC" });
const riyals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** "8 مارس" for an ISO date. */
export const formatDayMonth = (iso: string) => dayMonth.format(new Date(`${iso}T00:00:00Z`));
/** "مارس 2027" for "YYYY-MM". */
export const formatMonthYear = (ym: string) => monthYear.format(new Date(`${ym}-01T00:00:00Z`));
/** Halalas as a compact riyal number for a calendar cell ("850", "1,200.5"). */
export const cellPrice = (h: number) => riyals.format(h / 100);
