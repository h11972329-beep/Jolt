/**
 * Unsaved typing (draft) wins over saved values only when it was written after the last save.
 * An empty or unparseable savedAt means nothing was saved yet, so any draft wins.
 */
export function mergeDraft<T extends object>(saved: T, draft: Partial<T> | null, savedAt: string, draftAt: string | null): T {
  if (!draft || !draftAt) return saved;
  const savedMs = Date.parse(savedAt);
  if (Number.isFinite(savedMs) && !(Date.parse(draftAt) > savedMs)) return saved;
  return { ...saved, ...draft };
}
