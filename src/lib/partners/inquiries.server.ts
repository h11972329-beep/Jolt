import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { supplierMediaUrl } from "@/lib/supplier/data.server";
import { signedInquiryUrls } from "./inquiry-files.server";
import { toInquiryRow, toThread, type InquiryRow, type InquirySide, type InquiryThread } from "./inquiries";

export async function listMyInquiries(side: InquirySide, filter: "all" | "waiting" | "closed" = "all"): Promise<InquiryRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("my_inquiries", { p_filter: filter });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown[]).map((r) => toInquiryRow(r, side, supplierMediaUrl));
}

/** The conversation, or null when the caller is not a participant; marks it read for the caller. */
export async function loadInquiry(id: string): Promise<InquiryThread | null> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("inquiry_view", { p_inquiry: id });
  if (error || !data) return null;
  const paths = ((data as { messages?: { attachments?: string[] }[] }).messages ?? []).flatMap((m) => m.attachments ?? []);
  const thread = toThread(data, supplierMediaUrl, await signedInquiryUrls(paths));
  if (thread.role !== "admin") await sb.rpc("mark_inquiry_read", { p_inquiry: id });
  return thread;
}

export async function inquiryForProduct(productId: string): Promise<string | null> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("inquiry_for_product", { p_product: productId });
  return (data as string | null) ?? null;
}

export async function supplierInquiryCounts(): Promise<{ open: number; waiting: number }> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("supplier_inquiry_counts");
  const d = (data ?? {}) as { open?: number; waiting?: number };
  return { open: Number(d.open ?? 0), waiting: Number(d.waiting ?? 0) };
}
