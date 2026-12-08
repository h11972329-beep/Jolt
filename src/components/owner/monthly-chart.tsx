"use client";
import { useState } from "react";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const label = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1] ?? key;

/** Bookings per month: one series, so one hue, no legend; per-bar hover/focus tooltip and a table for screen readers. */
export function MonthlyChart({ data }: { data: { month: string; count: number }[] }) {
  const [active, setActive] = useState<number | null>(null);
  const W = 560, H = 200, top = 16, bottom = 28, gap = 16;
  const max = Math.max(1, ...data.map((d) => d.count));
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, Math.round(max / 2), max];
  const plotH = H - top - bottom;
  const band = W / data.length;
  const barW = Math.min(40, band - gap);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const empty = data.every((d) => d.count === 0);
  // Arabic reads right to left, so the oldest month sits on the right.
  const slot = (i: number) => data.length - 1 - i;

  return (
    <figure className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <figcaption className="mb-3 flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-ink">الحجوزات آخر 6 أشهر</span>
        {empty && <span className="text-xs text-muted">لا حجوزات بعد</span>}
      </figcaption>
      <div className="relative" dir="ltr">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="عدد الحجوزات في كل شهر">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={0} x2={W} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
              <text x={0} y={y(t) - 4} textAnchor="start" fontSize={11} fill="var(--color-muted)">{t}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = slot(i) * band + (band - barW) / 2;
            const h = Math.max(0, y(0) - y(d.count));
            return (
              <g key={d.month} tabIndex={0} role="presentation" onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)} onBlur={() => setActive(null)} className="outline-none">
                <rect x={slot(i) * band} y={top} width={band} height={plotH} fill="transparent" />
                {h >= 4 && <path d={`M${x},${y(0)} v${-(h - 4)} q0,-4 4,-4 h${barW - 8} q4,0 4,4 v${h - 4} z`} fill="var(--color-jolt)" opacity={active === null || active === i ? 1 : 0.55} />}
                {h > 0 && h < 4 && <rect x={x} y={y(0) - h} width={barW} height={h} fill="var(--color-jolt)" />}
                <text x={slot(i) * band + band / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--color-muted)">{label(d.month)}</text>
              </g>
            );
          })}
        </svg>
        {active !== null && (
          <div role="status" className="pointer-events-none absolute -translate-x-1/2 rounded-control bg-navy px-2.5 py-1 text-xs text-white shadow-lift"
            style={{ left: `${((slot(active) + 0.5) / data.length) * 100}%`, top: 0 }} dir="rtl">
            {label(data[active].month)}: {data[active].count} حجز
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>الحجوزات حسب الشهر</caption>
        <thead><tr><th>الشهر</th><th>الحجوزات</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.month}><td>{label(d.month)}</td><td>{d.count}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
