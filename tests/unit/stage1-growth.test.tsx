import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/owner",
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/app/(auth)/actions", () => ({ logIn: vi.fn(async () => ({ ok: false })) }));

import { OwnerNav } from "@/components/app/owner-nav";
import { LoginForm } from "@/components/auth/login-form";
import { OfficialBadge } from "@/components/partners/official-badge";
import { NewPlanForm, PlanRow } from "@/components/admin/plan-form";
import { planSchema } from "@/lib/admin/plans";

test("on phones «المزيد» opens the whole menu, including «أسعار شركاء Jolt»", () => {
  render(<OwnerNav />);
  const bar = screen.getAllByRole("navigation", { name: "قائمة المالك" }).at(-1)!;
  expect(within(bar).queryByRole("link", { name: "أسعار شركاء Jolt" })).toBeNull();
  const more = within(bar).getByRole("button", { name: "المزيد" });
  expect(more).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(more);
  expect(more).toHaveAttribute("aria-expanded", "true");
  const menu = screen.getByRole("dialog", { name: "كل الأقسام" });
  expect(within(menu).getByRole("link", { name: "أسعار شركاء Jolt" })).toHaveAttribute("href", "/owner/partners");
  fireEvent.click(within(menu).getByRole("button", { name: "إغلاق" }));
  expect(screen.queryByRole("dialog", { name: "كل الأقسام" })).toBeNull();
});

test("the login page invites official suppliers to sign up", () => {
  render(<LoginForm />);
  expect(screen.getByRole("link", { name: "سجّل كمورد رسمي" })).toHaveAttribute("href", "/signup/supplier");
});

test("approved suppliers carry the «مورد رسمي» badge", () => {
  render(<OfficialBadge />);
  expect(screen.getByText("مورد رسمي")).toBeInTheDocument();
});

test("plan input: name, price in riyals, features and state", () => {
  const issue = (r: ReturnType<typeof planSchema.safeParse>) => (r.success ? null : r.error.issues[0]?.message);
  expect(planSchema.parse({ key: "", name: " الذهبية ", description: "", price: "٢٥٠", services: "on", partner: "", active: "on" }))
    .toEqual({ key: null, name: "الذهبية", description: null, price: 25000, services: true, partner: false, active: true });
  expect(issue(planSchema.safeParse({ name: "ب", price: "10" }))).toBe("اسم الباقة بين حرفين و40 حرفاً");
  expect(issue(planSchema.safeParse({ name: "الذهبية", price: "abc" }))).toBe("أدخل السعر الشهري بالريال، مثل 150");
  expect(issue(planSchema.safeParse({ name: "الذهبية", price: "100000" }))).toBe("أدخل السعر الشهري بالريال، مثل 150");
  expect(planSchema.parse({ key: "basic", name: "الأساسية", price: "150" })).toMatchObject({ key: "basic", active: false });
});

test("admins add plans and edit them; plans are switched off, never deleted", async () => {
  const add = vi.fn(async () => ({ ok: true, message: "تم" }));
  render(<NewPlanForm action={add} />);
  fireEvent.change(screen.getByLabelText("اسم الباقة"), { target: { value: "الذهبية" } });
  fireEvent.change(screen.getByLabelText("السعر الشهري (ر.س)"), { target: { value: "250" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "أسعار شركاء Jolt" }));
  fireEvent.click(screen.getByRole("button", { name: "إضافة الباقة" }));
  await waitFor(() => expect(add).toHaveBeenCalled());
  const sent = (add.mock.calls[0] as unknown as [unknown, FormData])[1];
  expect(Object.fromEntries(sent)).toMatchObject({ name: "الذهبية", price: "250", partner: "on", active: "on" });

  const save = vi.fn(async () => ({ ok: true, message: "تم" }));
  render(<PlanRow action={save} plan={{ key: "basic", name: "الأساسية", description: "صفحة حجز", price: 15000, services: false, partner: true,
    active: true, subscribers: 4 }} />);
  expect(screen.getByDisplayValue("150")).toBeInTheDocument();
  expect(screen.getByText(/4 مشتركين/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /حذف/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "حفظ باقة الأساسية" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(((save.mock.calls[0] as unknown as [unknown, FormData])[1]).get("key")).toBe("basic");
});
