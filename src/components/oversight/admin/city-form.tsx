"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import type { City } from "@/lib/oversight/oversight";

function Fields({ city, prefix }: { city?: City; prefix: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div><Label htmlFor={`${prefix}-ar`}>الاسم بالعربية</Label><Input id={`${prefix}-ar`} name="name_ar" defaultValue={city?.nameAr} maxLength={60} /></div>
      <div><Label htmlFor={`${prefix}-en`}>الاسم بالإنجليزية</Label><Input id={`${prefix}-en`} name="name_en" defaultValue={city?.nameEn} maxLength={60} dir="ltr" /></div>
      <div><Label htmlFor={`${prefix}-region`}>المنطقة</Label><Input id={`${prefix}-region`} name="region" defaultValue={city?.region ?? ""} maxLength={60} /></div>
    </div>
  );
}

/** One city: rename it or switch it off (it then leaves new choices; existing records keep it). Cities are never deleted. */
export function CityRow({ city, action }: { city: City; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  const prefix = `city-${city.id}`;
  return (
    <form action={run} className="space-y-3 py-4">
      <input type="hidden" name="id" value={city.id} />
      <Fields city={city} prefix={prefix} />
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={city.active} />مفعّلة للاختيارات الجديدة</label>
        <span className="text-muted">{city.suppliers} موردين · {city.orders} طلبات</span>
        <Link href={`/admin/cities/${city.id}`} aria-label={`أحياء ${city.nameAr}`} className="font-medium text-jolt hover:underline">الأحياء</Link>
        <Button type="submit" size="sm" variant="outline" loading={pending}>حفظ</Button>
      </div>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}

export function NewCityForm({ action }: { action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-3 rounded-card border border-line bg-white p-4">
      <h2 className="text-lg font-bold text-ink">مدينة جديدة</h2>
      <input type="hidden" name="active" value="on" />
      <Fields prefix="city-new" />
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" loading={pending}>إضافة مدينة</Button>
    </form>
  );
}
