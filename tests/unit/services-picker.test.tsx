import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { ServicesPicker } from "@/components/owner/services-picker";

const categories = [{ id: 1, name: "تأجير ألعاب" }, { id: 2, name: "ضيافة" }, { id: 3, name: "تصوير" }, { id: 4, name: "تنظيف" }];
const row = (id: string, categoryId: number, name: string, enabled = false) =>
  ({ serviceId: id, categoryId, name, price: 35000, deliveryFee: 5000, travelMinutes: 40, coverUrl: null, enabled });
const rows = [row("a", 2, "قهوة عربية"), row("b", 1, "نطيطة", true)];

test("groups rows under their categories, in category order", () => {
  render(<ServicesPicker propertyId="p" premium marketplaceOn categories={categories} rows={rows} toggle={vi.fn()} />);
  const groups = screen.getAllByRole("region");
  expect(groups.map((g) => within(g).getByRole("heading").textContent)).toEqual(["تأجير ألعاب", "ضيافة"]);
  expect(within(groups[0]).getByText("نطيطة")).toBeInTheDocument();
  expect(screen.getAllByText("يصل خلال 40 دقيقة")).toHaveLength(2);
});

test("on the basic plan the switches are disabled under the premium card", () => {
  render(<ServicesPicker propertyId="p" premium={false} marketplaceOn categories={categories} rows={rows} toggle={vi.fn()} />);
  expect(screen.getByText("ربط الخدمات متاح في خطة بريميوم — تزيد دخلك بعمولة على كل طلب")).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "عرض قهوة عربية" })).toBeDisabled();
});

test("a failed toggle reverts the switch and shows the message", async () => {
  const toggle = vi.fn().mockResolvedValue({ ok: false, message: "هذه الخدمة لا تغطي مدينة الشاليه" });
  render(<ServicesPicker propertyId="p" premium marketplaceOn categories={categories} rows={rows} toggle={toggle} />);
  const sw = screen.getByRole("switch", { name: "عرض قهوة عربية" });
  await act(async () => { fireEvent.click(sw); });
  expect(toggle).toHaveBeenCalledWith("p", "a", true);
  expect(await screen.findByText("هذه الخدمة لا تغطي مدينة الشاليه")).toBeInTheDocument();
  expect(sw).toHaveAttribute("aria-checked", "false");
});

test("empty city and marketplace-off notes", () => {
  render(<ServicesPicker propertyId="p" premium marketplaceOn={false} categories={categories} rows={[]} toggle={vi.fn()} />);
  expect(screen.getByText("لا توجد خدمات معتمدة في مدينتك بعد")).toBeInTheDocument();
  expect(screen.getByText("تظهر الخدمات لضيوفك عند تفعيل سوق الخدمات")).toBeInTheDocument();
});

test("on the basic plan an owner can still switch off a service they had on", async () => {
  const toggle = vi.fn().mockResolvedValue({ ok: true });
  render(<ServicesPicker propertyId="p" premium={false} marketplaceOn categories={categories} rows={rows} toggle={toggle} />);
  const on = screen.getByRole("switch", { name: "عرض نطيطة" });
  expect(on).toBeEnabled();
  expect(screen.getByRole("switch", { name: "عرض قهوة عربية" })).toBeDisabled();
  await act(async () => { fireEvent.click(on); });
  expect(toggle).toHaveBeenCalledWith("p", "b", false);
  expect(on).toHaveAttribute("aria-checked", "false");
  expect(on).toBeDisabled();
});
