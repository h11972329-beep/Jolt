import { buildManifest } from "@/lib/pwa/manifest";

test("provider manifest", () => {
  const m = buildManifest("provider");
  expect(m.start_url).toBe("/provider");
  expect(m.scope).toBe("/provider");
  expect(m.dir).toBe("rtl");
  expect(m.lang).toBe("ar");
  expect(m.display).toBe("standalone");
  expect(m.name).toBe("Jolt — مقدم الخدمة");
  expect(m.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
});

test("owner manifest", () => {
  const m = buildManifest("owner");
  expect(m.name).toBe("Jolt — لوحة المالك");
  expect(m.start_url).toBe("/owner");
  expect(m.theme_color).toBe("#174BFF");
  expect(m.background_color).toBe("#F7F6F2");
});
