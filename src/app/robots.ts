import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/design", "/owner", "/provider$", "/provider/", "/admin", "/api", "/t/"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
