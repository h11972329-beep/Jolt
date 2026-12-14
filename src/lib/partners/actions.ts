"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser, requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { checkFiles, sentFiles } from "./inquiry-files";
import { removeInquiryFiles, uploadInquiryFiles } from "./inquiry-files.server";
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

/** «استفسر عن المنتج»: starts (or continues) the owner's conversation about the product, then opens it. */
export async function askAboutProduct(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireRole("owner");
  const product = String(fd.get("product") ?? "");
  const city = Number(fd.get("city"));
  if (!UUID.test(product) || !Number.isInteger(city) || city <= 0) return { ok: false, message: "طلب غير صالح." };
  const files = sentFiles(fd.getAll("files"));
  const bad = checkFiles(files);
  if (bad) return { ok: false, message: bad };
  const sb = await createServerSupabase();
  const existing = (await sb.rpc("inquiry_for_product", { p_product: product })).data as string | null;
  const id = existing ?? randomUUID();
  let paths: string[] = [];
  try {
    paths = await uploadInquiryFiles(id, files);
  } catch {
    return { ok: false, message: "تعذّر رفع المرفقات، حاول مرة أخرى." };
  }
  const { data, error } = await sb.rpc("start_inquiry", { p_product: product, p_city: city, p_body: body(fd), p_files: paths, p_id: id });
  if (error) {
    await removeInquiryFiles(paths);
    return { ok: false, message: partnerErrorMessage(error.message) };
  }
  refresh(String(data));
  redirect(`/owner/partners/inquiries/${data}`);
}

/** A message from either side; files are stored only after the database confirms the caller takes part. */
export async function sendInquiryMessage(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = String(fd.get("inquiry") ?? "");
  if (!UUID.test(id)) return { ok: false, message: GONE };
  const files = sentFiles(fd.getAll("files"));
  const bad = checkFiles(files);
  if (bad) return { ok: false, message: bad };
  const sb = await createServerSupabase();
  const role = (await sb.rpc("inquiry_participant", { p_inquiry: id })).data as string | null;
  if (role !== "owner" && role !== "supplier") return { ok: false, message: GONE };
  let paths: string[] = [];
  try {
    paths = await uploadInquiryFiles(id, files);
  } catch {
    return { ok: false, message: "تعذّر رفع المرفقات، حاول مرة أخرى." };
  }
  const { error } = await sb.rpc("send_inquiry_message", { p_inquiry: id, p_body: body(fd), p_files: paths });
  if (error) {
    await removeInquiryFiles(paths);
    return { ok: false, message: partnerErrorMessage(error.message) };
  }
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
