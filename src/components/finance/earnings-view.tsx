import { formatSAR } from "@/lib/money";
import { BalanceCards } from "@/components/finance/balance-cards";
import { BankAccountForm } from "@/components/finance/bank-account-form";
import { EarningsList } from "@/components/finance/earnings-list";
import { PayoutsList } from "@/components/finance/payouts-list";
import type { Finance } from "@/lib/finance/data.server";
import type { BankState, DocState } from "@/lib/finance/schemas";

const section = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
const h = "mb-4 text-lg font-bold text-ink";

export function EarningsView({ finance, save, upload }: {
  finance: Finance;
  save: (prev: BankState, fd: FormData) => Promise<BankState>;
  upload: (prev: DocState, fd: FormData) => Promise<DocState>;
}) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold text-ink">الأرباح</h1>
      <BalanceCards balance={finance.balance} />
      {finance.testBalance && (
        <p className="rounded-control bg-canvas px-4 py-3 text-sm text-muted">
          رصيد تجريبي (بيئة الاختبار) لا يُحوَّل: متاح {formatSAR(finance.testBalance.available)}، قيد الانتظار {formatSAR(finance.testBalance.pending)}.
        </p>
      )}
      {!finance.bank || finance.bank.status !== "verified" ? (
        <p className="rounded-control bg-gold/10 px-4 py-3 text-sm text-ink">لن تُحوَّل أرباحك حتى يُوثَّق حسابك البنكي.</p>
      ) : null}
      <section aria-labelledby="s-earnings" className={section}>
        <h2 id="s-earnings" className={h}>الأرباح المكتسبة</h2>
        <EarningsList rows={finance.earnings} />
      </section>
      <section aria-labelledby="s-payouts" className={section}>
        <h2 id="s-payouts" className={h}>التحويلات</h2>
        <PayoutsList rows={finance.payouts} />
      </section>
      <section aria-labelledby="s-bank" className={section}>
        <h2 id="s-bank" className={h}>الحساب البنكي</h2>
        <BankAccountForm save={save} upload={upload} initial={finance.bank} />
      </section>
    </div>
  );
}
