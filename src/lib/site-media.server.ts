import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createPublicSupabase, storagePublicBase } from "@/lib/supabase/public";
import { SITE_MEDIA_DEFAULTS, resolveMedia, type SiteMedia } from "@/lib/site-media";

/** Marketing images with admin overrides applied; bundled defaults on any failure. */
export async function getSiteMedia(): Promise<SiteMedia> {
  "use cache";
  cacheLife("minutes");
  cacheTag("site_media");
  try {
    const sb = createPublicSupabase();
    if (!sb) return SITE_MEDIA_DEFAULTS;
    const { data, error } = await sb.from("site_media").select("slot,path,alt");
    if (error || !data) return SITE_MEDIA_DEFAULTS;
    return resolveMedia(data, storagePublicBase());
  } catch {
    return SITE_MEDIA_DEFAULTS;
  }
}
