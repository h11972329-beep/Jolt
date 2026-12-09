import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

// The e2e server talks to the configured Supabase project, where no sample orders may exist; the full order flow
// is exercised by the DB tests and the live walkthrough. Here: unknown links fail clearly and are never indexed.
test("an unknown order link shows «الطلب غير موجود», is not indexed and fits 360px", async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  await page.goto(`${BASE}/o/${"0".repeat(48)}`);
  expect(await page.getByRole("heading", { name: "الطلب غير موجود" }).isVisible()).toBe(true);
  expect(await page.locator('meta[name="robots"][content*="noindex"]').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.close();
});

test("signed-out visit to /provider/orders goes to login with next", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/provider/orders`);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/login");
  expect(url.searchParams.get("next")).toBe("/provider/orders");
  await page.close();
});
