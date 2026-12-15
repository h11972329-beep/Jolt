import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { EarningsVisual } from "@/components/marketing/earnings-visual";
import { formatSAR } from "@/lib/money";

const ex = { total: 30000, provider: 22000, owner: 8000, platform: 0 };

test("the ring shows the owner's share of one order, with each party's amount", () => {
  render(<EarningsVisual example={ex} />);
  const ring = screen.getByRole("img", { name: /نصيبك 27% من كل طلب/ });
  expect(ring).toBeInTheDocument();
  expect(screen.getByText("سعر الخدمة").parentElement).toHaveTextContent(formatSAR(30000));
  expect(screen.getByText("مقدم الخدمة").closest("div")).toHaveTextContent(formatSAR(22000));
  expect(screen.getByText("أنت (صاحب الشاليه)").closest("div")).toHaveTextContent(formatSAR(8000));
  expect(screen.getByText(/مثال توضيحي — النسب يحددها Jolt/)).toBeInTheDocument();
});

test("the slider turns orders per month into a monthly estimate", () => {
  render(<EarningsVisual example={ex} />);
  const slider = screen.getByRole("slider", { name: "عدد الطلبات في الشهر" });
  expect(slider).toHaveValue("10");
  expect(screen.getByTestId("monthly")).toHaveTextContent(formatSAR(80000));
  fireEvent.change(slider, { target: { value: "25" } });
  expect(screen.getByText("25 طلباً")).toBeInTheDocument();
  expect(screen.getByTestId("monthly")).toHaveTextContent(formatSAR(200000));
});
