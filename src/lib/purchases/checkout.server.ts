import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { toQuote, type QuoteArgs, type QuoteResult } from "@/lib/purchases/checkout";

/** The database's price for this selection (quote_order); every amount comes from Postgres. */
export async function quoteOrder(a: QuoteArgs): Promise<QuoteResult> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("quote_order", {
    p_product: a.product, p_variant: a.variant, p_city: a.city, p_qty: a.quantity, p_delivery: a.delivery,
    p_installation: a.installation, p_method: a.method,
  });
  if (error) return { ok: false, message: purchaseErrorMessage(error.message) };
  return { ok: true, quote: toQuote(data) };
}

/** Whether the product shows «اشترِ المنتج» for the city, and the methods its supplier offers. */
export async function purchaseOptions(product: string, city: number): Promise<{
  buyable: boolean; methods: string[]; canNegotiate: boolean; negotiationId: string | null;
}> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("product_purchase_options", { p_product: product, p_city: city });
  if (error || !data) return { buyable: false, methods: [], canNegotiate: false, negotiationId: null };
  return { buyable: !!data.buyable, methods: (data.methods ?? []) as string[], canNegotiate: !!data.negotiable,
    negotiationId: typeof data.negotiation_id === "string" ? data.negotiation_id : null };
}
