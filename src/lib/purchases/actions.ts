"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { quoteArgsSchema, type PlaceState, type QuoteArgs, type QuoteResult } from "@/lib/purchases/checkout";
import { quoteOrder } from "@/lib/purchases/checkout.server";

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
