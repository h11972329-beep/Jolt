import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { AvailabilityForm } from "@/components/provider/availability-form";
import { weekdayLabels } from "@/lib/provider/weekdays";

test("the week starts on Sunday", () => {
  expect(weekdayLabels().map((d) => d.label)).toEqual(["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]);
  expect(weekdayLabels()[0].value).toBe(0);
});

test("checked days survive a failed save", async () => {
  const action = vi.fn().mockResolvedValue({ ok: false, errors: { end: "وقت النهاية بعد وقت البداية" }, values: { weekdays: ["4", "5"], start: "20:00", end: "10:00" } });
  render(<AvailabilityForm action={action} initial={{ weekdays: [0, 1, 2, 3, 4, 5, 6], start: "08:00", end: "23:00" }} />);
  for (const d of ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "السبت"]) fireEvent.click(screen.getByRole("checkbox", { name: d }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /حفظ/ })); });
  expect(await screen.findByText("وقت النهاية بعد وقت البداية")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "الخميس" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "الجمعة" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "الأحد" })).not.toBeChecked();
  expect(screen.getByLabelText("من")).toHaveValue("20:00");
});
