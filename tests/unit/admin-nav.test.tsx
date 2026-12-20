import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/properties" }));

import { AdminNav, ADMIN_LINKS } from "@/components/app/admin-nav";

test("admin nav links every section and marks the current one", () => {
  expect(ADMIN_LINKS.map((l) => [l.label, l.href])).toEqual([
    ["الرئيسية", "/admin"], ["الشاليهات", "/admin/properties"], ["الموردون", "/admin/suppliers"], ["أسعار الشركاء", "/admin/partners"], ["المدن", "/admin/cities"], ["الباقات", "/admin/plans"], ["الرسائل", "/admin/messages"], ["المستخدمون", "/admin/users"], ["الخريطة", "/admin/map"],
    ["الدعم", "/admin/support"], ["المالية", "/admin/finance"], ["عرابين الخدمات", "/admin/deposits"], ["المفاتيح", "/admin/flags"], ["السجل", "/admin/audit"],
  ]);
  render(<AdminNav />);
  expect(screen.getAllByRole("link", { name: "الشاليهات" }).every((a) => a.getAttribute("aria-current") === "page")).toBe(true);
  expect(screen.getAllByRole("link", { name: "الرئيسية" })[0]).not.toHaveAttribute("aria-current");
  expect(screen.getByRole("link", { name: "السجل" })).toHaveAttribute("href", "/admin/audit");
});
