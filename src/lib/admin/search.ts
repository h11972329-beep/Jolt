import { toLatinDigits } from "@/lib/digits";

/** A PostgREST `or` filter matching `q` in name, email or phone. Values are double-quoted so dots and @ stay;
 *  characters that end a quoted value or act as ilike wildcards are dropped. */
export function userSearchFilter(q: string): string | null {
  const t = toLatinDigits(q).replace(/[,()"\\%_*:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!t) return null;
  return ["full_name", "email", "phone"].map((c) => `${c}.ilike."*${t}*"`).join(",");
}
