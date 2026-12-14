import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { SUPPLIER_TERMS, SUPPLIER_TERMS_VERSION } from "@/lib/supplier/terms";
import { FLAG_DEFAULTS } from "@/lib/flags";

const flags = vi.hoisted(() => ({ value: {} as Record<string, boolean> }));
vi.mock("@/lib/flags.server", () => ({ getFlags: async () => flags.value }));

test("supplier terms are version v1 and state the five rules", () => {
  expect(SUPPLIER_TERMS_VERSION).toBe("v1");
  const text = SUPPLIER_TERMS.flatMap((s) => s.body).join(" ");
  expect(SUPPLIER_TERMS).toHaveLength(5);
  expect(text).toContain("دقة المواصفات والأسعار والمخزون");
  expect(text).toContain("لا يتغير السعر بعد موافقة العميل");
  expect(text).toContain("حقيقياً");
  expect(text).toContain("ليست البائع");
  expect(text).toContain("لا توجد رسوم أو عمولة");
});

test("/suppliers links to supplier signup while signup is open", async () => {
  flags.value = { ...FLAG_DEFAULTS, supplier_signup: true };
  const { default: Page } = await import("@/app/(marketing)/suppliers/page");
  render(await Page());
  expect(screen.getByRole("link", { name: "سجّل كمورد" })).toHaveAttribute("href", "/signup/supplier");
  expect(screen.getByRole("link", { name: "شروط الموردين" })).toHaveAttribute("href", "/suppliers/terms");
});

test("/suppliers shows «قريباً» when supplier signup is closed", async () => {
  flags.value = { ...FLAG_DEFAULTS, supplier_signup: false };
  const { default: Page } = await import("@/app/(marketing)/suppliers/page");
  render(await Page());
  expect(screen.queryByRole("link", { name: "سجّل كمورد" })).toBeNull();
  expect(screen.getByText("قريباً")).toBeInTheDocument();
});
