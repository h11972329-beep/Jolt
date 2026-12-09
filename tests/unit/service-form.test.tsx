import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { ServiceForm } from "@/components/provider/service-form";

const categories = [{ id: 1, name: "تأجير ألعاب" }, { id: 2, name: "ضيافة" }];

test("category options come from props", () => {
  render(<ServiceForm action={vi.fn()} categories={categories} initial={null} />);
  const select = screen.getByLabelText(/القسم/);
  expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual(["اختر القسم", "تأجير ألعاب", "ضيافة"]);
});

test("a bad price shows its error under the price field and keeps the input", async () => {
  const action = vi.fn().mockResolvedValue({ ok: false, errors: { price: "أدخل السعر بالريال، مثل 350" }, values: { name: "نطيطة", price: "abc", category: "2" } });
  render(<ServiceForm action={action} categories={categories} initial={null} />);
  fireEvent.change(screen.getByLabelText(/السعر/), { target: { value: "abc" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /حفظ|إضافة/ })); });
  const price = screen.getByLabelText(/السعر/);
  expect(price).toHaveAccessibleDescription("أدخل السعر بالريال، مثل 350");
  expect(price).toHaveValue("abc");
  expect(screen.getByLabelText(/القسم/)).toHaveValue("2");
});

test("saved price shows in riyals", () => {
  render(<ServiceForm action={vi.fn()} categories={categories}
    initial={{ name: "نطيطة", categoryId: 1, description: null, price: 35000, durationMinutes: 180, deliveryTerms: null, setupTerms: null }} />);
  expect(screen.getByLabelText(/السعر/)).toHaveValue("350");
  expect(screen.getByLabelText(/مدة التأجير/)).toHaveValue("180");
});
