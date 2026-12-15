import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { MessageForm } from "@/components/admin/message-form";
import { GrowthCharts } from "@/components/admin/growth-charts";
import { messageSchema } from "@/lib/admin/messages";

const sent = (fn: ReturnType<typeof vi.fn>) => Object.fromEntries((fn.mock.calls[0] as unknown as [unknown, FormData])[1]);

test("a message goes to everyone by default, with a title and text", async () => {
  const send = vi.fn(async () => ({ ok: true, message: "تم" }));
  render(<MessageForm action={send} find={vi.fn(async () => [])} />);
  expect(screen.getByRole("radio", { name: "الجميع" })).toBeChecked();
  fireEvent.change(screen.getByLabelText("العنوان"), { target: { value: "عرض الصيف" } });
  fireEvent.change(screen.getByLabelText("نص الرسالة"), { target: { value: "خصم على الباقات هذا الأسبوع." } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال الرسالة" }));
  await waitFor(() => expect(send).toHaveBeenCalled());
  expect(sent(send)).toMatchObject({ audience: "all", title: "عرض الصيف", body: "خصم على الباقات هذا الأسبوع." });
});

test("to one account: search, pick, and the account id is sent", async () => {
  const send = vi.fn(async () => ({ ok: true, message: "تم" }));
  const find = vi.fn(async () => [{ id: "6f1c2b9e-1d1a-4c55-9a1e-0c9f3d1e2a11", name: "مصنع الراحة", email: "r@x.sa", roles: ["supplier"] }]);
  render(<MessageForm action={send} find={find} />);
  fireEvent.click(screen.getByRole("radio", { name: "حساب محدد" }));
  fireEvent.change(screen.getByLabelText("ابحث بالاسم أو البريد"), { target: { value: "الراحة" } });
  const results = await screen.findByRole("list", { name: "نتائج البحث" });
  expect(within(results).getByText(/مورد/)).toBeInTheDocument();
  fireEvent.click(within(results).getByRole("button"));
  fireEvent.change(screen.getByLabelText("العنوان"), { target: { value: "مرحباً" } });
  fireEvent.change(screen.getByLabelText("نص الرسالة"), { target: { value: "تم اعتماد حسابك." } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال الرسالة" }));
  await waitFor(() => expect(send).toHaveBeenCalled());
  expect(sent(send)).toMatchObject({ audience: "user", user: "6f1c2b9e-1d1a-4c55-9a1e-0c9f3d1e2a11" });
});

test("message input rules", () => {
  const msg = (r: ReturnType<typeof messageSchema.safeParse>) => (r.success ? null : r.error.issues[0]?.message);
  expect(msg(messageSchema.safeParse({ audience: "owners", title: "ab", body: "نص كافٍ" }))).toBe("العنوان بين 3 و80 حرفاً");
  expect(msg(messageSchema.safeParse({ audience: "user", user: "", title: "عنوان", body: "نص كافٍ" }))).toBe("اختر الحساب الذي تُرسل إليه");
  expect(messageSchema.parse({ audience: "owners", user: "", title: " عنوان ", body: " نص الرسالة " })).toEqual({ audience: "owners", user: null, title: "عنوان", body: "نص الرسالة" });
});

test("growth and revenue are two charts with legends and readable tables", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, chalets: i, owners: 1, suppliers: 0, providers: 0,
    subscriptions: i === 11 ? 15000 : 0, share: i === 11 ? 700 : 0 }));
  render(<GrowthCharts rows={rows} />);
  expect(screen.getAllByRole("img")).toHaveLength(2);
  expect(screen.getAllByRole("list", { name: "المفتاح" })).toHaveLength(2);
  const tables = screen.getAllByRole("table");
  expect(within(tables[1]).getByText("ديسمبر 2026").closest("tr")).toHaveTextContent("150");
});
