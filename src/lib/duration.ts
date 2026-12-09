/** A duration in Arabic with number agreement: ساعة، ساعتان، 3–10 ساعات، 11+ ساعة (and the same for دقيقة). */
function count(n: number, one: string, two: string, few: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return `${n} ${n >= 3 && n <= 10 ? few : one}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h ? count(h, "ساعة", "ساعتان", "ساعات") : "";
  const mins = m ? count(m, "دقيقة", "دقيقتان", "دقائق") : "";
  return hours && mins ? `${hours} و${mins}` : hours || mins;
}
