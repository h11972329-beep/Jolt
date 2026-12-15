import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { parseDetails } from "@/lib/onboarding/schemas";
import { parseDistrictRates } from "@/lib/provider/schemas";
import { CoverageForm } from "@/components/provider/coverage-form";
import { DetailsForm } from "@/components/onboarding/steps/details-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const cities = [{ id: 1, name: "الرياض" }, { id: 2, name: "جدة" }];
const districts = [{ id: 10, cityId: 1, name: "حي النرجس" }, { id: 11, cityId: 1, name: "حي الملقا" }, { id: 20, cityId: 2, name: "حي الروضة" }];
const details = { name: "شاليه الورد", type: "chalet", city: "1", address: "شارع الورد", description: "شاليه عائلي", location: "", slug: "rose-chalet" };

test("the chalet's district is optional and read as a number", () => {
  const a = parseDetails({ ...details, district: "10" });
  expect(a.ok && a.data.districtId).toBe(10);
  const b = parseDetails({ ...details, district: "" });
  expect(b.ok && b.data.districtId).toBeNull();
  expect(parseDetails({ ...details, district: "x" })).toEqual({ ok: false, errors: { district: "اختر الحي من القائمة" } });
});

test("the district list follows the chosen city", () => {
  render(<DetailsForm action={vi.fn()} storageKey={null} savedAt="" cities={cities} districts={districts}
    initial={{ name: "", type: "chalet", cityId: 1, districtId: 11, address: "", description: "", location: "", slug: "rose" }} />);
  const district = screen.getByLabelText("الحي") as HTMLSelectElement;
  expect(district).toHaveValue("11");
  expect([...district.options].map((o) => o.text)).toEqual(["بدون تحديد", "حي النرجس", "حي الملقا"]);
  fireEvent.change(screen.getByLabelText(/المدينة/), { target: { value: "2" } });
  const after = screen.getByLabelText("الحي") as HTMLSelectElement;
  expect([...after.options].map((o) => o.text)).toEqual(["بدون تحديد", "حي الروضة"]);
  expect(after).toHaveValue("");
});

test("a city without districts asks for none", () => {
  render(<DetailsForm action={vi.fn()} storageKey={null} savedAt="" cities={cities} districts={[]}
    initial={{ name: "", type: "chalet", cityId: 1, districtId: null, address: "", description: "", location: "", slug: "rose" }} />);
  expect(screen.queryByLabelText("الحي")).toBeNull();
});

test("district prices: both fields or neither, in halalas", () => {
  expect(parseDistrictRates({ dfee_10: "٢٠", dmin_10: "15", dfee_11: "", dmin_11: "" }))
    .toEqual({ ok: true, data: [{ districtId: 10, deliveryFee: 2000, travelMinutes: 15 }] });
  expect(parseDistrictRates({ dfee_10: "20", dmin_10: "" })).toEqual({ ok: false, errors: { coverage: "أدخل رسوم التوصيل وزمن الوصول للحي معاً، أو اتركهما فارغين" } });
  expect(parseDistrictRates({ dfee_10: "2000", dmin_10: "15" })).toEqual({ ok: false, errors: { coverage: "رسوم التوصيل بين 0 و1000 ريال" } });
  expect(parseDistrictRates({ dfee_10: "0", dmin_10: "700" })).toEqual({ ok: false, errors: { coverage: "زمن الوصول بالدقائق بين 5 و600" } });
});

test("a checked city offers its districts' own fee and time, blank meaning the city's", () => {
  render(<CoverageForm action={vi.fn()} cities={cities} districts={districts}
    initial={[{ cityId: 1, deliveryFee: 5000, travelMinutes: 40 }]} districtRates={[{ districtId: 11, deliveryFee: 2500, travelMinutes: 20 }]} />);
  expect(screen.getByLabelText("رسوم التوصيل إلى حي الملقا (ر.س)")).toHaveValue("25");
  expect(screen.getByLabelText("زمن الوصول إلى حي الملقا (دقيقة)")).toHaveValue("20");
  expect(screen.getByLabelText("رسوم التوصيل إلى حي النرجس (ر.س)")).toHaveValue("");
  expect(screen.getByLabelText("رسوم التوصيل إلى حي النرجس (ر.س)")).toHaveAttribute("placeholder", "50");
  expect(screen.queryByLabelText("رسوم التوصيل إلى حي الروضة (ر.س)")).toBeNull();
});
