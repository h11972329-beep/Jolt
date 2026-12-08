import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, SHOTS, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

test("signed-out visit to /owner goes to login with next", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/owner`);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/login");
  expect(url.searchParams.get("next")).toBe("/owner");
});

for (const area of ["/provider", "/admin"]) {
  test(`signed-out visit to ${area} renders no area content`, async () => {
    const page = await browser.newPage();
    await page.goto(`${BASE}${area}`);
    expect(new URL(page.url()).pathname).toBe("/login");
  });
}

test("wrong password shows the Arabic message", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("البريد الإلكتروني").fill("nobody-e2e@jolt.invalid");
  await page.locator('input[name="password"]').fill("wrong1234");
  await page.getByRole("button", { name: "تسجيل الدخول" }).click();
  await expect(page.getByText("البريد أو كلمة المرور غير صحيحة").waitFor({ timeout: 15_000 })).resolves.toBeUndefined();
  expect(await page.locator("body").textContent()).not.toMatch(/Invalid login/i);
});

test("empty owner signup shows Arabic field errors", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${BASE}/signup/owner`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();
  await page.getByText("الاسم قصير جداً").waitFor();
  for (const msg of ["رقم الجوال غير صحيح", "البريد الإلكتروني غير صحيح", "كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي حرفاً ورقماً"]) {
    await expect(page.getByText(msg).count()).resolves.toBe(1);
  }
  await page.screenshot({ path: `${SHOTS}/signup-owner-errors.png`, fullPage: true });
});

test("password toggle switches the field to text", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/signup/owner`, { waitUntil: "networkidle" });
  const input = page.locator('input[name="password"]');
  expect(await input.getAttribute("type")).toBe("password");
  await page.getByRole("button", { name: "إظهار كلمة المرور" }).click();
  expect(await input.getAttribute("type")).toBe("text");
  expect(await page.getByRole("button", { name: "إخفاء كلمة المرور" }).getAttribute("aria-pressed")).toBe("true");
});

test("login ignores an external next", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/login?next=https://evil.com`, { waitUntil: "networkidle" });
  expect(await page.locator('input[name="next"]').inputValue()).toBe("");
  const hrefs = await page.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  expect(hrefs.some((h) => h.includes("evil.com"))).toBe(false);
});

test("suspended notice on /login?error=suspended", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/login?error=suspended`, { waitUntil: "networkidle" });
  await page.getByText("تم إيقاف حسابك، تواصل مع Jolt").waitFor();
});

test("header shows the login link (desktop) and the menu has it (mobile)", async () => {
  const desk = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await desk.goto(`${BASE}/`, { waitUntil: "networkidle" });
  expect(await desk.getByRole("banner").getByRole("link", { name: "تسجيل الدخول" }).getAttribute("href")).toBe("/login");
  const mob = await browser.newPage({ viewport: { width: 360, height: 740 } });
  await mob.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await mob.getByRole("banner").getByRole("button").last().click();
  await expect(mob.getByRole("dialog").getByRole("link", { name: "تسجيل الدخول" }).getAttribute("href")).resolves.toBe("/login");
});

for (const path of ["/login", "/signup/owner", "/signup/provider", "/forgot-password", "/reset-password"]) {
  test(`${path} has no horizontal scroll at 360px`, async () => {
    const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
    const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/auth${path.replaceAll("/", "-")}.png`, fullPage: true });
  });
}
