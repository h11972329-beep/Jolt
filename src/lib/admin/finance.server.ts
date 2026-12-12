import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { AdminPayment } from "@/components/admin/finance/payments-table";
import type { AdminRefund } from "@/components/admin/finance/refunds-queue";
import type { AdminPayout } from "@/components/admin/finance/payouts-queue";
import type { AdminBankAccount } from "@/components/admin/finance/bank-accounts-queue";
import type { AdminDispute, PayablePayment } from "@/components/admin/finance/disputes-panel";
import type { AdminTransfer } from "@/components/admin/finance/transfer-receipts-queue";
import type { AdminSubscriptionTransfer } from "@/components/admin/finance/subscription-receipts-queue";
import { parseStay } from "@/lib/booking/stay";
import { receiptSignedUrl } from "@/lib/payments/bank-transfer.server";

export type AdminFinance = {
  payments: AdminPayment[]; refunds: AdminRefund[]; payouts: AdminPayout[]; bankAccounts: AdminBankAccount[];
  disputes: AdminDispute[]; payable: PayablePayment[]; providers: { id: string; name: string; owed: number }[];
  transfers: AdminTransfer[];
};

type TransferRaw = {
  id: string; reference: string; late: boolean; is_test: boolean; created_at: string;
  booking: { reference: string; stay: string; total: number; status: string; owner_note: string | null;
             property: { name: string } | null; guest: { name: string; phone: string } | null } | null;
  receipts: { file_path: string; superseded: boolean; created_at: string }[];
};

/** Bank-transfer payments waiting for the admin (receipt_review), nearest check-in first, with a 10-minute receipt link. */
async function loadTransfers(sb: Awaited<ReturnType<typeof createServerSupabase>>): Promise<AdminTransfer[]> {
  const { data } = await sb.from("payments")
    .select(`id, reference, late, is_test, created_at,
      booking:bookings(reference, stay, total, status, owner_note, property:properties(name), guest:booking_guests(name, phone)),
      receipts:transfer_receipts(file_path, superseded, created_at)`)
    .eq("gateway", "bank_transfer").eq("purpose", "booking").eq("status", "receipt_review").order("created_at").limit(100);
  const rows = ((data ?? []) as unknown as TransferRaw[]).filter((p) => p.booking);
  const out = await Promise.all(rows.map(async (p) => {
    const b = p.booking!;
    const receipt = p.receipts.filter((r) => !r.superseded).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
    return {
      paymentId: p.id, reference: p.reference, bookingReference: b.reference, propertyName: b.property?.name ?? "—",
      guestName: b.guest?.name ?? null, guestPhone: b.guest?.phone ?? null, checkIn: parseStay(b.stay).checkIn, due: Number(b.total),
      bookingStatus: b.status, ownerNote: b.owner_note, late: p.late,
      receiptUrl: receipt ? await receiptSignedUrl(receipt.file_path) : null, uploadedAt: receipt?.created_at ?? p.created_at, isTest: p.is_test,
    } satisfies AdminTransfer;
  }));
  return out.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
}

/** Everything the finance page shows, read with the admin's own session (RLS: is_admin()); only guests' refund IBANs are
 *  read with the service role. Call it only behind requireRole("admin"). */
export async function loadAdminFinance(): Promise<AdminFinance> {
  const sb = await createServerSupabase();
  const [payments, refunds, payouts, banks, disputes, receivables, transfers] = await Promise.all([
    sb.from("payments").select("id, reference, purpose, gateway, status, amount, fee_amount, is_test, gateway_note, created_at")
      .or("status.neq.initiated,gateway_note.not.is.null").order("created_at", { ascending: false }).limit(100),
    sb.from("refunds").select("id, payment_id, amount, reason, status, created_at, payment:payments(reference, gateway, is_test, booking:bookings(guest:booking_guests(phone)))")
      .in("status", ["pending", "failed"]).order("created_at").limit(100),
    sb.from("payouts").select("id, beneficiary_type, beneficiary_id, amount, status, bank_reference, bank_account_snapshot, is_test, created_at")
      .in("status", ["pending", "approved"]).order("created_at").limit(100),
    sb.from("bank_accounts").select("id, holder_type, holder_id, bank_name, iban, beneficiary_name, national_id_last4, verification_doc_path")
      .eq("verification_status", "pending").in("holder_type", ["owner", "provider"]).order("updated_at").limit(100),
    sb.from("disputes").select("id, notes, created_at, payment:payments(reference, amount, is_test)").eq("status", "open").order("created_at"),
    sb.from("ledger_entries").select("account, amount").like("account", "cash_receivable:%").eq("is_test", false).limit(5000),
    loadTransfers(sb),
  ]);

  // Guests' refund IBANs are never readable by a client session (0005), so the server reads them for the admin.
  const refundIds = (refunds.data ?? []).map((r) => r.id);
  const ibans = refundIds.length
    ? (await createAdminSupabase().from("refunds").select("id, customer_iban, customer_name").in("id", refundIds)).data ?? []
    : [];
  const ibanOf = new Map(ibans.map((r) => [r.id as string, r as { customer_iban: string | null; customer_name: string | null }]));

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
        status: r.status as AdminRefund["status"], gateway: py?.gateway ?? "moyasar", at: r.created_at, isTest: !!py?.is_test,
        customerIban: ibanOf.get(r.id)?.customer_iban ?? null, customerName: ibanOf.get(r.id)?.customer_name ?? null,
        guestPhone: (py as { booking?: { guest?: { phone?: string } | null } | null } | null)?.booking?.guest?.phone ?? null };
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
    payable: pays.filter((p) => (p.status === "paid" || p.status === "partially_refunded") && p.gateway === "moyasar")
      .map((p) => ({ id: p.id, reference: p.reference, amount: Number(p.amount), isTest: p.is_test }))
      .filter((p) => !disputed.has(p.reference)),
    providers: owingIds.map((id) => ({ id, name: name.get(id) ?? "—", owed: -(owed.get(id) ?? 0) })),
    transfers,
  };
}

type SubscriptionRaw = {
  id: string; reference: string; amount: number; created_at: string;
  payer: { full_name: string | null; email: string | null } | null; plan: { name: string } | null;
  receipts: { file_path: string; superseded: boolean; created_at: string }[];
};

/** Owners' subscription transfers waiting for the admin, oldest first, each with a 10-minute link to its latest receipt.
 *  Call it only behind requireRole("admin"). */
export async function subscriptionTransfers(): Promise<AdminSubscriptionTransfer[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("payments")
    .select(`id, reference, amount, created_at,
      payer:users!payments_payer_user_id_fkey(full_name, email), plan:plans(name),
      receipts:transfer_receipts(file_path, superseded, created_at)`)
    .eq("purpose", "subscription").eq("status", "receipt_review").order("created_at").limit(100);
  if (error) console.error("admin subscription transfers", error.message);
  return Promise.all(((data ?? []) as unknown as SubscriptionRaw[]).map(async (p) => {
    const receipt = p.receipts.filter((r) => !r.superseded).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
    return {
      paymentId: p.id, reference: p.reference, ownerName: p.payer?.full_name || null, ownerEmail: p.payer?.email ?? null,
      planName: p.plan?.name ?? "—", amount: Number(p.amount),
      receiptUrl: receipt ? await receiptSignedUrl(receipt.file_path) : null, uploadedAt: receipt?.created_at ?? p.created_at,
    };
  }));
}
