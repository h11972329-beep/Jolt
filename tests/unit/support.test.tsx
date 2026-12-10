import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { complaintSchema } from "@/lib/support/schemas";
import { ComplaintForm } from "@/components/support/complaint-form";
import { ComplaintsList, type ComplaintRow } from "@/components/support/complaints-list";

test("the schema rejects a short subject and body", () => {
  const r = complaintSchema.safeParse({ subject: " ab ", body: "short" });
  expect(r.success).toBe(false);
  const msgs = r.error!.issues.map((i) => i.message);
  expect(msgs).toContain("اكتب عنواناً من 3 أحرف على الأقل");
  expect(msgs).toContain("اكتب التفاصيل في 10 أحرف على الأقل");
  expect(complaintSchema.parse({ subject: "  مشكلة  ", body: "الماء مقطوع منذ الصباح" })).toEqual({ subject: "مشكلة", body: "الماء مقطوع منذ الصباح" });
});

test("the form shows field errors, then the success message", async () => {
  const submit = vi.fn()
    .mockResolvedValueOnce({ ok: false, errors: { subject: "اكتب عنواناً من 3 أحرف على الأقل" } })
    .mockResolvedValueOnce({ ok: true });
  render(<ComplaintForm submit={submit} heading="أبلغنا" />);
  fireEvent.click(screen.getByRole("button", { name: "إرسال الشكوى" }));
  expect(await screen.findByText("اكتب عنواناً من 3 أحرف على الأقل")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "إرسال الشكوى" }));
  expect(await screen.findByText("وصلت شكواك، سنرد عليك قريباً.")).toBeInTheDocument();
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
});

test("the list names the four statuses and shows the reply", () => {
  const base: ComplaintRow = { id: "1", subject: "أ", status: "open", resolution: null, createdAt: "2026-12-10T09:00:00Z" };
  render(<ComplaintsList rows={[base, { ...base, id: "2", subject: "ب", status: "in_progress" },
    { ...base, id: "3", subject: "ج", status: "resolved", resolution: "أصلحنا الماء" }, { ...base, id: "4", subject: "د", status: "closed" }]} />);
  for (const s of ["مفتوحة", "قيد المعالجة", "محلولة", "مغلقة"]) expect(screen.getByText(s)).toBeInTheDocument();
  expect(screen.getByText("أصلحنا الماء")).toBeInTheDocument();
});
