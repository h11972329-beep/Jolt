import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/owner/(manage)/actions", () => ({
  addDateRule: vi.fn(), addSeason: vi.fn(), deleteRule: vi.fn(), setMinNights: vi.fn(),
}));

import { RulesPanel } from "@/components/owner/rules-panel";

test("every label in the rules panel points at its own input (no duplicate ids)", () => {
  const { container } = render(
    <RulesPanel propertyId="p1" basePrice={50000} weekendPrice={null} minNights={1}
      bookingUnit="night" rules={[]} today="2027-01-01" />,
  );
  const ids = [...container.querySelectorAll("input[id]")].map((i) => i.id);
  expect(new Set(ids).size).toBe(ids.length);
  const datePrice = screen.getByLabelText("السعر (ر.س)") as HTMLInputElement;
  expect(datePrice.closest("form")?.textContent).toContain("إضافة سعر ليوم محدد");
  const seasonPrice = screen.getByLabelText("سعر الليلة (ر.س)") as HTMLInputElement;
  expect(seasonPrice.closest("form")?.textContent).toContain("إضافة موسم");
});
