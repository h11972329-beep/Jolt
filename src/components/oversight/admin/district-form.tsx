"use client";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import type { District } from "@/lib/oversight/oversight";

/** One district: rename it or switch it off (it then leaves new choices; chalets that named it keep it). Never deleted. */
export function DistrictRow({ district, action }: { district: District; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  const id = `district-${district.id}`;
  return (
    <form action={run} className="flex flex-wrap items-end gap-3 py-3">
      <input type="hidden" name="id" value={district.id} />
      <input type="hidden" name="city" value={district.cityId} />
      <div className="min-w-48 flex-1">
        <label htmlFor={id} className="sr-only">{`اسم ${district.nameAr}`}</label>
        <Input id={id} name="name_ar" defaultValue={district.nameAr} maxLength={60} />
      </div>
      <label className="flex h-11 items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={district.active} />مفعّل</label>
      <span className="flex h-11 items-center text-sm text-muted">{district.chalets} شاليهات · {district.providers} مقدمي خدمة</span>
      <Button type="submit" size="sm" variant="outline" loading={pending} aria-label={`حفظ ${district.nameAr}`}>حفظ</Button>
      {!state.ok && state.message && <div className="basis-full"><FieldError>{state.message}</FieldError></div>}
    </form>
  );
}

export function NewDistrictForm({ cityId, action }: { cityId: number; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-white p-4">
      <input type="hidden" name="city" value={cityId} />
      <input type="hidden" name="active" value="on" />
      <div className="min-w-48 flex-1">
        <Label htmlFor="district-new">اسم الحي الجديد</Label>
        <Input id="district-new" name="name_ar" maxLength={60} placeholder="مثل: حي النرجس" />
      </div>
      <Button type="submit" loading={pending}>إضافة حي</Button>
      {!state.ok && state.message && <div className="basis-full"><FieldError>{state.message}</FieldError></div>}
    </form>
  );
}
