import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { RECEIPT_BUCKET, receiptPath } from "./receipts";

/** A one-use upload link inside the order's folder, issued only after the caller's checks passed. */
export async function signedReceiptUpload(orderId: string, type: string): Promise<{ path: string; token: string }> {
  const { data, error } = await createAdminSupabase().storage.from(RECEIPT_BUCKET).createSignedUploadUrl(receiptPath(orderId, type));
  if (error || !data) throw new Error(error?.message ?? "UPLOAD_URL");
  return { path: data.path, token: data.token };
}

/** Ten-minute links for receipts of an order the caller could already read. */
export async function signedReceiptUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await createAdminSupabase().storage.from(RECEIPT_BUCKET).createSignedUrls(paths, 600);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}
