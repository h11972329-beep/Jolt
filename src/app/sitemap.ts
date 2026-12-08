import type { MetadataRoute } from "next";
import { MARKETING_PATHS, siteUrl } from "@/lib/site-url";

/** Marketing pages only; chalet booking pages are shared by link, not listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return MARKETING_PATHS.map((path) => ({
    url: `${base}${path}`,
    changeFrequency: path === "/" ? "weekly" : "monthly",
    priority: path === "/" ? 1 : 0.6,
  }));
}
