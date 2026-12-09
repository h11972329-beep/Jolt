import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/provider/services/abc" }));

import { ProviderNav } from "@/components/app/provider-nav";

test("provider nav links, the active section, and the sections still to come", () => {
  render(<ProviderNav />);
  expect(screen.getAllByRole("link", { name: "الخدمات" }).every((a) => a.getAttribute("aria-current") === "page")).toBe(true);
  expect(screen.getAllByRole("link", { name: "الرئيسية" })[0]).not.toHaveAttribute("aria-current");
  expect(screen.getByRole("link", { name: "الإعداد" })).toHaveAttribute("href", "/provider/onboarding/business");
  expect(screen.getAllByRole("link", { name: "الطلبات" })[0]).toHaveAttribute("href", "/provider/orders");
  expect(screen.getAllByRole("link", { name: "الأرباح" })[0]).toHaveAttribute("href", "/provider/earnings");
  expect(screen.queryAllByText("قريباً")).toHaveLength(0);
});
