"use client";
import { useActionState, useState } from "react";
import { Banknote, CreditCard, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSAR } from "@/lib/money";
import { cn } from "@/lib/cn";
import type { GuestService } from "@/lib/orders/data.server";
import type { OrderOtpState, OrderState } from "@/lib/orders/schemas";

type Props = {
  service: GuestService;
  mode: "qr" | "booking";
  today: string;
  dateMin: string;
  dateMax: string;
  place: (prev: OrderState, fd: FormData) => Promise<OrderState>;
  sendOtp?: (prev: OrderOtpState, fd: FormData) => Promise<OrderOtpState>;
  /** Online payment is configured and on (paymentsAvailable): the provider's «دفع إلكتروني» can be chosen. */
  onlineAvailable?: boolean;
};

const SLOTS = Array.from({ length: 36 }, (_, i) => {
  const m = 6 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});
const noop = async (s: OrderOtpState) => s;

/** Ordering one service: when, how to pay (cash, or online once payments are available), and — from the in-chalet
 *  QR — who, with an OTP. */
export function OrderForm({ service, mode, today, dateMin, dateMax, place, sendOtp, onlineAvailable = false }: Props) {
  const online = onlineAvailable && service.accepts_online;
  const [method, setMethod] = useState<"cash" | "online">(service.accepts_cash ? "cash" : "online");
  const [values, setValues] = useState({ date: dateMin, time: dateMin === today ? "now" : "16:00", name: "", email: "", phone: "", otp: "", notes: "" });
  const [placed, placeAction, placing] = useActionState<OrderState, FormData>(place, { ok: false });
  const [otp, otpAction, sendingOtp] = useActionState<OrderOtpState, FormData>(sendOtp ?? noop, { ok: false });
  const [sent, setSent] = useState<OrderOtpState | null>(null);
  if (otp.ok && otp !== sent) setSent(otp);
  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setValues((v) => {
      const next = { ...v, [k]: e.target.value };
      if (k === "date" && next.time === "now" && next.date !== today) next.time = "16:00";
      return next;
    });
  const errors = { ...otp.errors, ...placed.errors };
  const total = service.price + service.delivery_fee;

  if (!service.accepts_cash && !online) {
    return <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">هذه الخدمة تقبل الدفع الإلكتروني فقط، وهو متاح قريباً</p>;
  }
  const ready = mode === "booking" || !!sent;
  return (
    <form className="space-y-4" noValidate aria-label={`طلب ${service.name}`}>
      <input type="hidden" name="service_id" value={service.service_id} />
      <div className="grid grid-cols-2 gap-3">
        <Field inputOwnsError id="o-date" label="التاريخ" error={errors.date}>
          <Input id="o-date" name="date" type="date" dir="ltr" min={dateMin} max={dateMax} value={values.date} onChange={set("date")} error={errors.date} />
        </Field>
        <Field id="o-time" label="الوقت" error={errors.time}>
          <select id="o-time" name="time" value={values.time} onChange={set("time")} dir="ltr"
            className="h-11 w-full rounded-control border border-line bg-white px-3 text-sm text-ink">
            {values.date === today && <option value="now">الآن</option>}
            {SLOTS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">طريقة الدفع</legend>
        <div className="grid gap-2">
          {service.accepts_cash && (
            <label className={cn("flex items-center gap-2 rounded-control border px-3 py-2.5 text-sm",
              method === "cash" ? "border-jolt bg-jolt-50" : "border-line")}>
              <input type="radio" name="method" value="cash" checked={method === "cash"} onChange={() => setMethod("cash")}
                className="size-4 accent-[var(--color-jolt)]" />
              <Banknote className="size-4 text-jolt" aria-hidden /> نقداً للمزود عند الوصول
            </label>
          )}
          {service.accepts_online && (online ? (
            <label className={cn("flex items-center gap-2 rounded-control border px-3 py-2.5 text-sm",
              method === "online" ? "border-jolt bg-jolt-50" : "border-line")}>
              <input type="radio" name="method" value="online" checked={method === "online"} onChange={() => setMethod("online")}
                className="size-4 accent-[var(--color-jolt)]" />
              <CreditCard className="size-4 text-jolt" aria-hidden /> دفع إلكتروني الآن (مدى، بطاقة، Apple Pay)
            </label>
          ) : (
            <label className="flex items-center gap-2 rounded-control border border-line px-3 py-2.5 text-sm text-muted">
              <input type="radio" name="method" value="online" disabled className="size-4" />
              <CreditCard className="size-4" aria-hidden /> دفع إلكتروني <span className="text-xs">(قريباً)</span>
            </label>
          ))}
        </div>
        {errors.method && <FieldError>{errors.method}</FieldError>}
      </fieldset>

      {mode === "qr" && (
        <>
          <Field inputOwnsError id="o-name" label="الاسم" error={errors.name}>
            <Input id="o-name" name="name" autoComplete="name" value={values.name} onChange={set("name")} error={errors.name} />
          </Field>
          <Field inputOwnsError id="o-email" label="البريد الإلكتروني" error={errors.email} hint="يصلك عليه رمز التحقق وتحديثات طلبك">
            <Input id="o-email" name="email" type="email" inputMode="email" dir="ltr" autoComplete="email" placeholder="name@example.com" className="text-end"
              value={values.email} onChange={set("email")} error={errors.email} />
          </Field>
          <Field inputOwnsError id="o-phone" label="رقم الجوال" error={errors.phone} hint="للتواصل فقط">
            <Input id="o-phone" name="phone" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" placeholder="05XXXXXXXX" className="text-end"
              value={values.phone} onChange={set("phone")} error={errors.phone} />
          </Field>
        </>
      )}
      <Field id="o-notes" label="ملاحظات للمزود (اختياري)" error={errors.notes}>
        <Textarea id="o-notes" name="notes" rows={2} maxLength={300} value={values.notes} onChange={set("notes")} />
      </Field>

      <dl className="space-y-1 rounded-control bg-canvas px-3 py-2 text-sm">
        <div className="flex justify-between"><dt className="text-muted">الخدمة</dt><dd className="text-ink">{formatSAR(service.price)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">التوصيل</dt><dd className="text-ink">{formatSAR(service.delivery_fee)}</dd></div>
        <div className="flex justify-between border-t border-line/70 pt-1 font-bold"><dt className="text-ink">الإجمالي</dt><dd className="text-ink">{formatSAR(total)}</dd></div>
      </dl>

      {mode === "qr" && sent && (
        <Field inputOwnsError id="o-otp" label="رمز التحقق" error={errors.otp} hint={`أرسلنا رمزاً من 6 أرقام إلى بريدك ${sent.sentTo}`}>
          <Input id="o-otp" name="otp" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6}
            className="text-center tracking-[0.4em]" value={values.otp} onChange={set("otp")} error={errors.otp} />
        </Field>
      )}
      <p className="flex items-start gap-2 rounded-control bg-jolt-50 px-3 py-2 text-xs text-ink">
        <Info className="mt-0.5 size-4 shrink-0 text-jolt" aria-hidden />
        {method === "online"
          ? "تدفع الآن في صفحة ميسّر الآمنة، ثم يصل طلبك للمزود وله 15 دقيقة للقبول. إن اعتذر أو لم يرد يُعاد المبلغ كاملاً."
          : "يصل طلبك للمزود فوراً، وله 15 دقيقة للقبول أو الاعتذار."}
      </p>
      {ready ? (
        <Button type="submit" formAction={placeAction} loading={placing} className="w-full">{method === "online" ? "متابعة للدفع" : "أرسل الطلب"}</Button>
      ) : (
        <Button type="submit" formAction={otpAction} loading={sendingOtp} className="w-full">أرسل رمز التحقق</Button>
      )}
      {mode === "qr" && sent && (
        <button type="submit" formAction={otpAction} disabled={sendingOtp} className="w-full text-center text-sm font-semibold text-jolt disabled:text-muted">
          إعادة إرسال الرمز
        </button>
      )}
      {(placed.message || otp.message) && (
        <p role="alert" className={cn("rounded-control bg-red-50 px-3 py-2 text-sm text-red-700")}>{placed.message ?? otp.message}</p>
      )}
    </form>
  );
}

// `Input` renders its own error (with aria-describedby); `inputOwnsError` stops it showing twice.
function Field({ id, label, error, hint, inputOwnsError, children }: { id: string; label: string; error?: string; hint?: string; inputOwnsError?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (inputOwnsError ? null : <FieldError>{error}</FieldError>) : hint ? <p className="mt-1.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
