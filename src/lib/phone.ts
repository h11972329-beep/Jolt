import { toLatinDigits } from "@/lib/digits";

/** Arabic/Persian digits accepted. 05XXXXXXXX or +9665XXXXXXXX / 9665XXXXXXXX / 009665XXXXXXXX, spaces and dashes ignored → 05XXXXXXXX. */
export function normalizeSaudiMobile(input: string): string | null {
  const s = toLatinDigits(input).replace(/[\s-]/g, "");
  const m = s.match(/^(?:\+?966|00966|0)(5\d{8})$/);
  return m ? `0${m[1]}` : null;
}
