export type PwaArea = "owner" | "provider";
export type WebManifest = {
  name: string; short_name: string; start_url: string; scope: string; display: "standalone"; dir: "rtl"; lang: "ar";
  background_color: string; theme_color: string; icons: { src: string; sizes: string; type: string; purpose?: "any" | "maskable" }[];
};

export const THEME_COLOR = "#174BFF";
const NAMES: Record<PwaArea, string> = { owner: "Jolt — لوحة المالك", provider: "Jolt — مقدم الخدمة" };

/** One installable app per dashboard, each scoped to its own area. */
export function buildManifest(area: PwaArea): WebManifest {
  const start = `/${area}`;
  return {
    name: NAMES[area], short_name: "Jolt", start_url: start, scope: start, display: "standalone", dir: "rtl", lang: "ar",
    background_color: "#F7F6F2", theme_color: THEME_COLOR,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

export function manifestResponse(area: PwaArea): Response {
  return new Response(JSON.stringify(buildManifest(area)), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
