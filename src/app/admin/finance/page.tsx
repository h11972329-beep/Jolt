import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { runPendingRefunds } from "@/lib/payments/service.server";
import { loadAdminFinance, subscriptionTransfers } from "@/lib/admin/finance.server";
import { PaymentsTable } from "@/components/admin/finance/payments-table";
import { RefundsQueue } from "@/components/admin/finance/refunds-queue";
import { PayoutsQueue } from "@/components/admin/finance/payouts-queue";
import { BankAccountsQueue } from "@/components/admin/finance/bank-accounts-queue";
import { DisputesPanel } from "@/components/admin/finance/disputes-panel";
import { ManualMoneyForms } from "@/components/admin/finance/manual-money-forms";
import { TransferReceiptsQueue } from "@/components/admin/finance/transfer-receipts-queue";
import { SubscriptionReceiptsQueue } from "@/components/admin/finance/subscription-receipts-queue";
import {
  confirmSubscription, confirmTransfer, markManualRefund, rejectSubscription, openDispute, rejectTransfer, payoutAction, recordManualPayment, recordReceivable, resolveDispute, retryRefund, verifyBankAccount,
} from "./actions";

export const metadata: Metadata = { title: "المالية" };

const section = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
const h = "mb-4 text-lg font-bold text-ink";

export default async function AdminFinancePage() {
  await requireRole("admin");
  // Send any gateway refunds that are due before showing the queue (never throws on a gateway error).
  await runPendingRefunds().catch(() => undefined);
  const [f, subs] = await Promise.all([loadAdminFinance(), subscriptionTransfers()]);
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-ink">المالية</h1>
        <Link href="/admin" className="text-sm text-jolt hover:underline">لوحة الإدارة</Link>
      </div>
      <section aria-labelledby="f-transfers" className={section}>
        <h2 id="f-transfers" className={h}>إيصالات التحويل</h2>
        <TransferReceiptsQueue rows={f.transfers} confirm={confirmTransfer} reject={rejectTransfer} />
      </section>
      <section aria-labelledby="f-subscriptions" className={section}>
        <h2 id="f-subscriptions" className={h}>إيصالات الاشتراكات</h2>
        <SubscriptionReceiptsQueue rows={subs} confirm={confirmSubscription} reject={rejectSubscription} />
      </section>
      <section aria-labelledby="f-payouts" className={section}>
        <h2 id="f-payouts" className={h}>التحويلات للملاك والمزودين</h2>
        <PayoutsQueue rows={f.payouts} act={payoutAction} />
      </section>
      <section aria-labelledby="f-refunds" className={section}>
        <h2 id="f-refunds" className={h}>الاستردادات</h2>
        <RefundsQueue rows={f.refunds} retry={retryRefund} markManual={markManualRefund} />
      </section>
      <section aria-labelledby="f-banks" className={section}>
        <h2 id="f-banks" className={h}>حسابات بنكية بانتظار التوثيق</h2>
        <BankAccountsQueue rows={f.bankAccounts} decide={verifyBankAccount} />
      </section>
      <section aria-labelledby="f-disputes" className={section}>
        <h2 id="f-disputes" className={h}>الاعتراضات</h2>
        <DisputesPanel open={f.disputes} payable={f.payable} openDispute={openDispute} resolve={resolveDispute} />
      </section>
      <section aria-labelledby="f-manual" className={section}>
        <h2 id="f-manual" className={h}>مبالغ يدوية</h2>
        <ManualMoneyForms providers={f.providers} recordPayment={recordManualPayment} recordReceivable={recordReceivable} />
      </section>
      <section aria-labelledby="f-payments" className={section}>
        <h2 id="f-payments" className={h}>المدفوعات</h2>
        <PaymentsTable rows={f.payments} />
      </section>
    </div>
  );
}
