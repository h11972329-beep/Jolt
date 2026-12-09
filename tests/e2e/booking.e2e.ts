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
