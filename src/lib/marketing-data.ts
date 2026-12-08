import { splitByRatio } from "@/lib/money";

export type Plan = {
  key: string;
  name: string;
  description: string | null;
  price_monthly: number;
  features: Record<string, unknown>;
};
export type PlanRow = Plan & { active: boolean; sort_order: number };
export type Category = { key: string; name_ar: string; icon: string | null };

/** Mirrors the seeded `service_categories` (0004); used if the DB is unreachable. */
export const DEFAULT_CATEGORIES: Category[] = [
  { key: "entertainment", name_ar: "ترفيه", icon: "party-popper" },
  { key: "events", name_ar: "تجهيز المناسبات والحفلات", icon: "sparkles" },
  { key: "beverage_carts", name_ar: "عربات المشروبات", icon: "coffee" },
  { key: "sweets_machines", name_ar: "آلات الحلويات والضيافة", icon: "ice-cream-cone" },
];

export function plansFromRows(rows: PlanRow[]): Plan[] {
  return rows
    .filter((r) => r.active)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(({ key, name, description, price_monthly, features }) => ({ key, name, description, price_monthly, features }));
}

/**
 * Illustrative split of a service order (weights: provider/owner/platform). The default 22:8 is the seeded
 * 73.33% / 26.67% rule expressed so a 300 SAR order splits into whole riyals (basis points would give 219.99/80.01).
 * Labelled "مثال توضيحي" wherever shown — Jolt sets the real percentages.
 */
export function incomeExample(total = 30000, weights: [number, number, number] = [22, 8, 0]) {
  const [provider, owner, platform] = splitByRatio(total, weights);
  return { total, provider, owner, platform };
}
