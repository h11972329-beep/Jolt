import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/provider/services/abc" }));

import { ProviderNav } from "@/components/app/provider-nav";

test("provider nav links, the active section, and the sections still to come", () => {
  render(<ProviderNav />);
  expect(screen.getAllByRole("link", { name: "الخدمات" }).every((a) => a.getAttribute("aria-current") === "page")).toBe(true);
  expect(screen.getAllByRole("link", { name: "الرئيسية" })[0]).not.toHaveAttribute("aria-current");
  expect(screen.getByRole("link", { name: "الإعداد" })).toHaveAttribute("href", "/provider/onboarding/business");
  expect(screen.queryByRole("link", { name: /الطلبات/ })).toBeNull();
  expect(screen.queryByRole("link", { name: /الأرباح/ })).toBeNull();
  expect(screen.getAllByText("قريباً")).toHaveLength(2);
});
