import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/owner/calendar",
  useSearchParams: () => new URLSearchParams("p=prop-b&m=2027-01"),
}));

import { OwnerNav } from "@/components/app/owner-nav";

test("management links keep the property being worked on; home and add-property do not", () => {
  render(<OwnerNav />);
  const hrefs = (name: string) => screen.getAllByRole("link", { name }).map((a) => a.getAttribute("href"));
  for (const [name, path] of [["التقويم", "/owner/calendar"], ["الصور", "/owner/photos"], ["المشاركة", "/owner/share"], ["بيانات العقار", "/owner/property"]]) {
    expect(hrefs(name).every((h) => h === `${path}?p=prop-b`)).toBe(true);
  }
  expect(hrefs("الرئيسية").every((h) => h === "/owner")).toBe(true);
  expect(hrefs("إضافة شاليه")).toEqual(["/owner/onboarding/new"]);
  expect(screen.getAllByRole("link", { name: "التقويم" })[0].getAttribute("aria-current")).toBe("page");
});
