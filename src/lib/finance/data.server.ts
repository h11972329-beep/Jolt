import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { BalanceFigures } from "@/components/finance/balance-cards";
import type { EarningRow } from "@/components/finance/earnings-list";
import type { PayoutRow } from "@/components/finance/payouts-list";
import type { BankAccountView } from "@/lib/finance/schemas";

export type Beneficiary = "owner" | "provider";
export type Finance = {
  holderId: string; balance: BalanceFigures; testBalance: BalanceFigures | null;
  earnings: EarningRow[]; payouts: PayoutRow[]; bank: BankAccountView | null;
};

type RawBalance = { pending?: number; available?: number; frozen?: number; in_payouts?: number };
const figures = (b: RawBalance | undefined): BalanceFigures =>
  ({ pending: Number(b?.pending ?? 0), available: Number(b?.available ?? 0), frozen: Number(b?.frozen ?? 0), inPayouts: Number(b?.in_payouts ?? 0) });
const isZero = (b: BalanceFigures) => !b.pending && !b.available && !b.frozen && !b.inPayouts;

/** The signed-in beneficiary's balance, earnings, payouts and bank account; null when the provider row does not exist yet. */
export async function loadFinance(kind: Beneficiary): Promise<Finance | null> {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return null;
  let holderId = auth.user.id;
  if (kind === "provider") {
    const { data: p } = await sb.from("service_providers").select("id").eq("user_id", auth.user.id).maybeSingle();
    if (!p) return null;
    holderId = p.id;
  }
  const [bal, allocations, earned, payouts, bank] = await Promise.all([
    sb.rpc("my_balance"),
    sb.from("payment_allocations").select("id, payment_id, gross, fee_share, net, created_at")
      .eq("beneficiary_type", kind).eq("beneficiary_id", holderId).order("created_at", { ascending: false }).limit(100),
    sb.from("my_ledger").select("ref_id, memo, is_test").eq("ref_type", "payment").like("memo", "earned %").limit(500),
    sb.from("payouts").select("id, amount, status, bank_reference, created_at, is_test")
      .eq("beneficiary_type", kind).eq("beneficiary_id", holderId).order("created_at", { ascending: false }).limit(50),
    sb.from("bank_accounts").select("bank_name, iban, beneficiary_name, national_id_last4, verification_status, verification_doc_path")
      .eq("holder_type", kind).eq("holder_id", holderId).order("created_at").limit(1).maybeSingle(),
  ]);
  const raw = (bal.data ?? {}) as RawBalance & { test?: RawBalance };
  const test = figures(raw.test);
  const byPayment = new Map((earned.data ?? []).map((l) => [l.ref_id as string, { reference: String(l.memo).slice(7), isTest: !!l.is_test }]));
  return {
    holderId,
    balance: figures(raw),
    testBalance: isZero(test) ? null : test,
    earnings: (allocations.data ?? []).map((a) => {
      const e = byPayment.get(a.payment_id);
      return { id: a.id, reference: e?.reference ?? null, gross: Number(a.gross), fee: Number(a.fee_share), net: Number(a.net), at: a.created_at, isTest: e?.isTest ?? false };
    }),
    payouts: (payouts.data ?? []).map((p) => ({
      id: p.id, amount: Number(p.amount), status: p.status as PayoutRow["status"], bankReference: p.bank_reference, at: p.created_at, isTest: !!p.is_test,
    })),
    bank: bank.data ? {
      bankName: bank.data.bank_name, iban: bank.data.iban, beneficiaryName: bank.data.beneficiary_name,
      nationalIdLast4: bank.data.national_id_last4, status: bank.data.verification_status, hasDoc: !!bank.data.verification_doc_path,
    } : null,
  };
}
