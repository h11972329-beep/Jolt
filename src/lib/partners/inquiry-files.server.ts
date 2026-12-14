import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { inquiryPath } from "./inquiry-files";

const BUCKET = "inquiry-files";

/** Uploads with the service role, after the caller's participation was checked; on any failure removes what it stored. */
export async function uploadInquiryFiles(inquiryId: string, files: File[]): Promise<string[]> {
  const sb = createAdminSupabase();
  const paths: string[] = [];
  try {
    for (const f of files) {
      const path = inquiryPath(inquiryId, f.type);
      const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
      if (error) throw new Error(error.message);
      paths.push(path);
    }
    return paths;
  } catch (e) {
    await removeInquiryFiles(paths);
    throw e;
  }
}

export async function removeInquiryFiles(paths: string[]): Promise<void> {
  if (paths.length) await createAdminSupabase().storage.from(BUCKET).remove(paths).catch(() => undefined);
}

/** Ten-minute links, issued only for messages the caller could already read. */
export async function signedInquiryUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await createAdminSupabase().storage.from(BUCKET).createSignedUrls(paths, 600);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}
