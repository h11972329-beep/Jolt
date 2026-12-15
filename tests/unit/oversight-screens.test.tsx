import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { toComplaint, toPerformance } from "@/lib/oversight/oversight";
import { ComplaintDialog } from "@/components/oversight/complaint-dialog";
import { ComplaintThread } from "@/components/oversight/complaint-thread";
import { OrderComplaints } from "@/components/oversight/order-complaints";
import { ReviewPanel } from "@/components/oversight/review-panel";
import { ReportDialog } from "@/components/oversight/report-dialog";
import { RatingLine } from "@/components/oversight/rating-line";
import { AgreementBanner, AgreementAccept } from "@/components/oversight/agreement";
import { PerformanceCards } from "@/components/oversight/performance-cards";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const O = "11111111-1111-1111-1111-111111111111";
const ok = () => vi.fn(async () => ({ ok: true, message: "تم" }));
const complaint = (over: Record<string, unknown> = {}) => toComplaint({
  id: "k1", reference: "JC1000001", order_id: O, order_reference: "JP1000001", product_name: "جلسة", side: "owner", kind: "damaged",
  description: "وصلت قطعة مكسورة", status: "open", role: "owner", created_at: "2026-12-15T08:00:00Z", updated_at: "2026-12-15T08:00:00Z",
  messages: [{ side: "owner", body: "وصلت قطعة مكسورة", at: "2026-12-15T08:00:00Z" }, { side: "supplier", body: "سنرسل بديلاً", at: "2026-12-15T09:00:00Z" }],
  ...over,
});

test("the complaint dialog checks the kind and the description before sending", async () => {
  const action = ok();
  render(<ComplaintDialog action={action} order={O} side="owner" />);
  fireEvent.click(screen.getByRole("button", { name: "تقديم شكوى" }));
  fireEvent.click(screen.getByRole("button", { name: "إرسال الشكوى" }));
  expect(await screen.findByText("اختر نوع المشكلة")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("وصل تالفاً"));
  fireEvent.change(screen.getByLabelText(/وصف المشكلة/), { target: { value: "مكسور" } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال الشكوى" }));
  expect(await screen.findByText(/10 أحرف على الأقل/)).toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/وصف المشكلة/), { target: { value: "وصلت قطعة مكسورة من الجلسة" } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال الشكوى" }));
  await waitFor(() => expect(action).toHaveBeenCalled());
  const fd = (action.mock.calls[0] as unknown as [unknown, FormData])[1];
  expect([fd.get("order"), fd.get("kind"), fd.get("side")]).toEqual([O, "damaged", "owner"]);
});

test("order complaints list each complaint with its status and link, and the thread shows sides and a reply box while open", () => {
  render(<OrderComplaints complaints={[complaint()]} base="/owner/partners/complaints" />);
  expect(screen.getByRole("link", { name: /JC1000001/ })).toHaveAttribute("href", "/owner/partners/complaints/k1");
  expect(screen.getByText("مفتوحة")).toBeInTheDocument();
  const { unmount } = render(<ComplaintThread complaint={complaint()} send={ok()} />);
  expect(screen.getByText("سنرسل بديلاً")).toBeInTheDocument();
  expect(screen.getAllByText("المورد").length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "إرسال" })).toBeInTheDocument();
  unmount();
  render(<ComplaintThread complaint={complaint({ status: "resolved", decision_note: "اتفق الطرفان على الاستبدال" })} send={ok()} />);
  expect(screen.getByText("اتفق الطرفان على الاستبدال")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "إرسال" })).not.toBeInTheDocument();
});

