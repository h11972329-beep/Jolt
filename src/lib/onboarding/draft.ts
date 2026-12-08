/** Unsaved typing (draft) wins over saved values only when it was written after the last save. */
export function mergeDraft<T extends object>(saved: T, draft: Partial<T> | null, savedAt: string, draftAt: string | null): T {
  if (!draft || !draftAt || !(Date.parse(draftAt) > Date.parse(savedAt))) return saved;
  return { ...saved, ...draft };
}
