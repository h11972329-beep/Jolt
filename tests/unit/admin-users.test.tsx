import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { UsersTable, type AdminUserRow } from "@/components/admin/users-table";

const act = vi.fn(async () => ({ ok: true, message: "تم", at: 1 }));
const base: AdminUserRow = { id: "u1", fullName: "أحمد المالك", email: "a@example.com", phone: "0555000001", roles: ["owner"], status: "active", createdAt: "2026-12-01T05:00:00Z" };
const rowOf = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

test("super admins cannot be suspended", () => {
  render(<UsersTable rows={[base, { ...base, id: "u2", fullName: "مدير المنصة", roles: ["super_admin"] }]} setStatus={act} />);
  expect(within(rowOf("أحمد المالك")).getByRole("button", { name: "إيقاف" })).toBeInTheDocument();
  expect(within(rowOf("مدير المنصة")).queryByRole("button", { name: "إيقاف" })).toBeNull();
});

test("suspending needs a reason", () => {
  render(<UsersTable rows={[base]} setStatus={act} />);
  fireEvent.click(screen.getByRole("button", { name: "إيقاف" }));
  const dialog = screen.getByRole("dialog");
  const confirm = within(dialog).getByRole("button", { name: "تأكيد" });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText(/سبب الإيقاف/), { target: { value: "مخالفة" } });
  expect(confirm).toBeEnabled();
});

test("suspended users show their status and can be reactivated", () => {
  render(<UsersTable rows={[{ ...base, status: "suspended" }]} setStatus={act} />);
  const row = within(rowOf("أحمد المالك"));
  expect(row.getByText("موقوف")).toBeInTheDocument();
  expect(row.getByRole("button", { name: "إعادة تفعيل" })).toBeInTheDocument();
  expect(row.queryByRole("button", { name: "إيقاف" })).toBeNull();
});
