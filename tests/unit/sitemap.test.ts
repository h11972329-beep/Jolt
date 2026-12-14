import { afterEach, describe, expect, test, vi } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

afterEach(() => vi.unstubAllEnvs());

describe("SEO files", () => {
  test("sitemap lists exactly the marketing pages on APP_URL", () => {
    vi.stubEnv("APP_URL", "https://jolt.sa");
    const urls = sitemap().map((e) => e.url);
    expect(urls.sort()).toEqual(
      ["https://jolt.sa/", "https://jolt.sa/contact", "https://jolt.sa/pricing", "https://jolt.sa/privacy", "https://jolt.sa/providers", "https://jolt.sa/suppliers", "https://jolt.sa/terms"].sort(),
    );
  });

  test("sitemap never lists private or booking pages", () => {
    vi.stubEnv("APP_URL", "https://jolt.sa/");
    for (const { url } of sitemap()) expect(url).not.toMatch(/\/(design|owner|provider\/|admin|p\/|api)/);
  });

  test("robots never blocks a page listed in the sitemap", () => {
    vi.stubEnv("APP_URL", "https://jolt.sa");
    const r = robots();
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    const disallow = ([] as string[]).concat(rules.disallow ?? []);
    for (const { url } of sitemap()) {
      const path = new URL(url).pathname;
      expect(disallow.filter((d) => path.startsWith(d))).toEqual([]);
    }
  });

  test("robots disallows app areas and points to the sitemap", () => {
    vi.stubEnv("APP_URL", "https://jolt.sa");
    const r = robots();
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rules.disallow).toEqual(expect.arrayContaining(["/design", "/owner", "/provider/", "/admin", "/api"]));
    expect(r.sitemap).toBe("https://jolt.sa/sitemap.xml");
  });
});
