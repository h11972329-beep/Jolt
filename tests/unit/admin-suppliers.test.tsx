import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { SupplierList } from "@/components/admin/suppliers/supplier-list";
import { ProductPreview } from "@/components/admin/suppliers/product-preview";
import { formatSAR } from "@/lib/money";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const action = vi.fn(async () => ({ ok: true, message: "تم", at: 1 }));
const pending = {
  id: "11111111-1111-1111-1111-111111111111", tradeName: "مصنع الراحة", legalName: "شركة الراحة", city: "الرياض",
  status: "pending_review" as const, submittedAt: "2026-12-14T08:00:00Z", products: 3,
};

test("a pending supplier shows with approve and return, and return needs a note", () => {
  render(<SupplierList rows={[pending, { ...pending, id: "22222222-2222-2222-2222-222222222222", tradeName: "متجر معتمد", status: "approved" }]} review={action} />);
  const row = screen.getByText("مصنع الراحة").closest("li")!;
  expect(within(row).getByRole("button", { name: "اعتماد" })).toBeInTheDocument();
  const approved = screen.getByText("متجر معتمد").closest("li")!;
  expect(within(approved).queryByRole("button", { name: "اعتماد" })).toBeNull();
  expect(within(approved).getByRole("button", { name: "إيقاف" })).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button", { name: "إعادة للتعديل" }));
  const dialog = screen.getByRole("dialog");
  const confirm = within(dialog).getByRole("button", { name: "إعادة للمورد" });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText(/الملاحظة للمورد/), { target: { value: "السجل التجاري غير مطابق" } });
  expect(confirm).toBeEnabled();
});

test("the product preview shows prices, the benefit and the offers", () => {
  render(<ProductPreview actions={{ review: action, badge: action, flag: action }} product={{
    id: "33333333-3333-3333-3333-333333333333", name: "جلسة خارجية", supplierName: "مصنع الراحة", supplierId: pending.id, category: "الأثاث والجلسات",
    status: "pending_review", basePrice: 500000, partnerPrice: 450000, priceType: "fixed", description: "جلسة خارجية من الألمنيوم مقاومة للشمس",
    specs: [{ label: "اللون", value: "رمادي" }], images: [], warranty: "سنتان", saleTerms: "الدفع قبل الشحن", returnPolicy: "استرجاع خلال 7 أيام",
    stockStatus: "in_stock", quantity: 4, cities: ["الرياض"], badgeBlocked: false, badgeNote: null, reviewNote: null, submittedAt: "2026-12-14T08:00:00Z",
    variants: [{ id: "55555555-5555-5555-5555-555555555555", name: "مقاس كبير", sku: null, basePrice: 650000, partnerPrice: 590000, quantity: 2, stockStatus: "low" }],
    benefit: { badge: true, saving_amount: 50000, saving_pct: 10, up_to: false, labels: [], quantity: null, blocked: false, expired: false },
    offers: [{ id: "44444444-4444-4444-4444-444444444444", kind: "percent", value: 10, valueKind: null, minQty: null, startsAt: "2026-12-14T00:00:00Z",
      endsAt: "2026-12-31T20:59:59Z", active: true, adminFlag: false, adminNote: null }],
  }} />);
  expect(screen.getByText(formatSAR(500000))).toBeInTheDocument();
  expect(screen.getByText(formatSAR(450000))).toBeInTheDocument();
  expect(screen.getByText(`وفّر ${formatSAR(50000)} (10%)`)).toBeInTheDocument();
  expect(screen.getByText("خصم 10%")).toBeInTheDocument();
  const variant = screen.getByText("مقاس كبير").closest("li")!;
  expect(within(variant).getByText(formatSAR(650000))).toBeInTheDocument();
  expect(within(variant).getByText(formatSAR(590000))).toBeInTheDocument();
  expect(within(variant).getByText(/كمية محدودة/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "نشر المنتج" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفض" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إيقاف الشارة" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إيقاف العرض" })).toBeInTheDocument();
});

test("the new database refusals read in Arabic", async () => {
  const { supplierErrorMessage } = await import("@/lib/supplier/errors");
  expect(supplierErrorMessage({ message: "OFFER_EXCEEDS_PRICE" })).toBe("يوجد عرض خصم أكبر من السعر الجديد، عدّل العرض أو احذفه أولاً");
  expect(supplierErrorMessage({ message: "OFFER_FLAGGED" })).toBe("أوقف فريق Jolt هذا العرض، تواصل مع الدعم لمراجعته");
  expect(supplierErrorMessage({ message: "STORE_IN_REVIEW" })).toBe("متجرك قيد المراجعة، يمكنك التعديل بعد قرار فريق Jolt");
});
