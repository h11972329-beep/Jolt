import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, SHOTS, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

const TITLE = "إدارة شاليهك أصبحت أسهل — زد دخلك واربط مع خدماتنا";

test("homepage hero, CTA and photos render", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  const res = await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  expect(res?.status()).toBe(200);
  expect((await page.locator("h1").textContent())?.trim()).toBe(TITLE);
  const heroLoaded = await page.locator("section").first().locator("img").first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
  expect(heroLoaded).toBe(true);
  // public_marketing is off by default: interest registration, not public signup.
  await expect(page.locator("main").getByRole("link", { name: "سجّل اهتمامك" }).first().getAttribute("href")).resolves.toBe("/contact");
  await expect(page.getByRole("link", { name: "ابدأ اشتراكك" }).count()).resolves.toBe(0);
  expect(errors).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/home-mobile.png`, fullPage: true });
});

test("plans come from the database", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/pricing`, { waitUntil: "networkidle" });
  expect(await page.locator("[data-plan]").count()).toBe(2);
  await expect(page.getByText("150 ر.س").count()).resolves.toBe(1);
});

for (const path of ["/", "/pricing", "/providers", "/contact", "/terms", "/privacy"]) {
  test(`${path} has no horizontal scroll at 360px`, async () => {
    const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
    const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("empty contact submit shows Arabic field errors", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${BASE}/contact`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "إرسال" }).click();
  await page.getByText("الاسم مطلوب").waitFor();
  await expect(page.getByText("أدخل رقم الجوال أو البريد الإلكتروني").count()).resolves.toBe(1);
});

test("sitemap and robots are served", async () => {
  const page = await browser.newPage();
  const sm = await page.goto(`${BASE}/sitemap.xml`);
  expect(sm?.status()).toBe(200);
  expect(await sm?.text()).toContain("/pricing");
  const rb = await page.goto(`${BASE}/robots.txt`);
  expect(await rb?.text()).toContain("Disallow: /admin");
});
