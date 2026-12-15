import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { toComplaint, toCounts, toPartnerRow, toReport } from "@/lib/oversight/oversight";
import { PartnerCounters } from "@/components/oversight/admin/partner-counters";
import { PartnerKindTabs, PartnerListTable } from "@/components/oversight/admin/partner-list";
import { DecisionForm } from "@/components/oversight/admin/decision-form";
import { CommissionForm } from "@/components/oversight/admin/commission-form";
import { CityRow, NewCityForm } from "@/components/oversight/admin/city-form";
import { ReportReview } from "@/components/oversight/admin/report-review";
import { AgreementForm } from "@/components/oversight/admin/agreement-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const ok = () => vi.fn(async () => ({ ok: true, message: "تم" }));
const args = (fn: ReturnType<typeof ok>) => (fn.mock.calls[0] as unknown as [unknown, FormData])[1];

test("counters show every marketplace figure, stale orders flagged", () => {
  render(<PartnerCounters counts={toCounts({ open_orders: 7, stale_orders: 2, open_negotiations: 3, open_inquiries: 4, open_complaints: 1, open_reports: 5 })} />);
  for (const [label, n] of [["طلبات مفتوحة", "7"], ["متأخرة أكثر من 48 ساعة", "2"], ["مفاوضات مفتوحة", "3"], ["استفسارات مفتوحة", "4"],
    ["شكاوى مفتوحة", "1"], ["بلاغات بانتظار المراجعة", "5"]]) {
    expect(screen.getByText(label).parentElement?.parentElement).toHaveTextContent(n);
  }
});

test("the list tabs keep the filters and each row opens its read-only page", () => {
  render(<PartnerKindTabs current="negotiations" query="city=3&q=JP" />);
  expect(screen.getByRole("link", { name: "الطلبات" })).toHaveAttribute("href", "/admin/partners?kind=orders&city=3&q=JP");
  expect(screen.getByRole("link", { name: "المفاوضات" })).toHaveAttribute("aria-current", "page");
  const row = toPartnerRow({ id: "o1", reference: "JP1000001", product_name: "جلسة", status: "awaiting_supplier", supplier_id: "s1",
    supplier_name: "مصنع", owner_name: "علي", city: "الرياض", created_at: "2026-12-15T08:00:00Z", total: 420000, stale: true });
  render(<PartnerListTable kind="orders" rows={[row]} />);
  expect(screen.getByRole("link", { name: /JP1000001/ })).toHaveAttribute("href", "/admin/partners/orders/o1");
  expect(screen.getByRole("link", { name: "مصنع" })).toHaveAttribute("href", "/admin/partners/suppliers/s1");
  expect(screen.getByText("متأخر")).toBeInTheDocument();
});

test("the complaint decision needs a note before it is sent; review can start without one", async () => {
  const action = ok();
  const k = toComplaint({ id: "k1", status: "open", side: "owner", kind: "damaged", messages: [] });
  render(<DecisionForm complaint={k} action={action} />);
  fireEvent.click(screen.getByLabelText("تم الحل"));
  fireEvent.click(screen.getByRole("button", { name: "تسجيل القرار" }));
  expect(await screen.findByText("اكتب قرار الإدارة للطرفين (3–1000 حرف)")).toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/نص القرار/), { target: { value: "اتفق الطرفان على الاستبدال" } });
  fireEvent.click(screen.getByRole("button", { name: "تسجيل القرار" }));
  await waitFor(() => expect(action).toHaveBeenCalled());
  expect([args(action).get("status"), args(action).get("note")]).toEqual(["resolved", "اتفق الطرفان على الاستبدال"]);
  expect(screen.getByRole("button", { name: "بدء المراجعة" })).toBeInTheDocument();
});

test("a closed complaint shows no decision form", () => {
  const { container } = render(<DecisionForm complaint={toComplaint({ id: "k1", status: "rejected", messages: [] })} action={ok()} />);
  expect(container).toBeEmptyDOMElement();
});

test("the commission page says nothing is charged and sends the rates", async () => {
  const action = ok();
  render(<CommissionForm state={{ enabled: false, pct: 0, overrides: [{ categoryId: 3, pct: 2 }], recorded30d: 0, orders30d: 0 }}
    categories={[{ id: 3, name: "أثاث" }, { id: 4, name: "إضاءة" }]} action={action} />);
  expect(screen.getByText(/لا تُخصم ولا تُحصّل من المورد ولا تظهر له/)).toBeInTheDocument();
  expect(screen.getByLabelText("نسبة أثاث")).toHaveValue("2");
  fireEvent.change(screen.getByLabelText("النسبة العامة (%)"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "حفظ الإعدادات" }));
  await waitFor(() => expect(action).toHaveBeenCalled());
  expect(args(action).get("pct")).toBe("5");
  expect(args(action).getAll("override_category")).toEqual(["3", "4"]);
});

test("cities are added and edited, never deleted", async () => {
  const add = ok();
  render(<NewCityForm action={add} />);
  fireEvent.change(screen.getByLabelText("الاسم بالعربية"), { target: { value: "أبها" } });
  fireEvent.change(screen.getByLabelText("الاسم بالإنجليزية"), { target: { value: "Abha" } });
  fireEvent.click(screen.getByRole("button", { name: "إضافة مدينة" }));
  await waitFor(() => expect(add).toHaveBeenCalled());
  expect(args(add).get("name_ar")).toBe("أبها");
  render(<CityRow city={{ id: 2, nameAr: "جدة", nameEn: "Jeddah", region: "مكة المكرمة", active: true, suppliers: 4, orders: 9 }} action={ok()} />);
  expect(screen.getByText(/4 موردين · 9 طلبات/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /حذف/ })).not.toBeInTheDocument();
});

test("a report shows the reporter to the admin and takes a decision", async () => {
  const action = ok();
  render(<ReportReview report={toReport({ id: "r1", product_id: "p1", product_name: "جلسة", supplier_id: "s1", supplier_name: "مصنع",
    reporter_name: "علي", reason: "السعر قبل الخصم غير حقيقي", status: "open", offers: [] })} action={action} />);
  expect(screen.getByText(/علي/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "لا مخالفة" }));
  await waitFor(() => expect(action).toHaveBeenCalled());
  expect(args(action).get("decision")).toBe("dismissed");
});

test("the agreement form publishes a new version and shows acceptance", () => {
  render(<AgreementForm state={{ current: { version: 1, body: "نص", publishedAt: "2026-12-15T08:00:00Z" }, accepted: 3, suppliers: 5,
    pending: [{ id: "s1", tradeName: "مصنع" }] }} action={ok()} />);
  expect(screen.getByText(/وافق 3 من 5/)).toBeInTheDocument();
  expect(screen.getByText("مصنع")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "نشر نسخة جديدة" })).toBeInTheDocument();
});
