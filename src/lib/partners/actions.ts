"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser, requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { checkFiles, INQUIRY_MAX_FILES } from "./inquiry-files";
import { signedInquiryUploads, type SignedUpload } from "./inquiry-files.server";
import { partnerErrorMessage, PARTNER_FALLBACK } from "./errors";
import type { ActionResult } from "./inquiries";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GONE = "المحادثة غير متاحة";
const body = (fd: FormData) => String(fd.get("body") ?? "").slice(0, 4000);
const refresh = (id: string) => {
  revalidatePath(`/owner/partners/inquiries/${id}`);
  revalidatePath(`/supplier/inbox/${id}`);
  revalidatePath("/owner/partners/inquiries");
  revalidatePath("/supplier/inbox");
};

const UPLOAD_FAILED = "تعذّر رفع المرفقات، حاول مرة أخرى.";
export type PreparedUploads = { ok: true; inquiryId: string; uploads: SignedUpload[] } | { ok: false; message: string };

/**
 * Before any file is stored: runs the same checks as sending (access, participation, lock, city), then
 * issues one signed upload link per file inside the conversation's folder.
 */
export async function prepareInquiryUploads(
  target: { product?: string; city?: string; inquiry?: string },
  files: { type: string; size: number }[],
): Promise<PreparedUploads> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  if (!Array.isArray(files) || !files.length) return { ok: false, message: "طلب غير صالح." };
  const bad = checkFiles(files.map((f) => ({ type: String(f?.type), size: Number(f?.size) })));
  if (bad) return { ok: false, message: bad };
  const sb = await createServerSupabase();
  let id: string;
  if (target.inquiry) {
    if (!UUID.test(target.inquiry)) return { ok: false, message: GONE };
    const { error } = await sb.rpc("check_send_inquiry", { p_inquiry: target.inquiry });
    if (error) return { ok: false, message: error.message.includes("NOT_FOUND") ? GONE : partnerErrorMessage(error.message) };
    id = target.inquiry;
  } else {
    const city = Number(target.city);
    if (!UUID.test(String(target.product)) || !Number.isInteger(city) || city <= 0) return { ok: false, message: "طلب غير صالح." };
    const { data, error } = await sb.rpc("check_start_inquiry", { p_product: target.product, p_city: city });
    if (error) return { ok: false, message: partnerErrorMessage(error.message) };
    id = (data as string | null) ?? crypto.randomUUID();
  }
  try {
    return { ok: true, inquiryId: id, uploads: await signedInquiryUploads(id, files.map((f) => f.type)) };
  } catch {
    return { ok: false, message: UPLOAD_FAILED };
  }
}

/** The paths the browser uploaded; the database checks each is inside the conversation and exists. */
function uploadedPaths(fd: FormData): string[] | null {
  const raw = fd.get("paths");
  if (raw == null || raw === "") return [];
  try {
    const v: unknown = JSON.parse(String(raw));
    return Array.isArray(v) && v.length <= INQUIRY_MAX_FILES && v.every((p) => typeof p === "string") ? v : null;
  } catch {
    return null;
  }
}

/** «استفسر عن المنتج»: starts (or continues) the owner's conversation about the product, then opens it. */
export async function askAboutProduct(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireRole("owner");
  const product = String(fd.get("product") ?? "");
  const city = Number(fd.get("city"));
  const prepared = String(fd.get("inquiry") ?? "");
  const paths = uploadedPaths(fd);
  if (!UUID.test(product) || !Number.isInteger(city) || city <= 0 || paths === null || (prepared && !UUID.test(prepared))) {
    return { ok: false, message: "طلب غير صالح." };
  }
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("start_inquiry", {
    p_product: product, p_city: city, p_body: body(fd), p_files: paths, p_id: prepared || null,
  });
  if (error) return { ok: false, message: partnerErrorMessage(error.message) };
  refresh(String(data));
  redirect(`/owner/partners/inquiries/${data}`);
}

/** A message from either side, with the paths of files the browser already uploaded. */
export async function sendInquiryMessage(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = String(fd.get("inquiry") ?? "");
  const paths = uploadedPaths(fd);
  if (!UUID.test(id)) return { ok: false, message: GONE };
  if (paths === null) return { ok: false, message: "طلب غير صالح." };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("send_inquiry_message", { p_inquiry: id, p_body: body(fd), p_files: paths });
  if (error) return { ok: false, message: error.message.includes("NOT_FOUND") ? GONE : partnerErrorMessage(error.message) };
  refresh(id);
  return { ok: true };
}

export async function closeInquiry(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = String(fd.get("inquiry") ?? "");
  if (!UUID.test(id)) return { ok: false, message: GONE };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("close_inquiry", { p_inquiry: id });
  if (error) return { ok: false, message: error.message.includes("NOT_FOUND") ? GONE : PARTNER_FALLBACK };
  refresh(id);
  return { ok: true, message: "أُغلقت المحادثة" };
}
