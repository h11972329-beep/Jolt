import { toLatinDigits } from "@/lib/digits";

/** Arabic-Indic digits to Latin, spaces, dashes and invisible direction marks (copied from RTL banking apps) out,
 *  upper case: "sa03 ٨٠٠٠ …" → "SA038000…". */
export function normalizeIban(raw: string): string {
  return toLatinDigits(raw).replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff-]/g, "").toUpperCase();
}

/** A Saudi IBAN (SA + 22 digits) with a valid mod-97 check. */
export function ibanValid(iban: string): boolean {
  if (!/^SA\d{22}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  const numeric = moved.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rem = 0;
  for (const d of numeric) rem = (rem * 10 + Number(d)) % 97;
  return rem === 1;
}
