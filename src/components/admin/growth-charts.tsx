"use client";
import { TrendChart, type TrendRow } from "./trend-chart";
import { formatSAR } from "@/lib/money";

/** The admin home's two charts: who joined each month, and what Jolt earned. Separate charts, so each keeps one axis. */
export function GrowthCharts({ rows }: { rows: TrendRow[] }) {
  return (
    <section aria-label="النمو والإيرادات" className="grid gap-6 lg:grid-cols-2">
      <TrendChart title="النمو: المنضمون الجدد آخر 12 شهراً" kind="lines" unit="عدد" data={rows}
        series={[{ key: "chalets", label: "شاليهات" }, { key: "owners", label: "أصحاب شاليهات" }, { key: "suppliers", label: "موردون" }]} />
      <TrendChart title="الإيرادات آخر 12 شهراً" kind="stacked" unit="ريال" data={rows} format={formatSAR}
        series={[{ key: "subscriptions", label: "الاشتراكات المؤكدة" }, { key: "share", label: "حصة Jolt من الطلبات" }]} />
    </section>
  );
}
