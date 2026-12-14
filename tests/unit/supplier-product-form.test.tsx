import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ProductForm } from "@/components/supplier/product-form";
import { PublishBar } from "@/components/supplier/publish-bar";
import { BadgeState } from "@/components/supplier/badge-state";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/supplier/products/actions", () => ({ publishProduct: vi.fn(), setProductHidden: vi.fn(), deleteProduct: vi.fn() }));

const props = { action: vi.fn(), categories: [{ id: 1, name: "الأثاث والجلسات" }], cities: [{ id: 1, name: "الرياض" }], initial: null };

test("the VAT switch shows only for a VAT-registered supplier", () => {
  const { unmount } = render(<ProductForm {...props} vatRegistered={false} />);
  expect(screen.queryByLabelText("الأسعار شاملة ضريبة القيمة المضافة")).toBeNull();
  unmount();
  render(<ProductForm {...props} vatRegistered />);
  expect(screen.getByLabelText("الأسعار شاملة ضريبة القيمة المضافة")).toBeInTheDocument();
});

test("the form sections come in the spec's order", () => {
  render(<ProductForm {...props} vatRegistered={false} />);
  expect(screen.getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual(
    ["البيانات", "السعر", "المخزون", "التوصيل والتركيب", "الضمان والشروط"]);
});

test("the publish bar lists what is missing in Arabic", () => {
  render(<PublishBar productId="p1" status="draft" missing={["photos", "price", "cities"]} reviewNote={null} prereview />);
  expect(screen.getByText("أكمل قبل النشر: صورة واحدة على الأقل، السعر، مدينة يخدمها المنتج")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "نشر" })).toBeDisabled();
});

test("a rejected product shows the admin's note", () => {
  render(<PublishBar productId="p1" status="rejected" missing={[]} reviewNote="الصور غير واضحة" prereview />);
  expect(screen.getByText("الصور غير واضحة")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إرسال للمراجعة" })).toBeEnabled();
});

test.each([
  [{ badge: true, blocked: false, expired: false }, "published", "شارة شريك Jolt فعّالة"],
  [{ badge: true, blocked: false, expired: false }, "draft", "ستظهر شارة شريك Jolt بعد النشر"],
  [{ badge: false, blocked: true, expired: false, note: "سعر غير واقعي" }, "published", "أوقف فريق Jolt الشارة: سعر غير واقعي"],
  [{ badge: false, blocked: false, expired: true }, "published", "انتهت صلاحية الأسعار والعروض"],
  [{ badge: false, blocked: false, expired: false }, "published", "لا شارة: لا يوجد سعر أقل للمشترك أو عرض فعّال"],
] as const)("badge state %j on %s", (b, status, text) => {
  render(<BadgeState benefit={{ saving_amount: null, saving_pct: null, up_to: false, labels: [], quantity: null, ...b }} status={status} note={"note" in b ? b.note : null} />);
  expect(screen.getByText(text)).toBeInTheDocument();
});
