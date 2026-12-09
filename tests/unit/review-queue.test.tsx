import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { ReviewQueue } from "@/components/admin/review-queue";

const item = {
  id: "p1", title: "مؤسسة المرح", subtitle: "الرياض · أُرسل 9 ديسمبر",
  details: [{ label: "مدن التغطية", value: "الرياض، جدة" }, { label: "الخدمات", value: "2" }], images: [],
};

test("shows the empty text when nothing waits", () => {
  render(<ReviewQueue heading="موردون بانتظار المراجعة" kind="provider" items={[]} action={vi.fn()} />);
  expect(screen.getByText("لا شيء بانتظار المراجعة الآن.")).toBeInTheDocument();
});

test("a row shows its coverage cities", () => {
  render(<ReviewQueue heading="موردون بانتظار المراجعة" kind="provider" items={[item]} action={vi.fn()} />);
  expect(screen.getByText("الرياض، جدة")).toBeInTheDocument();
});

test("returning needs a note before anything is sent", async () => {
  const action = vi.fn().mockResolvedValue({ ok: true });
  render(<ReviewQueue heading="موردون بانتظار المراجعة" kind="provider" items={[item]} action={action} />);
  fireEvent.click(screen.getByRole("button", { name: "إعادة للتعديل" }));
  const dialog = await screen.findByRole("dialog");
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "تأكيد" })); });
  expect(within(dialog).getByText("اكتب سبباً واضحاً للمورد")).toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
});

test("services offer approve and reject", () => {
  render(<ReviewQueue heading="خدمات بانتظار المراجعة" kind="service" items={[{ ...item, id: "s1" }]} action={vi.fn()} />);
  expect(screen.getByRole("button", { name: "اعتماد" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفض" })).toBeInTheDocument();
});
