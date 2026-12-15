import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

for (const path of ["/supplier", "/supplier/products", "/supplier/products/new", "/supplier/onboarding/profile", "/supplier/settings",
  "/admin/suppliers", "/admin/suppliers/products", "/admin/suppliers/categories",
  "/owner/partners", "/owner/partners/inquiries", "/supplier/inbox", "/admin/plans",
  "/owner/partners/orders", "/supplier/orders", "/owner/partners/negotiations", "/supplier/negotiations", "/admin/suppliers/payouts",
  "/admin/partners", "/admin/partners/complaints", "/admin/cities", "/supplier/agreement"]) {
  test(`signed-out visit to ${path} goes to login with next`, async () => {
    const page = await browser.newPage();
    await page.goto(`${BASE}${path}`);
    const url = new URL(page.url());
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe(path);
    await page.close();
  });
}

test("the suppliers page invites a factory to join and links the terms", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/suppliers`);
  await expect(page.getByRole("heading", { level: 1 }).textContent()).resolves.toContain("انضم كمورد");
  expect(await page.getByRole("link", { name: "شروط الموردين" }).first().getAttribute("href")).toBe("/suppliers/terms");
  await page.goto(`${BASE}/suppliers/terms`);
  expect(page.url()).toContain("/suppliers/terms");
  await page.close();
});

test("supplier signup shows its own form", async () => {
  const page = await browser.newPage();
  const res = await page.goto(`${BASE}/signup/supplier`);
  expect(res?.status()).toBe(200);
  expect(await page.locator("form").count()).toBeGreaterThan(0);
  await page.close();
});
