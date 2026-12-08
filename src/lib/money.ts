/** All money is integer halalas (1 SAR = 100 halalas). Never use floats for money. */

const ARABIC_DIGITS = /[٠-٩]/g;

function normalizeDigits(s: string): string {
  return s.replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660)).replace("٫", ".");
}

export function toHalalas(sar: number | string): number {
  const raw = normalizeDigits(String(sar).trim());
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!m) throw new RangeError(`Invalid SAR amount: ${sar}`);
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(2, "0"));
  const result = whole * 100 + frac;
  if (!Number.isSafeInteger(result)) throw new RangeError(`Amount too large: ${sar}`);
  return result;
}

const fmt = new Intl.NumberFormat("ar-SA-u-nu-latn", { useGrouping: true });

export function formatSAR(halalas: number): string {
  const negative = halalas < 0;
  const abs = Math.abs(halalas);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeStr = fmt.format(whole).replace(/٬/g, ",");
  const body = frac ? `${wholeStr}.${String(frac).padStart(2, "0")}` : wholeStr;
  return `${negative ? "-" : ""}${body} ر.س`;
}

/** Integer split by weights using the largest-remainder method; parts always sum to total. */
export function splitByRatio(total: number, weights: number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) throw new RangeError("total must be a non-negative integer (halalas)");
  if (weights.some((w) => !Number.isFinite(w) || w < 0)) throw new RangeError("weights must be non-negative");
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) throw new RangeError("weights must sum to > 0");
  const exact = weights.map((w) => (total * w) / sum);
  const parts = exact.map(Math.floor);
  let rest = total - parts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, r: v - Math.floor(v) }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; rest > 0; k++, rest--) parts[order[k % order.length].i] += 1;
  return parts;
}
