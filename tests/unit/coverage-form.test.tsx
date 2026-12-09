import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { CoverageForm } from "@/components/provider/coverage-form";

const cities = [{ id: 1, name: "الرياض" }, { id: 2, name: "جدة" }];

test("fee and travel time are asked only for checked cities", () => {
  render(<CoverageForm action={vi.fn()} cities={cities} initial={[{ cityId: 1, deliveryFee: 5000, travelMinutes: 40 }]} />);
  expect(screen.getByLabelText("رسوم التوصيل إلى الرياض (ر.س)")).toHaveValue("50");
  expect(screen.getByLabelText("زمن الوصول إلى الرياض (دقيقة)")).toHaveValue("40");
  expect(screen.queryByLabelText("رسوم التوصيل إلى جدة (ر.س)")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "جدة" }));
  expect(screen.getByLabelText("رسوم التوصيل إلى جدة (ر.س)")).toHaveValue("");
});

test("a failed save keeps what was typed and shows the error", async () => {
  const action = vi.fn().mockResolvedValue({
    ok: false, errors: { coverage: "زمن الوصول بالدقائق بين 5 و600" }, values: { city_2: "on", fee_2: "20", minutes_2: "3" },
  });
  render(<CoverageForm action={action} cities={cities} initial={[]} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "جدة" }));
  fireEvent.change(screen.getByLabelText("رسوم التوصيل إلى جدة (ر.س)"), { target: { value: "20" } });
  fireEvent.change(screen.getByLabelText("زمن الوصول إلى جدة (دقيقة)"), { target: { value: "3" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /حفظ/ })); });
  expect(await screen.findByText("زمن الوصول بالدقائق بين 5 و600")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "جدة" })).toBeChecked();
  expect(screen.getByLabelText("زمن الوصول إلى جدة (دقيقة)")).toHaveValue("3");
});

test("locked while in review", () => {
  render(<CoverageForm action={vi.fn()} cities={cities} initial={[]} locked />);
  expect(screen.getByRole("checkbox", { name: "جدة" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: /حفظ/ })).toBeNull();
});
