import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ServiceReach } from "@/components/provider/service-reach";

const rows = [
  { propertyId: "a", propertyName: "شاليه الريم", city: "الرياض", slug: "al-reem", shown: true, orders: 5, completed: 4 },
  { propertyId: "b", propertyName: "شاليه النخيل", city: "الرياض", slug: null, shown: false, orders: 1, completed: 1 },
];

test("the card sums where the service is shown and how many orders it brought", () => {
  render(<ServiceReach rows={rows} />);
  expect(screen.getByText("معروضة في 1 شاليه · 6 طلب")).toBeTruthy();
});

test("each chalet is listed with its orders, a public link and whether it still shows the service", () => {
  render(<ServiceReach rows={rows} />);
  expect(screen.getByRole("link", { name: "شاليه الريم" }).getAttribute("href")).toBe("/c/al-reem");
  expect(screen.getByText("شاليه النخيل")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "شاليه النخيل" })).toBeNull();
  expect(screen.getByText("5 طلب")).toBeTruthy();
  expect(screen.getByText("متوقفة")).toBeTruthy();
});

test("a service no chalet shows yet says so", () => {
  render(<ServiceReach rows={[]} />);
  expect(screen.getByText("لم يضفها أي شاليه بعد")).toBeTruthy();
});
