import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { INQUIRY_BUCKET as BUCKET, inquiryPath } from "./inquiry-files";

export type SignedUpload = { path: string; token: string };

/**
 * One-use upload links, issued only after the database checks passed for the caller; the browser sends
 * each file straight to storage, so large files never pass through a server action.
 */
export async function signedInquiryUploads(inquiryId: string, types: string[]): Promise<SignedUpload[]> {
  const sb = createAdminSupabase();
  const out: SignedUpload[] = [];
  for (const type of types) {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(inquiryPath(inquiryId, type));
    if (error || !data) throw new Error(error?.message ?? "UPLOAD_URL");
    out.push({ path: data.path, token: data.token });
  }
  return out;
}

/** Ten-minute links, issued only for messages the caller could already read. */
export async function signedInquiryUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await createAdminSupabase().storage.from(BUCKET).createSignedUrls(paths, 600);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}
