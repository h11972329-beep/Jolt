import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { FlagsList, FLAG_COPY, type AdminFlagRow } from "@/components/admin/flags-list";

const rows: AdminFlagRow[] = (Object.keys(FLAG_COPY) as (keyof typeof FLAG_COPY)[]).map((key, i) => ({
  key, enabled: i % 2 === 0, updatedAt: "2026-12-10T09:30:00Z", updatedBy: i === 0 ? "مدير المنصة" : null,
}));

test("renders the eight switches with their copy and last change", () => {
  render(<FlagsList rows={rows} setFlag={vi.fn()} />);
  expect(screen.getAllByRole("switch")).toHaveLength(8);
  for (const c of Object.values(FLAG_COPY)) expect(screen.getByText(c.title)).toBeInTheDocument();
  expect(screen.getByText(/آخر تغيير: مدير المنصة · /)).toBeInTheDocument();
});

test("asks for confirmation before changing a flag", async () => {
  const setFlag = vi.fn(async () => ({ ok: true, message: "تم", at: 1 }));
  render(<FlagsList rows={rows} setFlag={setFlag} />);
  fireEvent.click(screen.getByRole("switch", { name: FLAG_COPY.online_payments.title }));
  expect(setFlag).not.toHaveBeenCalled();
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "تأكيد التغيير" }));
  await vi.waitFor(() => expect(setFlag).toHaveBeenCalled());
  const fd = (setFlag.mock.calls[0] as unknown as [unknown, FormData])[1];
  expect(fd.get("key")).toBe("online_payments");
  expect(fd.get("enabled")).toBe("true");
});

test("service-provider and supplier signup switches are named apart", () => {
  expect(FLAG_COPY.provider_signup.title).toBe("تسجيل مقدمي الخدمات");
  expect(FLAG_COPY.supplier_signup.title).toBe("تسجيل الموردين (شركاء Jolt)");
  expect(FLAG_COPY.supplier_product_prereview.title).toBe("مراجعة منتجات الموردين قبل النشر");
});
