import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { SupplierCentreTabs } from "@/components/purchases/supplier-tabs";
import { NegotiationStats } from "@/components/supplier/engagement-stats";
import { SupplierNav } from "@/components/app/supplier-nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/supplier/negotiations/abc", useRouter: () => ({ refresh: vi.fn() }) }));

test("the customers centre has a negotiation tab with the count waiting for the supplier", () => {
  render(<SupplierCentreTabs current="negotiations" myTurn={4} />);
  const tab = screen.getByRole("link", { name: /التفاوض/ });
  expect(tab).toHaveAttribute("href", "/supplier/negotiations");
  expect(tab).toHaveAttribute("aria-current", "page");
  expect(tab).toHaveTextContent("4");
});

test("no count badge when nothing waits", () => {
  render(<SupplierCentreTabs current="orders" myTurn={0} />);
  expect(screen.getByRole("link", { name: "التفاوض" })).not.toHaveAttribute("aria-current");
});

test("the supplier home shows negotiations waiting for a reply", () => {
  render(<NegotiationStats myTurn={2} open={5} />);
  expect(screen.getByRole("link", { name: "مفاوضات بانتظار ردّك: 2" })).toHaveAttribute("href", "/supplier/negotiations?filter=my_turn");
  expect(screen.getByText("مفاوضات مفتوحة")).toBeInTheDocument();
});

test("the customers centre stays highlighted on negotiation pages", () => {
  render(<SupplierNav />);
  expect(screen.getAllByRole("link", { name: /مركز العملاء والطلبات/ })[0]).toHaveAttribute("aria-current", "page");
});
