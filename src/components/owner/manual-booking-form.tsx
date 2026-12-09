"use client";
import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TextField, SelectField } from "@/components/onboarding/fields";
import { createManualBooking, type ManualState } from "@/app/owner/(manage)/bookings/actions";
import { formatClock } from "@/lib/booking/stay";

/** «+ حجز يدوي»: the owner records a booking they agreed outside Jolt; it is confirmed at once. */
export function ManualBookingForm({ propertyId, unit, periods, maxGuests, today }: {
  propertyId: string; unit: "night" | "period"; periods: { id: string; name: string; start: string; end: string }[]; maxGuests: number; today: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ManualState, FormData>(createManualBooking.bind(null, propertyId), { ok: false });
  const v = state.values ?? {};
  const e = state.errors ?? {};
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus aria-hidden /> حجز يدوي</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>حجز يدوي</DialogTitle>
          <DialogDescription>سجّل حجزاً اتفقت عليه خارج Jolt. يُحفظ مؤكداً، ويُحسب سعره من التقويم.</DialogDescription>
          <form action={action} className="mt-4 space-y-4" noValidate>
            <input type="hidden" name="unit" value={unit} />
            {unit === "period" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="mb-day" label="اليوم" name="check_in" type="date" min={today} defaultValue={v.check_in ?? ""} error={e.check_in} />
                <SelectField label="الفترة" name="period_id" defaultValue={v.period_id ?? periods[0]?.id ?? ""} error={e.period_id}>
                  {periods.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatClock(p.start)} – {formatClock(p.end)})</option>)}
                </SelectField>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="mb-in" label="الوصول" name="check_in" type="date" min={today} defaultValue={v.check_in ?? ""} error={e.check_in} />
                <TextField id="mb-out" label="المغادرة" name="check_out" type="date" min={today} defaultValue={v.check_out ?? ""} error={e.check_out} />
              </div>
            )}
            <TextField id="mb-name" label="اسم الضيف" name="name" defaultValue={v.name ?? ""} error={e.name} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField id="mb-phone" label="جوال الضيف" name="phone" type="tel" dir="ltr" className="text-end" placeholder="05XXXXXXXX" defaultValue={v.phone ?? ""} error={e.phone} />
              <TextField id="mb-guests" label={`عدد الضيوف (حتى ${maxGuests})`} name="guests" inputMode="numeric" dir="ltr" className="text-end" defaultValue={v.guests ?? ""} error={e.guests} />
            </div>
            <TextField id="mb-notes" label="ملاحظات (اختياري)" name="notes" defaultValue={v.notes ?? ""} error={e.notes} />
            {state.message && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{state.message}</p>}
            <Button type="submit" loading={pending} className="w-full">حفظ الحجز</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
