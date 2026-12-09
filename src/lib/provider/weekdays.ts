const NAMES = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
/** Weekdays as Postgres numbers them (0 = Sunday), Sunday first. */
export function weekdayLabels(): { value: number; label: string }[] {
  return NAMES.map((label, value) => ({ value, label }));
}
