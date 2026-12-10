import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { ComplaintsQueue, InquiriesList, type AdminComplaintRow, type AdminInquiryRow } from "@/components/admin/support-queues";

const act = vi.fn(async () => ({ ok: true, message: "تم", at: 1 }));
const row: AdminComplaintRow = {
  id: "c1", subject: "الماء مقطوع", body: "لا يوجد ماء منذ الصباح", status: "open", resolution: null, reporterKind: "guest",
  reporterName: null, reporterPhone: "0555000001", bookingRef: "a1b2c3d4", orderRef: null, propertyName: "شاليه النخيل",
  assignedName: null, createdAt: "2026-12-10T09:00:00Z",
};

test("a guest complaint shows its badge and resolving needs a reply", () => {
  render(<ComplaintsQueue rows={[row]} update={act} />);
  expect(screen.getByText("ضيف")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تولّيت" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "حل الشكوى" }));
  const dialog = screen.getByRole("dialog");
  const confirm = within(dialog).getByRole("button", { name: "حل الشكوى" });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText(/الرد/), { target: { value: "تم إصلاح الماء" } });
  expect(confirm).toBeEnabled();
});

test("owner and provider badges", () => {
  render(<ComplaintsQueue rows={[{ ...row, id: "c2", reporterKind: "owner", reporterName: "أحمد" }, { ...row, id: "c3", reporterKind: "provider", reporterName: "مورد" }]} update={act} />);
  expect(screen.getByText("مالك")).toBeInTheDocument();
  expect(screen.getByText("مورد", { selector: "span" })).toBeInTheDocument();
});

test("inquiries offer a status change", () => {
  const inq: AdminInquiryRow = { id: "i1", name: "سارة", phone: "0555000002", email: null, message: "أريد الاشتراك", status: "new", createdAt: "2026-12-10T09:00:00Z" };
  render(<InquiriesList rows={[inq]} update={act} />);
  expect(screen.getByText("أريد الاشتراك")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تم التواصل" })).toBeInTheDocument();
});
