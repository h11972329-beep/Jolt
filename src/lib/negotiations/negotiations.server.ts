import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { supplierMediaUrl } from "@/lib/supplier/data.server";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { toNegotiationRow, toNegotiationView, type NegotiationRow, type NegotiationView } from "./negotiations";

export type NegotiationFilter = "all" | "my_turn" | "their_turn" | "ended";
export type QuoteTerms = {
  total: number; depositPct: number | null; depositAmount: number | null; dueOnDelivery: number; methods: string[];
  etaFrom: string; etaTo: string; validUntil: string;
};
export type QuoteTermsResult = { ok: true; terms: QuoteTerms } | { ok: false; message: string };

/** The caller's negotiations: the owner's own, or the supplier's received ones. */
export async function listMyNegotiations(filter: NegotiationFilter = "all", q: string | null = null): Promise<NegotiationRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("my_negotiations", { p_filter: filter, p_q: q });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown[]).map((r) => toNegotiationRow(r, supplierMediaUrl));
}

/** One negotiation the caller is part of, with every offer and the binding quote once agreed; null otherwise. */
export async function loadNegotiation(id: string): Promise<NegotiationView | null> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("negotiation_view", { p_id: id });
  if (error || !data) return null;
  return toNegotiationView(data, supplierMediaUrl);
}

export async function supplierNegotiationCounts(): Promise<{ myTurn: number; open: number }> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("supplier_negotiation_counts");
  const d = (data ?? {}) as Record<string, number>;
  return { myTurn: Number(d.my_turn ?? 0), open: Number(d.open ?? 0) };
}

/** What the owner pays for the quote with a method (the database's numbers: total, deposit, dates). */
export async function quoteCheckout(quoteId: string, method: string | null): Promise<QuoteTermsResult> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("quote_checkout", { p_quote: quoteId, p_method: method ?? "" });
  if (error || !data) return { ok: false, message: purchaseErrorMessage(error?.message) };
  const d = data as Record<string, unknown>;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return { ok: true, terms: {
    total: Number(d.total), depositPct: num(d.deposit_pct), depositAmount: num(d.deposit_amount), dueOnDelivery: Number(d.due_on_delivery ?? 0),
    methods: (d.methods ?? []) as string[], etaFrom: String(d.eta_from ?? ""), etaTo: String(d.eta_to ?? ""), validUntil: String(d.valid_until ?? ""),
  } };
}
