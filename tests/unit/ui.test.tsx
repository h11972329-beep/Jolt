import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Stepper } from "@/components/ui/stepper";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";

test("loading button is disabled and busy", () => {
  render(<Button loading>حفظ</Button>);
  const btn = screen.getByRole("button", { name: /حفظ/ });
  expect(btn).toBeDisabled();
  expect(btn).toHaveAttribute("aria-busy", "true");
});

test("input with error is invalid and announces the message", () => {
  render(<Input aria-label="الاسم" error="مطلوب" />);
  expect(screen.getByLabelText("الاسم")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toHaveTextContent("مطلوب");
});

test("required label shows an asterisk", () => {
  render(<Label required>الاسم</Label>);
  expect(screen.getByText("*")).toBeInTheDocument();
});

test("stepper shows completion percentage", () => {
  const steps = ["a", "b", "c", "d"].map((k) => ({ key: k, label: k }));
  render(<Stepper steps={steps} current={2} completed={["a", "b"]} />);
  expect(screen.getByText(/50/)).toBeInTheDocument();
});

test("error state retry calls handler once", async () => {
  const onRetry = vi.fn();
  render(<ErrorState onRetry={onRetry} />);
  expect(screen.getByText("حدث خطأ غير متوقع")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test("empty state renders title and action", () => {
  render(<EmptyState title="لا توجد حجوزات" action={<button>أضف حجز</button>} />);
  expect(screen.getByText("لا توجد حجوزات")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "أضف حجز" })).toBeInTheDocument();
});

test("stat card shows label and value, and skeleton when loading", () => {
  const { rerender } = render(<StatCard label="الإيرادات" value="12,000 ر.س" />);
  expect(screen.getByText("12,000 ر.س")).toBeInTheDocument();
  rerender(<StatCard label="الإيرادات" value="12,000 ر.س" loading />);
  expect(screen.queryByText("12,000 ر.س")).toBeNull();
  expect(screen.getByLabelText("جارٍ التحميل")).toBeInTheDocument();
});
