import { toLatinDigits } from "@/lib/digits";

const PAIR = /(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/;

function valid(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** Coordinates from "lat, lng" (Arabic digits allowed) or a Google Maps link (@lat,lng / q= / query= / ll=). */
export function parseLocation(input: string): { lat: number; lng: number } | null {
  let s = toLatinDigits(input ?? "").replace(/٫/g, ".").replace(/،/g, ",").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    let url: URL;
    try { url = new URL(s); } catch { return null; }
    if (!/(^|\.)google\.[a-z.]+$|^maps\.app\.goo\.gl$|^goo\.gl$/i.test(url.hostname)) return null;
    const at = url.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    const q = url.searchParams.get("q") ?? url.searchParams.get("query") ?? url.searchParams.get("ll");
    s = at ? `${at[1]},${at[2]}` : q ?? "";
  }
  const m = s.match(PAIR);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return valid(lat, lng) ? { lat, lng } : null;
}
