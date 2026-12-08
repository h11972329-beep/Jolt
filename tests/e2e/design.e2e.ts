import { mkdirSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, SHOTS, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  browser = await chromium.launch();
});
afterAll(async () => browser?.close());

for (const vp of [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1440, height: 900 },
]) {
  test(`design page renders RTL without overflow on ${vp.name}`, async () => {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    const res = await page.goto(`${BASE}/design`, { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
    expect(await page.getAttribute("html", "dir")).toBe("rtl");
    await expect(page.getByRole("heading", { name: "النظام التصميمي" }).count()).resolves.toBe(1);
    expect(await page.locator("[data-swatch]").count()).toBe(10);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/design-${vp.name}.png`, fullPage: true });
    expect(errors).toEqual([]);
    await page.close();
  });
}
