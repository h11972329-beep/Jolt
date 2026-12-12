"use client";
import { useActionState } from "react";
import { CheckCircle2, Clock, Crown, Info, Sparkles, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyRow, UploadForm, type UploadState } from "@/components/payments/transfer-card";
import { formatSAR } from "@/lib/money";
import { formatDateAr } from "@/lib/dates";
import { cn } from "@/lib/cn";
import type { MySubscription, OwnerPlan } from "@/lib/owner/subscription";

type Act = (prev: UploadState, fd: FormData) => Promise<UploadState>;
type Bank = { iban: string; beneficiary: string; bankName: string };
type Props = { sub: MySubscription; plans: OwnerPlan[]; bank: Bank | null; choose: Act; upload: Act };

const DOWNGRADE = "الخدمات تتوقف فور التأكيد حتى لو بقيت أيام من اشتراكك المميز";
const card = "rounded-card border border-line/70 bg-white p-5 shadow-soft";

function statusLine(sub: MySubscription): { text: string; tone: "ok" | "wait" | "bad" | "info" } {
  if (!sub || !sub.status) return { text: "تبدأ فترتك التجريبية المجانية (14 يوماً) فور اعتماد أول شاليه لك", tone: "info" };
  if (sub.status === "trialing") return { text: `أنت في الفترة التجريبية — باقي ${sub.daysLeft} يوم`, tone: "wait" };
  if (sub.status === "active" && sub.periodEnd) return { text: `اشتراكك فعّال حتى ${formatDateAr(sub.periodEnd)}`, tone: "ok" };
  return { text: "انتهى اشتراكك — الخدمات الإضافية متوقفة", tone: "bad" };
}
const TONE = { ok: "bg-emerald-50 text-emerald-900", wait: "bg-amber-50 text-amber-900", bad: "bg-red-50 text-red-800", info: "bg-jolt-50 text-ink" };

function PlanCard({ plan, current, premiumNow, choose }: { plan: OwnerPlan; current: boolean; premiumNow: boolean; choose: Act }) {
  const [state, action, pending] = useActionState<UploadState, FormData>(choose, { ok: false });
  return (
    <li className={cn(card, "flex flex-col gap-3", plan.premium && "border-gold ring-1 ring-gold/40")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
          {plan.premium && <Crown className="size-5 text-gold" aria-hidden />} {plan.name}
        </h3>
        {plan.premium && <Badge tone="amber">الأكثر ربحاً</Badge>}
      </div>
      <p className="text-2xl font-bold text-ink">{formatSAR(plan.price)} <span className="text-sm font-normal text-muted">/ شهرياً</span></p>
      {plan.premium ? (
        <p className="flex items-start gap-2 text-sm text-ink"><Sparkles className="mt-0.5 size-4 shrink-0 text-jolt" aria-hidden />تفتح لك سوق الخدمات وتزيد أرباحك</p>
      ) : (
        <p className="text-sm text-muted">الحجوزات وإدارة الشاليه — لا تشمل الخدمات الإضافية.</p>
      )}
      {!plan.premium && premiumNow && <p role="note" className="rounded-control bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{DOWNGRADE}</p>}
      <form action={action} className="mt-auto">
        <input type="hidden" name="plan" value={plan.key} />
        <Button type="submit" loading={pending} variant={plan.premium ? "primary" : "outline"} className="w-full">
          {current ? `اختر ${plan.name} (تجديد)` : `اختر ${plan.name}`}
        </Button>
        {state.message && !state.ok && <p role="alert" className="mt-2 text-xs text-danger">{state.message}</p>}
      </form>
    </li>
  );
}

/** «اشتراكي»: where the owner's plan stands, the plans, and paying for one by bank transfer. */
export function SubscriptionPanel({ sub, plans, bank, choose, upload }: Props) {
  const line = statusLine(sub);
  const pending = sub?.pending ?? null;
  const pendingPlan = pending ? plans.find((p) => p.key === pending.planKey) : null;
  return (
    <div className="space-y-6">
      <section aria-labelledby="sub-status" className={card}>
        <h2 id="sub-status" className="mb-3 font-bold text-ink">حالة اشتراكك{sub?.planName ? ` — باقة ${sub.planName}` : ""}</h2>
        <p className={cn("rounded-control px-3 py-2 text-sm font-semibold", TONE[line.tone])}>{line.text}</p>
        {sub?.lastRejection && !pending && (
          <p className="mt-3 flex items-start gap-2 rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">
            <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden /><span>رُفض الإيصال السابق: {sub.lastRejection}</span>
          </p>
        )}
      </section>

      {pending && (
        <section aria-labelledby="sub-transfer" className={card}>
          <div className="flex items-center justify-between gap-3">
            <h2 id="sub-transfer" className="font-bold text-ink">الدفع بالتحويل البنكي{pendingPlan ? ` — ${pendingPlan.name}` : ""}</h2>
            <span className="font-bold text-ink">{formatSAR(pending.amount)}</span>
          </div>
          {sub?.premium && pendingPlan && !pendingPlan.premium && (
            <p className="mt-3 rounded-control bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{DOWNGRADE}</p>
          )}
          {pending.status === "receipt_review" ? (
            <p className="mt-3 flex items-center gap-2 rounded-control bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              <Clock className="size-4" aria-hidden /> إيصالك قيد المراجعة، سنبلغك فور التأكيد
            </p>
          ) : (
            <>
              {bank ? (
                <dl className="mt-2 divide-y divide-line/70 text-sm">
                  <CopyRow label="الآيبان" value={bank.iban} ltr />
                  <div className="py-2.5"><dt className="text-xs text-muted">اسم المستفيد</dt><dd className="font-semibold text-ink">{bank.beneficiary}</dd></div>
                  <div className="py-2.5"><dt className="text-xs text-muted">البنك</dt><dd className="font-semibold text-ink">{bank.bankName}</dd></div>
                  <div className="py-2.5"><dt className="text-xs text-muted">المبلغ</dt><dd className="font-semibold text-ink">{formatSAR(pending.amount)}</dd></div>
                  <CopyRow label="الرقم المرجعي" value={pending.reference} ltr />
                </dl>
              ) : (
                <p className="mt-3 rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">تعذّر عرض بيانات التحويل الآن، حدّث الصفحة بعد قليل.</p>
              )}
              <p className="mt-1 flex items-start gap-2 text-xs text-muted">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden /><span>اكتب الرقم المرجعي في ملاحظة التحويل</span>
              </p>
              <UploadForm upload={upload} hidden={{ payment: pending.paymentId }} />
            </>
          )}
        </section>
      )}

      <section aria-labelledby="sub-plans" className="space-y-3">
        <h2 id="sub-plans" className="text-lg font-bold text-ink">الباقات</h2>
        {sub?.status === "active" && (
          <p className="flex items-center gap-2 text-sm text-muted"><CheckCircle2 className="size-4 text-success" aria-hidden />تجديد نفس الباقة يضيف شهراً بعد نهاية اشتراكك الحالي.</p>
        )}
        <ul className="grid gap-4 sm:grid-cols-2">
          {plans.map((p) => <PlanCard key={p.key} plan={p} current={sub?.planKey === p.key && sub.status === "active"} premiumNow={!!sub?.premium} choose={choose} />)}
        </ul>
      </section>
    </div>
  );
}
