import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

for (const path of ["/owner/onboarding/new", "/owner/onboarding/7d6f2c3e-1a2b-4c5d-8e9f-0a1b2c3d4e5f/details"]) {
  test(`signed-out visit to ${path} goes to login with next`, async () => {
    const page = await browser.newPage();
    await page.goto(`${BASE}${path}`);
    const url = new URL(page.url());
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe(path);
    await page.close();
  });
}
