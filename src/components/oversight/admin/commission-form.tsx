"use client";
import { useState } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { formatSAR } from "@/lib/money";

type State = { enabled: boolean; pct: number; overrides: { categoryId: number; pct: number }[]; recorded30d: number; orders30d: number };

/** Recorded-only commission: a global rate and optional per-category rates, applied to new orders while on. */
export function CommissionForm({ state: s, categories, action }: { state: State; categories: { id: number; name: string }[]; action: OrderAction }) {
  const [enabled, setEnabled] = useState(s.enabled);
  const { state, run, pending } = useOrderAction(action);
  const rate = (id: number) => s.overrides.find((o) => o.categoryId === id)?.pct;
  return (
    <form action={run} className="space-y-5 rounded-card border border-line bg-white p-4">
      <p className="flex items-start gap-2 rounded-control bg-jolt-50 px-3 py-2 text-sm leading-7">
        <Info className="mt-1 size-4 shrink-0" aria-hidden />
        <span>العمولة هنا تُسجَّل لحسابات Jolt الداخلية فقط: لا تُخصم ولا تُحصّل من المورد ولا تظهر له، ولا يتغيّر بها سعر العميل.
          تُحسب على قيمة المنتجات في الطلبات الجديدة فقط أثناء التفعيل.</span>
      </p>
      <div className="flex items-center gap-3">
        <Switch checked={enabled} onChange={setEnabled} label="تسجيل العمولة على الطلبات الجديدة" />
        <span className="text-sm font-semibold text-ink">تسجيل العمولة على الطلبات الجديدة</span>
        {enabled && <input type="hidden" name="enabled" value="on" />}
      </div>
      <div className="max-w-xs">
        <Label htmlFor="commission-pct">النسبة العامة (%)</Label>
        <Input id="commission-pct" name="pct" inputMode="decimal" defaultValue={String(s.pct)} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-ink">نسبة خاصة لكل قسم (اتركها فارغة لتطبيق النسبة العامة)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {categories.map((c) => (
            <div key={c.id} className="flex items-center gap-2">
              <input type="hidden" name="override_category" value={c.id} />
              <label htmlFor={`ovr-${c.id}`} className="w-28 text-sm">{c.name}</label>
              <Input id={`ovr-${c.id}`} name="override_pct" inputMode="decimal" aria-label={`نسبة ${c.name}`}
                defaultValue={rate(c.id) === undefined ? "" : String(rate(c.id))} />
            </div>
          ))}
        </div>
      </fieldset>
      <p className="text-sm text-muted">المسجّل آخر 30 يوماً: {formatSAR(s.recorded30d)} على {s.orders30d} طلب.</p>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" loading={pending}>حفظ الإعدادات</Button>
    </form>
  );
}
