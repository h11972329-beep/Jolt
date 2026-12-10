import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { PropertiesTable, type AdminPropertyRow } from "@/components/admin/properties-table";

const act = vi.fn(async () => ({ ok: true, message: "تم", at: 1 }));
const base: AdminPropertyRow = {
  id: "p1", name: "شاليه النخيل", slug: "nakheel", status: "pending_review", bookingsEnabled: false, licenseNumber: "TL-1",
  licenseApprovedAt: null, ownerName: "أحمد", ownerPhone: "0555000001", city: "الرياض", reviewNote: null, updatedAt: "2026-12-10T05:00:00Z",
};
const rowOf = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

test("each status offers its own actions", () => {
  render(<PropertiesTable rows={[base, { ...base, id: "p2", name: "شاليه الواحة", status: "active", licenseApprovedAt: "2026-12-01T00:00:00Z" },
    { ...base, id: "p3", name: "شاليه البحر", status: "suspended", licenseApprovedAt: "2026-12-01T00:00:00Z", reviewNote: "شكاوى" }]}
    review={act} setBookings={act} />);
  const pending = within(rowOf("شاليه النخيل"));
  expect(pending.getByRole("button", { name: "اعتماد" })).toBeInTheDocument();
  expect(pending.getByRole("button", { name: "إعادة للمالك" })).toBeInTheDocument();
  expect(pending.queryByRole("button", { name: "إيقاف" })).toBeNull();
  const active = within(rowOf("شاليه الواحة"));
  expect(active.getByRole("button", { name: "إيقاف" })).toBeInTheDocument();
  expect(active.queryByRole("button", { name: "اعتماد" })).toBeNull();
  const suspended = within(rowOf("شاليه البحر"));
  expect(suspended.getByRole("button", { name: "إعادة تفعيل" })).toBeInTheDocument();
  expect(suspended.getByText("شكاوى")).toBeInTheDocument();
  expect(pending.getByRole("link", { name: /معاينة/ })).toHaveAttribute("href", "/c/nakheel");
});

test("bookings cannot be switched on before the licence is approved", () => {
  render(<PropertiesTable rows={[base, { ...base, id: "p2", name: "شاليه الواحة", status: "active", licenseApprovedAt: "2026-12-01T00:00:00Z" }]}
    review={act} setBookings={act} />);
  expect(within(rowOf("شاليه النخيل")).getByRole("switch", { name: "استقبال الحجوزات" })).toBeDisabled();
  expect(within(rowOf("شاليه النخيل")).getByText("يُفتح بعد اعتماد الترخيص")).toBeInTheDocument();
  expect(within(rowOf("شاليه الواحة")).getByRole("switch", { name: "استقبال الحجوزات" })).toBeEnabled();
});

test("returning to the owner needs a note", () => {
  render(<PropertiesTable rows={[base]} review={act} setBookings={act} />);
  fireEvent.click(screen.getByRole("button", { name: "إعادة للمالك" }));
  const dialog = screen.getByRole("dialog");
  const confirm = within(dialog).getByRole("button", { name: "تأكيد" });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText(/ملاحظة للمالك/), { target: { value: "أكمل الصور" } });
  expect(confirm).toBeEnabled();
});
