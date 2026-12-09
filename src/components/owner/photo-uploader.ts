"use client";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MAX_UPLOAD_BYTES, resizeToWebp } from "@/components/onboarding/image-resize";
import { registerImage } from "@/app/owner/onboarding/actions";

/**
 * Resizes each file to WebP, uploads it to property-images/<id>/<uuid>.webp and registers it.
 * Reports progress; returns the Arabic message of the last failure, if any.
 */
export async function uploadPhotos(
  propertyId: string, files: File[], onProgress: (done: number, total: number) => void,
): Promise<string | undefined> {
  const sb = createBrowserSupabase();
  let error: string | undefined;
  onProgress(0, files.length);
  for (const [i, file] of files.entries()) {
    try {
      if (file.size > 4 * MAX_UPLOAD_BYTES) throw new Error("الصورة كبيرة جداً");
      const blob = await resizeToWebp(file);
      const path = `${propertyId}/${crypto.randomUUID()}.webp`;
      const up = await sb.storage.from("property-images").upload(path, blob, { contentType: "image/webp" });
      if (up.error) throw new Error("تعذر رفع الصورة، حاول مرة أخرى");
      const r = await registerImage(propertyId, path);
      if (!r.ok) {
        await sb.storage.from("property-images").remove([path]);
        throw new Error(r.errors?.form ?? "تعذر حفظ الصورة، حاول مرة أخرى");
      }
    } catch (err) {
      error = `«${file.name}»: ${err instanceof Error ? err.message : "تعذر رفع الصورة"}`;
    }
    onProgress(i + 1, files.length);
  }
  return error;
}
