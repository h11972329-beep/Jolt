import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

// Chalet pages stream (cacheComponents), so the status line is sent before the page knows the slug is unknown;
// what matters is that visitors get a clear page and search engines get noindex.
for (const path of ["/c/no-such-chalet-xyz", "/c/no-such-chalet-xyz/services"]) {
  test(`${path} shows «الشاليه غير موجود» and is not indexed`, async () => {
    const page = await browser.newPage();
    await page.goto(`${BASE}${path}`);
    expect(await page.getByRole("heading", { name: "الشاليه غير موجود" }).isVisible()).toBe(true);
    expect(await page.locator('meta[name="robots"][content*="noindex"]').count()).toBeGreaterThan(0);
    await page.close();
  });
}

test("an unknown tracking link shows «الحجز غير موجود» and is not indexed", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/t/${"0".repeat(48)}`);
  expect(await page.getByRole("heading", { name: "الحجز غير موجود" }).isVisible()).toBe(true);
  expect(await page.locator('meta[name="robots"][content*="noindex"]').count()).toBeGreaterThan(0);
  await page.close();
});

test("signed-out visit to /owner/bookings goes to login with next", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/owner/bookings`);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/login");
  expect(url.searchParams.get("next")).toBe("/owner/bookings");
  await page.close();
});
