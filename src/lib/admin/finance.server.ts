import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { AdminPayment } from "@/components/admin/finance/payments-table";
import type { AdminRefund } from "@/components/admin/finance/refunds-queue";
import type { AdminPayout } from "@/components/admin/finance/payouts-queue";
import type { AdminBankAccount } from "@/components/admin/finance/bank-accounts-queue";
import type { AdminDispute, PayablePayment } from "@/components/admin/finance/disputes-panel";

export type AdminFinance = {
  payments: AdminPayment[]; refunds: AdminRefund[]; payouts: AdminPayout[]; bankAccounts: AdminBankAccount[];
  disputes: AdminDispute[]; payable: PayablePayment[]; providers: { id: string; name: string; owed: number }[];
};

/** Everything the finance page shows, read with the admin's own session (RLS: is_admin()). */
export async function loadAdminFinance(): Promise<AdminFinance> {
  const sb = await createServerSupabase();
  const [payments, refunds, payouts, banks, disputes, receivables] = await Promise.all([
    sb.from("payments").select("id, reference, purpose, gateway, status, amount, fee_amount, is_test, gateway_note, created_at")
      .or("status.neq.initiated,gateway_note.not.is.null").order("created_at", { ascending: false }).limit(100),
    sb.from("refunds").select("id, payment_id, amount, reason, status, created_at, payment:payments(reference, gateway, is_test)")
      .in("status", ["pending", "failed"]).order("created_at").limit(100),
    sb.from("payouts").select("id, beneficiary_type, beneficiary_id, amount, status, bank_reference, bank_account_snapshot, is_test, created_at")
      .in("status", ["pending", "approved"]).order("created_at").limit(100),
    sb.from("bank_accounts").select("id, holder_type, holder_id, bank_name, iban, beneficiary_name, national_id_last4, verification_doc_path")
      .eq("verification_status", "pending").in("holder_type", ["owner", "provider"]).order("updated_at").limit(100),
    sb.from("disputes").select("id, notes, created_at, payment:payments(reference, amount, is_test)").eq("status", "open").order("created_at"),
    sb.from("ledger_entries").select("account, amount").like("account", "cash_receivable:%").eq("is_test", false).limit(5000),
  ]);

  // Names of the owners and providers the payouts and bank accounts belong to.
  const holders = [...(payouts.data ?? []).map((p) => [p.beneficiary_type, p.beneficiary_id]), ...(banks.data ?? []).map((b) => [b.holder_type, b.holder_id])];
  const owed = new Map<string, number>();
  for (const l of receivables.data ?? []) {
    const id = l.account.slice("cash_receivable:".length);
    owed.set(id, (owed.get(id) ?? 0) + Number(l.amount));
  }
  const owingIds = [...owed].filter(([, v]) => v < 0).map(([k]) => k);
  const ownerIds = [...new Set(holders.filter(([t]) => t === "owner").map(([, id]) => id as string))];
  const providerIds = [...new Set([...holders.filter(([t]) => t === "provider").map(([, id]) => id as string), ...owingIds])];
  const [owners, providers] = await Promise.all([
    ownerIds.length ? sb.from("users").select("id, full_name").in("id", ownerIds) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    providerIds.length ? sb.from("service_providers").select("id, business_name").in("id", providerIds) : Promise.resolve({ data: [] as { id: string; business_name: string }[] }),
  ]);
  const name = new Map<string, string>([
    ...(owners.data ?? []).map((o) => [o.id, o.full_name] as [string, string]),
    ...(providers.data ?? []).map((p) => [p.id, p.business_name] as [string, string]),
  ]);

  const paths = (banks.data ?? []).map((b) => b.verification_doc_path).filter((p): p is string => !!p);
  const signed = paths.length ? (await sb.storage.from("bank-docs").createSignedUrls(paths, 600)).data ?? [] : [];
  const url = new Map(signed.filter((s) => s.path && s.signedUrl).map((s) => [s.path as string, s.signedUrl]));

  const pays = payments.data ?? [];
  const disputed = new Set<string>();
  type Ref = { reference: string; gateway?: string; amount?: number; is_test: boolean } | null;
  const one = (r: unknown): Ref => (Array.isArray(r) ? r[0] : r) as Ref;
  return {
    payments: pays.map((p) => ({ id: p.id, reference: p.reference, purpose: p.purpose, gateway: p.gateway, status: p.status,
      amount: Number(p.amount), fee: Number(p.fee_amount), isTest: p.is_test, at: p.created_at, note: p.gateway_note })),
    refunds: (refunds.data ?? []).map((r) => {
      const py = one(r.payment);
      return { id: r.id, paymentId: r.payment_id, reference: py?.reference ?? "—", amount: Number(r.amount), reason: r.reason,
        status: r.status as AdminRefund["status"], gateway: py?.gateway ?? "moyasar", at: r.created_at, isTest: !!py?.is_test };
    }),
    payouts: (payouts.data ?? []).map((p) => ({ id: p.id, beneficiary: name.get(p.beneficiary_id) ?? "—", amount: Number(p.amount),
      status: p.status as AdminPayout["status"], iban: (p.bank_account_snapshot as { iban?: string } | null)?.iban ?? null,
      bankReference: p.bank_reference, at: p.created_at, isTest: p.is_test })),
    bankAccounts: (banks.data ?? []).map((b) => ({ id: b.id, holder: name.get(b.holder_id ?? "") ?? "—", holderType: b.holder_type as "owner" | "provider",
      bankName: b.bank_name, iban: b.iban, beneficiaryName: b.beneficiary_name, nationalIdLast4: b.national_id_last4,
      docUrl: b.verification_doc_path ? url.get(b.verification_doc_path) ?? null : null })),
    disputes: (disputes.data ?? []).map((d) => {
      const py = one(d.payment);
      if (py) disputed.add(py.reference);
      return { id: d.id, reference: py?.reference ?? "—", amount: Number(py?.amount ?? 0), notes: d.notes, at: d.created_at, isTest: !!py?.is_test };
    }),
    payable: pays.filter((p) => (p.status === "paid" || p.status === "partially_refunded") && p.gateway !== "manual")
      .map((p) => ({ id: p.id, reference: p.reference, amount: Number(p.amount), isTest: p.is_test }))
      .filter((p) => !disputed.has(p.reference)),
    providers: owingIds.map((id) => ({ id, name: name.get(id) ?? "—", owed: -(owed.get(id) ?? 0) })),
  };
}
