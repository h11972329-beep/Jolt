import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

for (const path of ["/provider", "/provider/onboarding/business", "/provider/onboarding/review"]) {
  test(`signed-out visit to ${path} goes to login with next`, async () => {
    const page = await browser.newPage();
    await page.goto(`${BASE}${path}`);
    const url = new URL(page.url());
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe(path);
    await page.close();
  });
}
