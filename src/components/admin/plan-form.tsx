"use client";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import type { AdminPlan } from "@/lib/admin/plans";

function Fields({ plan, idp }: { plan?: AdminPlan; idp: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
      <div>
        <Label htmlFor={`${idp}-name`}>اسم الباقة</Label>
        <Input id={`${idp}-name`} name="name" defaultValue={plan?.name} maxLength={40} required />
      </div>
      <div>
        <Label htmlFor={`${idp}-price`}>السعر الشهري (ر.س)</Label>
        <Input id={`${idp}-price`} name="price" inputMode="numeric" defaultValue={plan ? String(plan.price / 100) : ""} required />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor={`${idp}-desc`}>وصف قصير (اختياري)</Label>
        <Input id={`${idp}-desc`} name="description" defaultValue={plan?.description ?? ""} maxLength={200} />
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm sm:col-span-2">
        <label className="flex items-center gap-2"><input type="checkbox" name="services" defaultChecked={plan?.services ?? false} />سوق الخدمات</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="partner" defaultChecked={plan?.partner ?? false} />أسعار شركاء Jolt</label>
      </div>
    </div>
  );
}

/** One plan: edit it, or switch it off so new owners no longer see it. Plans are never deleted; current subscribers keep theirs. */
export function PlanRow({ plan, action }: { plan: AdminPlan; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-3 py-5">
      <input type="hidden" name="key" value={plan.key} />
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-ink">{plan.name}</p>
        <Badge tone={plan.active ? "green" : "gray"}>{plan.active ? "معروضة" : "متوقفة"}</Badge>
        <span className="text-xs text-muted">{plan.subscribers} مشتركين</span>
      </div>
      <Fields plan={plan} idp={`plan-${plan.key}`} />
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={plan.active} />معروضة للاشتراك</label>
        <Button type="submit" size="sm" variant="outline" loading={pending} aria-label={`حفظ باقة ${plan.name}`}>حفظ</Button>
        {state.ok && state.message && <span role="status" className="text-sm text-success">{state.message}</span>}
      </div>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}

export function NewPlanForm({ action }: { action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-3 rounded-card border border-line bg-white p-5 shadow-soft">
      <p className="font-semibold text-ink">باقة جديدة</p>
      <input type="hidden" name="active" value="on" />
      <Fields idp="plan-new" />
      <Button type="submit" loading={pending}>إضافة الباقة</Button>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}
