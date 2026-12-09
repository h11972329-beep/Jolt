import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { BankAccountForm } from "@/components/finance/bank-account-form";

const initial = { bankName: "الراجحي", iban: "SA0380000000608010167519", beneficiaryName: "محمد علي", nationalIdLast4: null, status: "verified", hasDoc: true };

test("the bank form shows «قيد المراجعة» after an edit and «موثّق» when verified", async () => {
  const save = vi.fn(async () => ({ ok: true, status: "pending" as const }));
  const upload = vi.fn(async () => ({ ok: true }));
  render(<BankAccountForm save={save} upload={upload} initial={initial} />);
  expect(screen.getByText("موثّق")).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "حفظ الحساب" })); });
  expect(save).toHaveBeenCalled();
  expect(await screen.findByText("قيد المراجعة")).toBeInTheDocument();
  expect(screen.queryByText("موثّق")).toBeNull();
});

test("the proof upload waits for a saved account", () => {
  render(<BankAccountForm save={vi.fn()} upload={vi.fn()} initial={null} />);
  expect(screen.getByText(/احفظ الحساب أولاً/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/مستند إثبات/)).toBeNull();
});
