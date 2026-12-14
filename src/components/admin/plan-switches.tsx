"use client";
import { ActionDialog, type AdminAction } from "@/components/admin/action-dialog";
import { Badge } from "@/components/ui/badge";
import { formatSAR } from "@/lib/money";
import type { AdminPlan } from "@/lib/admin/plans";

/** One switch per plan for «أسعار شركاء Jolt»; nothing else on a plan is editable here. */
export function PlanSwitches({ plans, action }: { plans: AdminPlan[]; action: AdminAction }) {
  return (
    <ul className="divide-y divide-line">
      {plans.map((p) => (
        <li key={p.key} className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div>
            <p className="font-semibold text-ink">{p.name}</p>
            <p className="text-xs text-muted">{p.price ? `${formatSAR(p.price)} شهرياً` : "مجانية"}</p>
          </div>
          <div className="flex items-center gap-3">
            <Badge tone={p.partnerPricing ? "green" : "gray"}>{`أسعار شركاء Jolt: ${p.partnerPricing ? "مفعّل" : "متوقف"}`}</Badge>
            {p.partnerPricing ? (
              <ActionDialog label="إيقاف القسم" title={`إيقاف أسعار شركاء Jolt لباقة ${p.name}`} variant="danger"
                description="لن يرى مشتركو هذه الباقة الكتالوج ولن يتمكنوا من إرسال استفسارات جديدة، وتبقى محادثاتهم مقروءة."
                fields={{ plan: p.key, enabled: "false" }} action={action} confirm="إيقاف القسم لهذه الباقة" />
            ) : (
              <ActionDialog label="تشغيل القسم" title={`تشغيل أسعار شركاء Jolt لباقة ${p.name}`}
                description="سيرى مشتركو هذه الباقة الكتالوج ويمكنهم الاستفسار من الموردين."
                fields={{ plan: p.key, enabled: "true" }} action={action} confirm="تشغيل القسم لهذه الباقة" />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
