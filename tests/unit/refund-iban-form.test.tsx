import { render, screen } from "@testing-library/react";
import { RefundIbanForm } from "@/components/payments/refund-iban-form";
import { parseRefundIban } from "@/lib/payments/refund-iban";

const fd = (iban: string, name: string) => { const f = new FormData(); f.set("iban", iban); f.set("name", name); return f; };

test("refund IBAN accepts spaces and Arabic digits", () => {
  expect(parseRefundIban(fd("SA03 8000 ٠٠٠٠ 6080 1016 7519", " سارة أحمد "))).toEqual(
    { ok: true, iban: "SA0380000000608010167519", name: "سارة أحمد" });
});

test("a bad checksum or a missing name is refused in Arabic", () => {
  expect(parseRefundIban(fd("SA0380000000608010167518", "سارة"))).toEqual({ ok: false, errors: { iban: "رقم الآيبان غير صحيح" } });
  expect(parseRefundIban(fd("SA0380000000608010167519", "س"))).toEqual({ ok: false, errors: { name: "أدخل الاسم كما في البنك" } });
});

test("the form asks for the IBAN and the name, and shows errors and the saved line", () => {
  const save = async () => ({ ok: false });
  const { rerender } = render(<RefundIbanForm save={save} />);
  expect(screen.getByText("أدخل آيبانك لاسترداد المبلغ")).toBeInTheDocument();
  expect(screen.getByLabelText("الآيبان")).toBeInTheDocument();
  expect(screen.getByLabelText("الاسم كما في البنك")).toBeInTheDocument();
  rerender(<RefundIbanForm save={save} initial={{ ok: true }} key="ok" />);
  expect(screen.getByText("سيُحوَّل المبلغ إلى حسابك خلال أيام العمل.")).toBeInTheDocument();
  rerender(<RefundIbanForm save={save} initial={{ ok: false, errors: { iban: "رقم الآيبان غير صحيح" } }} key="e" />);
  expect(screen.getByText("رقم الآيبان غير صحيح")).toBeInTheDocument();
});

test("final review: invisible direction marks copied from a banking app are ignored", () => {
  expect(parseRefundIban(fd("‏SA03‎ 8000 0000 6080 1016 7519⁩", "سارة"))).toEqual(
    { ok: true, iban: "SA0380000000608010167519", name: "سارة" });
});
