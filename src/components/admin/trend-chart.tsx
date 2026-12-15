"use client";
import { useState } from "react";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const monthLabel = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1] ?? key;
const short = (key: string) => monthLabel(key).slice(0, 3);

// Categorical slots 1-3 of the validated palette (blue, orange, aqua), in fixed order.
export const SERIES_COLORS = ["#257de0", "#f47230", "#00b894"] as const;

export type Series = { key: string; label: string };
export type TrendRow = { month: string } & Record<string, number | string>;

/** Twelve months, one y-axis: lines for counts, stacked bars for money. Hover or focus a month for its values; a table for screen readers. */
export function TrendChart({ title, series, data, kind, format = (v) => String(v), unit }: {
  title: string; series: Series[]; data: TrendRow[]; kind: "lines" | "stacked"; format?: (v: number) => string; unit: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const W = 640, H = 220, top = 16, bottom = 26, left = 4;
  const val = (r: TrendRow, k: string) => Math.max(0, Number(r[k] ?? 0));
  const total = (r: TrendRow) => series.reduce((s, x) => s + val(r, x.key), 0);
  const max = Math.max(1, ...data.map((r) => (kind === "stacked" ? total(r) : Math.max(...series.map((s) => val(r, s.key))))));
  const plotH = H - top - bottom;
  const band = (W - left) / data.length;
  // Arabic reads right to left: the oldest month sits on the right.
  const cx = (i: number) => left + (data.length - 1 - i) * band + band / 2;
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const empty = data.every((r) => total(r) === 0);
  const barW = Math.min(28, band - 10);

  return (
    <figure className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-ink">{title}</span>
        {empty && <span className="text-xs text-muted">لا بيانات بعد</span>}
      </figcaption>
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink" aria-label="المفتاح">
          {series.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: SERIES_COLORS[i] }} />{s.label}
            </li>
          ))}
        </ul>
      )}
      <div className="relative" dir="ltr">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={title}>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={0} x2={W} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
              <text x={W} y={y(t) - 4} textAnchor="end" fontSize={11} fill="var(--color-muted)">{format(Math.round(t))}</text>
            </g>
          ))}
          {kind === "stacked" && data.map((r, i) => {
            let base = 0;
            return (
              <g key={r.month} opacity={active === null || active === i ? 1 : 0.55}>
                {series.map((s, k) => {
                  const v = val(r, s.key);
                  if (!v) return null;
                  const y0 = y(base), y1 = y(base + v);
                  base += v;
                  const h = Math.max(1, y0 - y1 - (base < total(r) ? 2 : 0));
                  return <rect key={s.key} x={cx(i) - barW / 2} y={y1} width={barW} height={h} rx={base === total(r) ? 3 : 0} fill={SERIES_COLORS[k]} />;
                })}
              </g>
            );
          })}
          {kind === "lines" && series.map((s, k) => (
            <g key={s.key}>
              <polyline fill="none" stroke={SERIES_COLORS[k]} strokeWidth={2} strokeLinejoin="round"
                points={data.map((r, i) => `${cx(i)},${y(val(r, s.key))}`).join(" ")} />
              {active !== null && <circle cx={cx(active)} cy={y(val(data[active], s.key))} r={4} fill={SERIES_COLORS[k]} stroke="#fff" strokeWidth={2} />}
            </g>
          ))}
          {active !== null && kind === "lines" && <line x1={cx(active)} x2={cx(active)} y1={top} y2={top + plotH} stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="3 3" />}
          {data.map((r, i) => (
            <g key={r.month} tabIndex={0} role="presentation" className="outline-none"
              onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
              <rect x={cx(i) - band / 2} y={top} width={band} height={plotH} fill="transparent" />
              <text x={cx(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--color-muted)">{short(r.month)}</text>
            </g>
          ))}
        </svg>
        {active !== null && (
          <div role="status" dir="rtl" className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-control bg-navy px-3 py-2 text-xs text-white shadow-lift"
            style={{ left: `${(cx(active) / W) * 100}%`, top: 0 }}>
            <p className="mb-1 font-semibold">{monthLabel(data[active].month)} {data[active].month.slice(0, 4)}</p>
            {series.map((s, k) => (
              <p key={s.key} className="flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: SERIES_COLORS[k] }} />{s.label}: {format(val(data[active], s.key))}
              </p>
            ))}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{title} ({unit})</caption>
        <thead><tr><th>الشهر</th>{series.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead>
        <tbody>{data.map((r) => <tr key={r.month}><td>{monthLabel(r.month)} {r.month.slice(0, 4)}</td>{series.map((s) => <td key={s.key}>{format(val(r, s.key))}</td>)}</tr>)}</tbody>
      </table>
    </figure>
  );
}
