import { afterAll, beforeAll, expect, test } from "vitest";
import { BASE, chromium, type Browser } from "./browser";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => browser?.close());

for (const area of ["owner", "provider"]) {
  test(`${area} manifest is public JSON`, async () => {
    const res = await fetch(`${BASE}/manifest/${area}.webmanifest`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    expect((await res.json()).start_url).toBe(`/${area}`);
  });
}

test("offline page renders", async () => {
  const page = await browser.newPage();
  await page.goto(`${BASE}/offline`);
  await expect(page.getByText("أنت غير متصل — تظهر آخر نسخة محفوظة من صفحاتك عند فتحها").count()).resolves.toBe(1);
  await page.close();
});

test("the service worker script is served", async () => {
  const res = await fetch(`${BASE}/sw.js`);
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("jolt-v1");
});
