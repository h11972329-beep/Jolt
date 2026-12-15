import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { PaymentMethod, PayoutDetails, PayoutStatus } from "@/lib/purchases/payments";

type RawDetails = { iban: string | null; beneficiary: string | null; bank_name: string | null; payment_link: string | null } | null;
const details = (d: RawDetails): PayoutDetails | null =>
  d && (d.iban || d.payment_link) ? { iban: d.iban, beneficiary: d.beneficiary, bankName: d.bank_name, paymentLink: d.payment_link } : null;

export type MyPaymentSettings = {
  methods: Record<PaymentMethod, boolean>; depositPct: number | null;
  approved: PayoutDetails | null; pending: PayoutDetails | null; reviewStatus: PayoutStatus; reviewNote: string | null;
};

/** The signed-in supplier's payment methods and payout details (approved and under review). */
export async function loadMyPaymentSettings(): Promise<MyPaymentSettings> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("my_payment_settings");
  if (error) throw error;
  return {
    methods: data.methods, depositPct: data.deposit_pct ?? null, approved: details(data.approved), pending: details(data.pending),
    reviewStatus: data.review_status, reviewNote: data.review_note ?? null,
  };
}

export type PayoutQueueRow = {
  supplierId: string; tradeName: string; legalName: string; pending: PayoutDetails; approved: PayoutDetails | null; submittedAt: string;
};

/** Payout details waiting for the admin's review, oldest first. */
export async function loadPayoutQueue(): Promise<PayoutQueueRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("admin_payout_queue");
  if (error) throw error;
  type Row = { supplier_id: string; trade_name: string; legal_name: string; pending: RawDetails; approved: RawDetails; submitted_at: string };
  return ((data ?? []) as Row[]).map((r) => ({
    supplierId: r.supplier_id, tradeName: r.trade_name, legalName: r.legal_name,
    pending: details(r.pending) ?? { iban: null, beneficiary: null, bankName: null, paymentLink: null },
    approved: details(r.approved), submittedAt: r.submitted_at,
  }));
}
