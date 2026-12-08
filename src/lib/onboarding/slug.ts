const PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Arabic copy for an invalid page link, or null when it is valid (matches the database check). */
export function slugError(slug: string): string | null {
  if (slug.length < 3) return "الرابط قصير جداً";
  if (slug.length > 60) return "الرابط طويل جداً";
  if (!PATTERN.test(slug)) return "استخدم حروفاً إنجليزية صغيرة وأرقاماً وشرطات فقط";
  return null;
}

function randomPart(): string {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

/** A page link from the Latin letters in the name, or chalet-<random> when there are too few. */
export function suggestSlug(name: string, rand: () => string = randomPart): string {
  const latin = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return latin.length >= 3 ? latin : `chalet-${rand()}`;
}
