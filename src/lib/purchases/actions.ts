"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser, requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { quoteArgsSchema, type PlaceState, type QuoteArgs, type QuoteResult } from "@/lib/purchases/checkout";
import { quoteOrder } from "@/lib/purchases/checkout.server";
import { checkReceipt } from "@/lib/purchases/receipts";
import { changeSchema } from "@/lib/purchases/supplier";
import { signedReceiptUpload } from "@/lib/purchases/receipts.server";

/** A fresh database quote for the checkout's current selection. */
export async function getQuote(args: QuoteArgs): Promise<QuoteResult> {
  await requireRole("owner");
  const parsed = quoteArgsSchema.safeParse(args);
  if (!parsed.success) return { ok: false, message: "تحقق من اختياراتك" };
  return quoteOrder(parsed.data);
}

/** Places the order at the total the owner saw; a changed price comes back with the new quote. */
export async function placeOrder(_prev: PlaceState, fd: FormData): Promise<PlaceState> {
  await requireRole("owner");
  const get = (k: string) => String(fd.get(k) ?? "");
  const parsed = quoteArgsSchema.safeParse({
    product: get("product"), city: Number(get("city")), variant: get("variant") || null, quantity: Number(get("quantity")),
    delivery: get("delivery") === "on", installation: get("installation") === "on", method: get("method"),
  });
  const expected = Number(get("expected_total"));
  if (!parsed.success || !Number.isInteger(expected)) return { ok: false, message: "تحقق من اختياراتك" };
  const a = parsed.data;
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("place_order", { p: {
    product: a.product, variant: a.variant, city: a.city, quantity: a.quantity, delivery: a.delivery, installation: a.installation,
    method: a.method, address: get("address"), note: get("note"), expected_total: expected,
    expected_deposit: get("expected_deposit") === "" ? null : Number(get("expected_deposit")),
  } });
  if (error) {
    const message = purchaseErrorMessage(error.message);
    if (error.message.includes("PRICE_CHANGED")) {
      const fresh = await quoteOrder(a);
      return { ok: false, message, quote: fresh.ok ? fresh.quote : undefined };
    }
    return { ok: false, message };
  }
  revalidatePath("/owner/partners/orders");
  redirect(`/owner/partners/orders/${data as string}`);
}

export type OrderActionResult = { ok: boolean; message?: string };
type Prepared = { ok: true; path: string; token: string } | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GONE = "الطلب غير متاح";
const refreshOrder = (id: string) => {
  revalidatePath(`/owner/partners/orders/${id}`);
  revalidatePath("/owner/partners/orders");
  revalidatePath(`/supplier/orders/${id}`);
  revalidatePath("/supplier/orders");
  revalidatePath("/supplier");
};

/** Before the receipt is stored: the caller must be the order's owner while payment is awaited; then one signed upload link. */
export async function prepareReceiptUpload(orderId: string, file: { type: string; size: number }): Promise<Prepared> {
  await requireRole("owner");
  if (!UUID.test(String(orderId))) return { ok: false, message: GONE };
  const bad = checkReceipt({ type: String(file?.type), size: Number(file?.size) });
  if (bad) return { ok: false, message: bad };
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("order_view", { p_order: orderId });
  if (error || !data) return { ok: false, message: GONE };
  const v = data as { role: string; status: string };
  if (v.role !== "owner" || v.status !== "awaiting_payment") return { ok: false, message: purchaseErrorMessage("BAD_STATE") };
  try {
    return { ok: true, ...(await signedReceiptUpload(orderId, file.type)) };
  } catch {
    return { ok: false, message: purchaseErrorMessage("FILE_MISSING") };
  }
}

async function run(id: string, fn: string, args: Record<string, unknown>, done: string): Promise<OrderActionResult> {
  if (!UUID.test(id)) return { ok: false, message: GONE };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc(fn, args);
  if (error) return { ok: false, message: purchaseErrorMessage(error.message) };
  refreshOrder(id);
  return { ok: true, message: done };
}

/** «دفعت»: tells the supplier the owner paid, with the uploaded receipt when there is one. */
export async function reportPayment(_prev: OrderActionResult, fd: FormData): Promise<OrderActionResult> {
  await requireRole("owner");
  const id = String(fd.get("order") ?? "");
  const path = String(fd.get("path") ?? "") || null;
  return run(id, "owner_report_payment", { p_order: id, p_path: path }, "أُبلغ المورد بالدفع");
}

export async function acceptChanges(_prev: OrderActionResult, fd: FormData): Promise<OrderActionResult> {
  await requireRole("owner");
  const id = String(fd.get("order") ?? "");
  return run(id, "owner_accept_changes", { p_order: id }, "تمت الموافقة على التعديل");
}

export async function confirmReceipt(_prev: OrderActionResult, fd: FormData): Promise<OrderActionResult> {
  await requireRole("owner");
  const id = String(fd.get("order") ?? "");
  return run(id, "owner_confirm_receipt", { p_order: id }, "اكتمل الطلب، شكراً لك");
}

/** Cancel (or, for the supplier after payment, a return) with a reason; either side, the database decides who may. */
export async function cancelOrder(_prev: OrderActionResult, fd: FormData): Promise<OrderActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = String(fd.get("order") ?? ""), kind = String(fd.get("kind") ?? "cancelled");
  if (kind !== "cancelled" && kind !== "returned") return { ok: false, message: GONE };
  return run(id, "cancel_order", { p_order: id, p_kind: kind, p_reason: String(fd.get("reason") ?? "") },
    kind === "returned" ? "سُجّل الإرجاع" : "أُلغي الطلب");
}

/** Confirms a waiting order as ordered, or sends the supplier's changes for the owner's acceptance. */
export async function supplierConfirm(_prev: OrderActionResult, fd: FormData): Promise<OrderActionResult> {
  await requireRole("supplier");
  const id = String(fd.get("order") ?? "");
  const parsed = changeSchema.safeParse(Object.fromEntries([...fd.entries()].filter(([k]) => k !== "order")));
  if (!parsed.success) return { ok: false, message: purchaseErrorMessage(parsed.error.issues[0]?.message) };
  const changed = Object.keys(parsed.data).some((k) => k !== "note");
  return run(id, "supplier_confirm_order", { p_order: id, p: parsed.data }, changed ? "حُفظ ردك؛ إن تغيّر السعر أو الرسوم يصل للمالك للموافقة" : "تم تأكيد الطلب");
}

export async function supplierConfirmPayment(_prev: OrderActionResult, fd: FormData): Promise<OrderActionResult> {
  await requireRole("supplier");
  const id = String(fd.get("order") ?? "");
  return run(id, "supplier_confirm_payment", { p_order: id }, "سُجّل استلام المبلغ");
}

const STEPS = ["preparing", "shipped", "out_for_delivery", "delivered"];
export async function supplierAdvance(_prev: OrderActionResult, fd: FormData): Promise<OrderActionResult> {
  await requireRole("supplier");
  const id = String(fd.get("order") ?? ""), to = String(fd.get("to") ?? "");
  if (!STEPS.includes(to)) return { ok: false, message: GONE };
  return run(id, "supplier_advance_order", { p_order: id, p_to: to }, "تم تحديث حالة الطلب");
}
