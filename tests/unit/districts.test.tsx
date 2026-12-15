import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { districtSchema, toDistrict } from "@/lib/oversight/oversight";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { CityRow } from "@/components/oversight/admin/city-form";
import { DistrictRow, NewDistrictForm } from "@/components/oversight/admin/district-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const ok = () => vi.fn(async () => ({ ok: true, message: "تم" }));
const args = (fn: ReturnType<typeof ok>) => (fn.mock.calls[0] as unknown as [unknown, FormData])[1];
const issue = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? null : r.error?.issues[0]?.message);

test("district input is checked with the database's own codes", () => {
  expect(issue(districtSchema.safeParse({ city: "1", name_ar: "ح" }))).toBe("DISTRICT_NAME_INVALID");
  expect(issue(districtSchema.safeParse({ city: "x", name_ar: "حي النرجس" }))).toBe("NOT_FOUND");
  expect(districtSchema.parse({ id: "", city: "1", name_ar: " حي النرجس ", active: "on" }))
    .toEqual({ id: null, city: 1, name_ar: "حي النرجس", active: true });
  expect(districtSchema.parse({ id: "7", city: "1", name_ar: "حي الملقا" })).toMatchObject({ id: 7, active: false });
  expect(toDistrict({ id: 4, city_id: 1, name_ar: "حي العارض", active: true, chalets: 2, providers: 3 }))
    .toEqual({ id: 4, cityId: 1, nameAr: "حي العارض", active: true, chalets: 2, providers: 3 });
  expect(purchaseErrorMessage("DISTRICT_EXISTS")).toBe("يوجد حي بهذا الاسم في المدينة");
  expect(purchaseErrorMessage("DISTRICT_INVALID")).toBe("اختر حياً مفعّلاً من أحياء المدينة نفسها");
});

test("each city links to its districts", () => {
  render(<CityRow city={{ id: 2, nameAr: "جدة", nameEn: "Jeddah", region: null, active: true, suppliers: 0, orders: 0 }} action={ok()} />);
  expect(screen.getByRole("link", { name: "أحياء جدة" })).toHaveAttribute("href", "/admin/cities/2");
});

test("districts are added and renamed or switched off, never deleted", async () => {
  const add = ok();
  render(<NewDistrictForm cityId={3} action={add} />);
  fireEvent.change(screen.getByLabelText("اسم الحي الجديد"), { target: { value: "حي الياسمين" } });
  fireEvent.click(screen.getByRole("button", { name: "إضافة حي" }));
  await waitFor(() => expect(add).toHaveBeenCalled());
  expect(Object.fromEntries(args(add))).toMatchObject({ city: "3", name_ar: "حي الياسمين", active: "on" });

  const save = ok();
  render(<DistrictRow district={{ id: 9, cityId: 3, nameAr: "حي الملقا", active: true, chalets: 2, providers: 1 }} action={save} />);
  expect(screen.getByText(/2 شاليهات · 1 مقدمي خدمة/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "مفعّل" }));
  fireEvent.click(screen.getByRole("button", { name: "حفظ حي الملقا" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(Object.fromEntries(args(save))).toMatchObject({ id: "9", city: "3", name_ar: "حي الملقا" });
  expect(args(save).get("active")).toBeNull();
  expect(screen.queryByRole("button", { name: /حذف/ })).not.toBeInTheDocument();
});