test("the review form shows only to the owner of a completed order that is not yet reviewed", () => {
  const actions = { review: ok(), reply: ok() };
  const { rerender } = render(<ReviewPanel order={O} status="delivered" role="owner" review={null} actions={actions} />);
  expect(screen.queryByRole("button", { name: "إرسال التقييم" })).not.toBeInTheDocument();
  rerender(<ReviewPanel order={O} status="completed" role="owner" review={null} actions={actions} />);
  expect(screen.getByRole("button", { name: "إرسال التقييم" })).toBeInTheDocument();
  expect(screen.getAllByRole("radio")).toHaveLength(5);
  const review = { id: "r1", stars: 4, comment: "جودة ممتازة", reply: null, createdAt: "2026-12-15T08:00:00Z", productName: "جلسة", hidden: false };
  rerender(<ReviewPanel order={O} status="completed" role="owner" review={review} actions={actions} />);
  expect(screen.queryByRole("button", { name: "إرسال التقييم" })).not.toBeInTheDocument();
  expect(screen.getByText("جودة ممتازة")).toBeInTheDocument();
  expect(screen.getByLabelText("4 من 5 نجوم")).toBeInTheDocument();
  rerender(<ReviewPanel order={O} status="completed" role="supplier" review={review} actions={actions} />);
  expect(screen.getByRole("button", { name: "نشر الرد" })).toBeInTheDocument();
  rerender(<ReviewPanel order={O} status="completed" role="supplier" review={{ ...review, reply: "شكراً لك" }} actions={actions} />);
  expect(screen.queryByRole("button", { name: "نشر الرد" })).not.toBeInTheDocument();
  expect(screen.getByText("شكراً لك")).toBeInTheDocument();
});

test("the report dialog tells the owner the supplier will not see their name", async () => {
  const action = ok();
  render(<ReportDialog action={action} product={O} />);
  fireEvent.click(screen.getByRole("button", { name: "إبلاغ عن عرض مضلل" }));
  expect(screen.getByText(/لن يظهر اسمك للمورد/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/سبب البلاغ/), { target: { value: "قصير" } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال البلاغ" }));
  expect(await screen.findByText(/10 أحرف على الأقل/)).toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
});

test("the rating line is hidden below three reviews", () => {
  const { container, rerender } = render(<RatingLine rating={{ count: 2, avg: null }} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<RatingLine rating={{ count: 5, avg: 4.2 }} />);
  expect(screen.getByText("4.2 من 5 · 5 تقييماً")).toBeInTheDocument();
});

test("the agreement banner shows only while the current version is not accepted", () => {
  const a = { version: 2, body: "نص الاتفاقية", publishedAt: "2026-12-15T08:00:00Z", accepted: false };
  const { container, rerender } = render(<AgreementBanner agreement={null} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<AgreementBanner agreement={a} />);
  expect(screen.getByRole("link", { name: "راجع الاتفاقية ووافق عليها" })).toHaveAttribute("href", "/supplier/agreement");
  rerender(<AgreementBanner agreement={{ ...a, accepted: true }} />);
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  rerender(<AgreementAccept agreement={a} action={ok()} />);
  expect(screen.getByText("نص الاتفاقية")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "أوافق على الاتفاقية" })).toBeInTheDocument();
  rerender(<AgreementAccept agreement={{ ...a, accepted: true }} action={ok()} />);
  expect(screen.queryByRole("button", { name: "أوافق على الاتفاقية" })).not.toBeInTheDocument();
  expect(screen.getByText(/وافقت على النسخة 2/)).toBeInTheDocument();
});

test("performance cards show the supplier's figures and a dash for missing ones", () => {
  render(<PerformanceCards p={toPerformance({ orders: 4, completed_pct: 75, supplier_cancel_pct: 0, median_first_reply_minutes: null,
    rating: { count: 1, avg: null }, complaints_open: 1, complaints_total: 2, reports: 0 })} />);
  expect(screen.getByText("75%")).toBeInTheDocument();
  expect(screen.getByText("متوسط زمن الرد").parentElement?.parentElement).toHaveTextContent("—");
  expect(screen.getByText("الشكاوى المفتوحة").parentElement?.parentElement).toHaveTextContent("1");
});
