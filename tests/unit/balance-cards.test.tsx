import { render, screen } from "@testing-library/react";
import { BalanceCards } from "@/components/finance/balance-cards";

test("balance cards show pending, available and frozen with the 3-day note", () => {
  render(<BalanceCards balance={{ pending: 12_500, available: 40_000, frozen: 3_000, inPayouts: 0 }} />);
  expect(screen.getByText("قيد الانتظار")).toBeInTheDocument();
  expect(screen.getByText("متاح للتحويل")).toBeInTheDocument();
  expect(screen.getByText("مجمّد")).toBeInTheDocument();
  expect(screen.getByText(/125/)).toBeInTheDocument();
  expect(screen.getByText(/400/)).toBeInTheDocument();
  expect(screen.getByText(/30/)).toBeInTheDocument();
  expect(screen.getByText(/بعد 3 أيام/)).toBeInTheDocument();
  expect(screen.queryByText("قيد التحويل")).toBeNull();
});

test("money already in a payout shows as its own card", () => {
  render(<BalanceCards balance={{ pending: 0, available: 0, frozen: 0, inPayouts: 9_900 }} />);
  expect(screen.getByText("قيد التحويل")).toBeInTheDocument();
  expect(screen.getByText(/99/)).toBeInTheDocument();
});
