import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

const nav = vi.hoisted(() => ({ path: "/owner/share" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams("p=prop-b"),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { OwnerNav } from "@/components/app/owner-nav";
import { GrowTabs } from "@/components/owner/grow-tabs";
import { ChaletServices } from "@/components/booking/chalet-services";

test("phones show «زد أرباحك» and «مستلزماتك»; sharing and services live under «زد أرباحك»", () => {
  render(<OwnerNav />);
  const bar = screen.getAllByRole("navigation", { name: "قائمة المالك" }).at(-1)!;
  const labels = within(bar).getAllByRole("link").map((a) => a.textContent?.trim());
  expect(labels).toEqual(["الرئيسية", "التقويم", "زد أرباحك", "الحجوزات", "مستلزماتك"]);
  const grow = within(bar).getByRole("link", { name: "زد أرباحك" });
  expect(grow).toHaveAttribute("href", "/owner/services?p=prop-b");
  expect(grow).toHaveAttribute("aria-current", "page");
  expect(within(bar).getByRole("link", { name: "مستلزماتك" })).toHaveAttribute("href", "/owner/partners");
  expect(screen.queryByRole("link", { name: "المشاركة" })).toBeNull();
  expect(screen.queryByRole("link", { name: "الخدمات" })).toBeNull();
});

test("«زد أرباحك» has two tabs: extra services and sharing", () => {
  render(<GrowTabs current="share" property="prop-b" />);
  const tabs = screen.getByRole("navigation", { name: "زد أرباحك" });
  expect(within(tabs).getByRole("link", { name: "الخدمات الإضافية" })).toHaveAttribute("href", "/owner/services?p=prop-b");
  expect(within(tabs).getByRole("link", { name: "المشاركة و QR" })).toHaveAttribute("aria-current", "page");
});

test("the chalet page lists the services its owner switched on, with a way to order", () => {
  render(<ChaletServices slug="al-zuhur" services={[
    { service_id: "s1", name: "عربة قهوة مختصة", description: "باريستا", price: 35000, images: ["/x.jpg"], rental_duration_minutes: 120 },
    { service_id: "s2", name: "آلة الآيسكريم", description: null, price: 20000, images: [], rental_duration_minutes: null },
  ]} />);
  const sec = screen.getByRole("region", { name: "خدمات إضافية لإقامتك" });
  expect(within(sec).getByText("عربة قهوة مختصة")).toBeInTheDocument();
  expect(within(sec).getByText(/350/)).toBeInTheDocument();
  expect(within(sec).getByRole("link", { name: "اطلب خدمة" })).toHaveAttribute("href", "/c/al-zuhur/services");
});

test("no services: nothing is shown", () => {
  const { container } = render(<ChaletServices slug="x" services={[]} />);
  expect(container).toBeEmptyDOMElement();
});
