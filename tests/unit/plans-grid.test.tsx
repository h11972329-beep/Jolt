import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { PlansGrid } from "@/components/marketing/plans-grid";
import type { Plan } from "@/lib/marketing-data";

const basic: Plan = { key: "basic", name: "الأساسية", description: "حجوزات", price_monthly: 15000, features: { services_marketplace: false } };
const premium: Plan = { key: "premium", name: "بريميوم", description: "حجوزات وخدمات", price_monthly: 20000, features: { services_marketplace: true } };
const cta = { label: "سجّل اهتمامك", href: "/contact" };

describe("PlansGrid", () => {
  test("empty plans show an empty state", () => {
    render(<PlansGrid plans={[]} cta={cta} />);
    expect(screen.getByText("الخطط قيد التحديث")).toBeInTheDocument();
  });

  test("shows prices from data and marks premium", () => {
    render(<PlansGrid plans={[basic, premium]} cta={cta} />);
    expect(screen.getByText("150 ر.س")).toBeInTheDocument();
    expect(screen.getByText("200 ر.س")).toBeInTheDocument();
    const badge = screen.getByText("الأكثر طلباً");
    expect(badge.closest("[data-plan]")?.getAttribute("data-plan")).toBe("premium");
  });

  test("marketplace feature listed only for plans that include it", () => {
    render(<PlansGrid plans={[basic, premium]} cta={cta} />);
    const rows = screen.getAllByText("سوق الخدمات الإضافية والعمولات");
    expect(rows).toHaveLength(2);
    expect(rows[0].closest("li")?.getAttribute("data-included")).toBe("false");
    expect(rows[1].closest("li")?.getAttribute("data-included")).toBe("true");
  });
});
