/** The requested property if it is in the owner's list, else their first one, else null. */
export function pickProperty<T extends { id: string }>(list: T[], requested: string | undefined): T | null {
  return list.find((p) => p.id === requested) ?? list[0] ?? null;
}
