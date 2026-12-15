"use client";
import { useId, useState } from "react";
import { formatSAR } from "@/lib/money";

type Example = { total: number; provider: number; owner: number; platform: number };

const R = 50;
const C = 2 * Math.PI * R;
const GAP = 2; // a thin surface gap between the two arcs

const ordersLabel = (n: number) => (n === 1 ? "طلب واحد" : n === 2 ? "طلبان" : n <= 10 ? `${n} طلبات` : `${n} طلباً`);

/** One illustrative service order split between the provider and the chalet owner, and what a month of such orders
 *  could add up to. Illustrative only: Jolt sets the real percentages per service. */
export function EarningsVisual({ example }: { example: Example }) {
  const [orders, setOrders] = useState(10);
  const sliderId = useId();
  const share = example.total > 0 ? example.owner / example.total : 0;
  const pct = Math.round(share * 100);
  const ownerLen = Math.max(C * share - GAP, 0);
  const providerLen = Math.max(C * (1 - share) - GAP, 0);
  return (
    <div className="mt-8 rounded-card border border-line bg-white p-6 shadow-soft">
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
        <figure className="relative size-40 shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={`نصيبك ${pct}% من كل طلب`}>
            <circle cx="60" cy="60" r={R} fill="none" stroke="var(--color-jolt)" strokeWidth="14" strokeLinecap="butt"
              strokeDasharray={`${providerLen} ${C}`} strokeDashoffset={-(C * share + GAP / 2)} />
            <circle cx="60" cy="60" r={R} fill="none" stroke="var(--color-success)" strokeWidth="14" strokeLinecap="butt"
              strokeDasharray={`${ownerLen} ${C}`} strokeDashoffset={-GAP / 2} />
          </svg>
          <figcaption className="absolute inset-0 grid place-content-center text-center" aria-hidden>
            <span className="text-3xl font-bold text-ink">{pct}%</span>
            <span className="text-xs text-muted">نصيبك من الطلب</span>
          </figcaption>
        </figure>
        <dl className="w-full space-y-3 text-sm">
          <div className="flex items-baseline justify-between border-b border-line pb-3">
            <dt className="text-muted">سعر الخدمة</dt>
            <dd className="text-lg font-bold text-ink">{formatSAR(example.total)}</dd>
          </div>
          <div className="flex items-baseline justify-between">
            <dt className="flex items-center gap-2 text-muted"><span className="size-2.5 rounded-full bg-jolt" aria-hidden />مقدم الخدمة</dt>
            <dd className="font-semibold text-ink">{formatSAR(example.provider)}</dd>
          </div>
          <div className="flex items-baseline justify-between">
            <dt className="flex items-center gap-2 text-muted"><span className="size-2.5 rounded-full bg-success" aria-hidden />أنت (صاحب الشاليه)</dt>
            <dd className="font-semibold text-ink">{formatSAR(example.owner)}</dd>
          </div>
        </dl>
      </div>
      <div className="mt-6 rounded-control bg-canvas p-4">
        <div className="flex items-baseline justify-between text-sm">
          <label htmlFor={sliderId} className="font-medium text-ink">عدد الطلبات في الشهر</label>
          <span className="text-muted">{ordersLabel(orders)}</span>
        </div>
        <input id={sliderId} type="range" min={1} max={60} step={1} value={orders} onChange={(e) => setOrders(Number(e.target.value))}
          className="mt-3 w-full accent-[var(--color-success)]" />
        <p className="mt-3 flex items-baseline justify-between">
          <span className="text-sm text-muted">دخلك التقديري في الشهر</span>
          <span data-testid="monthly" className="text-2xl font-bold text-ink" aria-live="polite">{formatSAR(example.owner * orders)}</span>
        </p>
      </div>
      <p className="mt-5 border-t border-line pt-4 text-xs text-muted">مثال توضيحي — النسب يحددها Jolt وقد تختلف حسب الخدمة، والدخل الفعلي يعتمد على طلبات ضيوفك.</p>
    </div>
  );
}
