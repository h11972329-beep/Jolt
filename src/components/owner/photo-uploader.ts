"use client";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MAX_UPLOAD_BYTES, resizeToWebp } from "@/components/onboarding/image-resize";

export type PhotoTarget = {
  bucket: "property-images" | "service-images" | "supplier-media";
  folder: string;
  /** Records the uploaded path; a failure removes the object again. */
  register: (path: string) => Promise<{ ok: boolean; errors?: Record<string, string> }>;
};

/**
 * Resizes each file to WebP, uploads it to <bucket>/<folder>/<uuid>.webp and registers it.
 * Reports progress; returns the Arabic message of the last failure, if any.
 */
export async function uploadPhotos(
  target: PhotoTarget, files: File[], onProgress: (done: number, total: number) => void,
): Promise<string | undefined> {
  const sb = createBrowserSupabase();
  let error: string | undefined;
  onProgress(0, files.length);
  for (const [i, file] of files.entries()) {
    try {
      if (file.size > 4 * MAX_UPLOAD_BYTES) throw new Error("الصورة كبيرة جداً");
      const blob = await resizeToWebp(file);
      const path = `${target.folder}/${crypto.randomUUID()}.webp`;
      const up = await sb.storage.from(target.bucket).upload(path, blob, { contentType: "image/webp" });
      if (up.error) throw new Error("تعذر رفع الصورة، حاول مرة أخرى");
      const r = await target.register(path);
      if (!r.ok) {
        await sb.storage.from(target.bucket).remove([path]);
        throw new Error(r.errors?.form ?? "تعذر حفظ الصورة، حاول مرة أخرى");
      }
    } catch (err) {
      error = `«${file.name}»: ${err instanceof Error ? err.message : "تعذر رفع الصورة"}`;
    }
    onProgress(i + 1, files.length);
  }
  return error;
}

/** The chalet photos target. */
export const propertyPhotos = (propertyId: string, register: PhotoTarget["register"]): PhotoTarget =>
  ({ bucket: "property-images", folder: propertyId, register });
