import { describe, expect, test } from "vitest";
import { SITE_MEDIA_DEFAULTS, SLOT_KEYS, resolveMedia } from "@/lib/site-media";

const BASE = "https://proj.supabase.co/storage/v1/object/public";

describe("site media", () => {
  test("defaults cover all 12 slots with /images/home/ src and Arabic alt", () => {
    expect(SLOT_KEYS).toHaveLength(12);
    for (const k of SLOT_KEYS) {
      expect(SITE_MEDIA_DEFAULTS[k].src).toMatch(/^\/images\/home\/[a-z-]+\.webp$/);
      expect(SITE_MEDIA_DEFAULTS[k].alt).toMatch(/[؀-ۿ]/);
    }
  });

  test("row with path overrides src", () => {
    const m = resolveMedia([{ slot: "home.hero", path: "home/hero-2.webp", alt: "صورة جديدة" }], BASE);
    expect(m["home.hero"]).toEqual({ src: `${BASE}/site-media/home/hero-2.webp`, alt: "صورة جديدة" });
  });

  test("null path keeps default", () => {
    const m = resolveMedia([{ slot: "home.hero", path: null, alt: "" }], BASE);
    expect(m["home.hero"]).toEqual(SITE_MEDIA_DEFAULTS["home.hero"]);
  });

  test("unknown slot ignored", () => {
    const m = resolveMedia([{ slot: "evil.slot", path: "a.webp", alt: "x" }], BASE);
    expect(Object.keys(m).sort()).toEqual([...SLOT_KEYS].sort());
  });

  test.each(["../x.webp", "/etc/passwd", "https://evil.test/a.jpg", "javascript:alert(1)", "", "a/../b.webp", "a.svg"])(
    "unsafe path %j ignored",
    (path) => {
      const m = resolveMedia([{ slot: "home.hero", path, alt: "بديل" }], BASE);
      expect(m["home.hero"].src).toBe(SITE_MEDIA_DEFAULTS["home.hero"].src);
    },
  );

  test("empty alt keeps default alt", () => {
    const m = resolveMedia([{ slot: "home.steps", path: "s.webp", alt: "  " }], BASE);
    expect(m["home.steps"].alt).toBe(SITE_MEDIA_DEFAULTS["home.steps"].alt);
  });

  test("trailing slash in storage base is not doubled", () => {
    const m = resolveMedia([{ slot: "home.cta", path: "c.webp", alt: "" }], `${BASE}/`);
    expect(m["home.cta"].src).toBe(`${BASE}/site-media/c.webp`);
  });
});
