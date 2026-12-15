"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser, requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { purchaseOptions } from "@/lib/purchases/checkout.server";
import { ownerOfferSchema, supplierOfferSchema } from "./negotiations";
import { loadNegotiation, quoteCheckout } from "./negotiations.server";
import type { QuoteTermsResult } from "./negotiations";

export type NegotiationActionResult = { ok: boolean; message?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GONE = "التفاوض غير متاح";
const refresh = (id: string) => {
  for (const p of [`/owner/partners/negotiations/${id}`, "/owner/partners/negotiations", `/supplier/negotiations/${id}`, "/supplier/negotiations", "/supplier"]) {
    revalidatePath(p);
  }
};
const fields = (fd: FormData, skip: string[]) => Object.fromEntries([...fd.entries()].filter(([k]) => !skip.includes(k)).map(([k, v]) => [k, String(v)]));

/** The owner's first offer on a product; an already open negotiation on it opens instead of a second one. */
export async function startNegotiation(_prev: NegotiationActionResult, fd: FormData): Promise<NegotiationActionResult> {
  await requireRole("owner");
  const get = (k: string) => String(fd.get(k) ?? "");
  const product = get("product"), city = Number(get("city"));
  if (!UUID.test(product) || !Number.isInteger(city) || city <= 0) return { ok: false, message: GONE };
  const parsed = ownerOfferSchema.safeParse({ unit_price: get("unit_price"), quantity: get("quantity"), note: get("note") });
  if (!parsed.success) return { ok: false, message: purchaseErrorMessage(parsed.error.issues[0]?.message) };
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("start_negotiation", { p: {
    product, city, variant: get("variant") || null, delivery: get("delivery") === "on", installation: get("installation") === "on",
    ...parsed.data,
  } });
  if (error) {
    if (error.message.includes("NEGOTIATION_OPEN")) {
      const open = (await purchaseOptions(product, city)).negotiationId;
      if (open) redirect(`/owner/partners/negotiations/${open}`);
    }
    return { ok: false, message: purchaseErrorMessage(error.message) };
  }
  revalidatePath("/owner/partners/negotiations");
  revalidatePath("/supplier/negotiations");
  redirect(`/owner/partners/negotiations/${data as string}`);
}

/** A counter-offer from whichever side's turn it is; the supplier's form also carries fees, days and validity. */
export async function counterOffer(_prev: NegotiationActionResult, fd: FormData): Promise<NegotiationActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = String(fd.get("negotiation") ?? "");
  if (!UUID.test(id)) return { ok: false, message: GONE };
  const view = await loadNegotiation(id);
  if (!view || view.role === "admin") return { ok: false, message: GONE };
  const parsed = (view.role === "supplier" ? supplierOfferSchema : ownerOfferSchema).safeParse(fields(fd, ["negotiation"]));
  if (!parsed.success) return { ok: false, message: purchaseErrorMessage(parsed.error.issues[0]?.message) };
  return run(id, "negotiation_counter", { p_id: id, p: parsed.data }, "أُرسل عرضك");
}

async function run(id: string, fn: string, args: Record<string, unknown>, done: string): Promise<NegotiationActionResult> {
  const sb = await createServerSupabase();
  const { error } = await sb.rpc(fn, args);
  if (error) return { ok: false, message: purchaseErrorMessage(error.message) };
  refresh(id);
  return { ok: true, message: done };
}

const idOf = (fd: FormData) => String(fd.get("negotiation") ?? "");

/** Accepts the other side's last offer; the database issues the binding quote. */
export async function acceptOffer(_prev: NegotiationActionResult, fd: FormData): Promise<NegotiationActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = idOf(fd);
  if (!UUID.test(id)) return { ok: false, message: GONE };
  return run(id, "negotiation_accept", { p_id: id }, "تم الاتفاق، وصدر عرض سعر نهائي ملزم");
}

export async function declineNegotiation(_prev: NegotiationActionResult, fd: FormData): Promise<NegotiationActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = idOf(fd);
  if (!UUID.test(id)) return { ok: false, message: GONE };
  return run(id, "negotiation_decline", { p_id: id, p_reason: String(fd.get("reason") ?? "") }, "رُفض العرض وانتهى التفاوض");
}

export async function withdrawNegotiation(_prev: NegotiationActionResult, fd: FormData): Promise<NegotiationActionResult> {
  if (!(await getCurrentUser())) return { ok: false, message: GONE };
  const id = idOf(fd);
  if (!UUID.test(id)) return { ok: false, message: GONE };
  return run(id, "negotiation_withdraw", { p_id: id, p_reason: String(fd.get("reason") ?? "") }, "انسحبت من التفاوض");
}

/** The quote's amounts for the chosen payment method, from the database. */
export async function getQuoteCheckout(quoteId: string, method: string | null): Promise<QuoteTermsResult> {
  await requireRole("owner");
  if (!UUID.test(String(quoteId))) return { ok: false, message: purchaseErrorMessage("QUOTE_EXPIRED") };
  return quoteCheckout(quoteId, method);
}

export type BuyQuoteState = { ok: boolean; message?: string };

/** Orders the agreed quote at the total the owner saw; never a payment by itself. */
export async function buyQuote(_prev: BuyQuoteState, fd: FormData): Promise<BuyQuoteState> {
  await requireRole("owner");
  const get = (k: string) => String(fd.get(k) ?? "");
  const quote = get("quote"), expected = Number(get("expected_total"));
  if (!UUID.test(quote) || !Number.isInteger(expected)) return { ok: false, message: "تحقق من اختياراتك" };
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("place_quote_order", { p: {
    quote, method: get("method"), address: get("address"), note: get("note"), expected_total: expected,
    expected_deposit: get("expected_deposit") === "" ? null : Number(get("expected_deposit")),
  } });
  if (error) return { ok: false, message: purchaseErrorMessage(error.message) };
  const neg = get("negotiation");
  if (UUID.test(neg)) refresh(neg);
  revalidatePath("/owner/partners/orders");
  revalidatePath("/supplier/orders");
  redirect(`/owner/partners/orders/${data as string}`);
}
