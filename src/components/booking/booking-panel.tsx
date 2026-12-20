"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PublicCalendar, type Picked, type PublicDay } from "@/components/booking/public-calendar";
import { quoteStay, sendOtpAction, submitRequestAction, type OtpState, type QuoteResult, type RequestState } from "@/app/c/[slug]/actions";
import type { PublicPeriod } from "@/lib/booking/public.server";
import { formatClock, formatStayRange, nightsLabel } from "@/lib/booking/stay";
import { formatDateAr } from "@/lib/dates";
import { formatSAR } from "@/lib/money";
import { cn } from "@/lib/cn";
import { METHOD_LABEL, depositOf, type PayMethod } from "@/lib/payments/deposit";

export type PanelProps = {
  propertyId: string; mode: "live" | "preview"; unit: "night" | "period"; maxGuests: number; periods: PublicPeriod[];
  ym: string; grid: (string | null)[][]; days: Record<string, PublicDay>; prevHref: string | null; nextHref: string | null;
  /** Online payment is available (paymentsAvailable): the request is paid at once on Moyasar's page. */
  payOnline?: boolean;
  /** Paid by bank transfer to Jolt (no gateway configured): the guest transfers and uploads the receipt. */
  bankTransfer?: boolean;
  bookingMode?: "instant" | "request";
  /** The methods this chalet offers the guest (platform first when on). Absent: the older single-method panel. */
  methods?: PayMethod[];
  depositPercent?: number;
};

const card = "rounded-card border border-line/70 bg-white p-4 shadow-soft sm:p-5";
const RESEND_AFTER = 60;

/** Dates or period → server price → guest details → phone code → booking request. */
export function BookingPanel(props: PanelProps) {
  const { propertyId, mode, unit, periods } = props;
  const [picked, setPicked] = useState<Picked>({ checkIn: null, checkOut: null });
  const [periodId, setPeriodId] = useState<string | null>(periods[0]?.id ?? null);
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [quoting, startQuote] = useTransition();
  const [guest, setGuest] = useState({ name: "", email: "", phone: "", guests: "", notes: "", otp: "" });
  const [otp, otpAction, sendingOtp] = useActionState<OtpState, FormData>(sendOtpAction.bind(null, propertyId), { ok: false });
  const [req, reqAction, sending] = useActionState<RequestState, FormData>(submitRequestAction.bind(null, propertyId), { ok: false });
  // The last code that did go out: a later failed resend shows its message but keeps the code field.
  const [sent, setSent] = useState<OtpState | null>(null);
  const [method, setMethod] = useState<PayMethod | null>(props.methods?.[0] ?? null);
  const payOnline = method ? method === "platform" : props.payOnline;
  if (otp.ok && otp !== sent) setSent(otp);

  const ready = unit === "period" ? !!picked.checkIn && !!periodId : !!picked.checkIn && !!picked.checkOut;
  function ask(next: Picked, nextPeriod: string | null) {
    setQuote(null);
    const complete = unit === "period" ? !!next.checkIn && !!nextPeriod : !!next.checkIn && !!next.checkOut;
    if (!complete) return;
    startQuote(async () => {
      setQuote(await quoteStay(propertyId, { checkIn: next.checkIn!, checkOut: unit === "period" ? null : next.checkOut, periodId: unit === "period" ? nextPeriod : null }));
    });
  }
  const onSelect = (p: Picked) => { setPicked(p); ask(p, periodId); };
  const onPeriod = (id: string) => { setPeriodId(id); ask(picked, id); };
  const set = (k: keyof typeof guest) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setGuest((g) => ({ ...g, [k]: e.target.value }));
  const errors = { ...otp.errors, ...req.errors };

  return (
    <div className="space-y-4">
      <PublicCalendar ym={props.ym} grid={props.grid} days={props.days} unit={unit} value={picked} onSelect={onSelect}
        prevHref={props.prevHref} nextHref={props.nextHref} />

      {unit === "period" && periods.length > 0 && (
        <fieldset className={card}>
          <legend className="sr-only">الفترة</legend>
          <p className="font-bold text-ink">اختر الفترة</p>
          <div className="mt-3 space-y-2">
            {periods.map((p) => (
              <label key={p.id} className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-control border px-3 py-2.5 text-sm",
                periodId === p.id ? "border-jolt bg-jolt-50" : "border-line")}>
                <span className="flex items-center gap-2">
                  <input type="radio" name="period_choice" checked={periodId === p.id} onChange={() => onPeriod(p.id)} className="size-4 accent-[var(--color-jolt)]" />
                  <span className="font-semibold text-ink">{p.name}</span>
                  <span className="text-muted">{formatClock(p.start)} – {formatClock(p.end)}</span>
                </span>
                <span className="font-semibold text-ink">{formatSAR(p.price)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {ready && (
        <section className={card} aria-live="polite" aria-labelledby="sum-h">
          <h2 id="sum-h" className="font-bold text-ink">ملخص الحجز</h2>
          <p className="mt-1 text-sm text-muted">
            {unit === "period" ? `${formatDateAr(picked.checkIn!)} · ${periods.find((p) => p.id === periodId)?.name ?? ""}` : formatStayRange(picked.checkIn!, picked.checkOut!)}
          </p>
          {quoting && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" aria-hidden /> جارٍ حساب السعر</p>}
          {quote?.ok && (
            <dl className="mt-3 flex items-baseline justify-between border-t border-line/70 pt-3">
              <dt className="text-sm text-ink">{unit === "period" ? "الفترة" : nightsLabel(quote.nights)}</dt>
              <dd className="text-xl font-bold text-ink">{formatSAR(quote.subtotal)}</dd>
            </dl>
          )}
          {quote && !quote.ok && <p role="alert" className="mt-3 rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{quote.message}</p>}
        </section>
      )}

      {mode === "preview" ? (
        <p className={cn(card, "flex items-start gap-2 text-sm text-ink")}>
          <Info className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden /> الحجز غير مفعّل بعد — هذه معاينة
        </p>
      ) : quote?.ok ? (
        <form className={cn(card, "space-y-4")} noValidate aria-labelledby="guest-h">
          <h2 id="guest-h" className="font-bold text-ink">بياناتك</h2>
          <input type="hidden" name="unit" value={unit} />
          <input type="hidden" name="check_in" value={picked.checkIn ?? ""} />
          <input type="hidden" name="check_out" value={picked.checkOut ?? ""} />
          <input type="hidden" name="period_id" value={periodId ?? ""} />
          <Field inputOwnsError id="g-name" label="الاسم" error={errors.name}>
            <Input id="g-name" name="name" autoComplete="name" value={guest.name} onChange={set("name")} error={errors.name} />
          </Field>
          <Field inputOwnsError id="g-email" label="البريد الإلكتروني" error={errors.email} hint="يصلك عليه رمز التحقق وتحديثات حجزك">
            <Input id="g-email" name="email" type="email" inputMode="email" dir="ltr" autoComplete="email" placeholder="name@example.com"
              className="text-end" value={guest.email} onChange={set("email")} error={errors.email} />
          </Field>
          <Field inputOwnsError id="g-phone" label="رقم الجوال" error={errors.phone} hint="للتواصل فقط">
            <Input id="g-phone" name="phone" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" placeholder="05XXXXXXXX"
              className="text-end" value={guest.phone} onChange={set("phone")} error={errors.phone} />
          </Field>
          <Field inputOwnsError id="g-guests" label={`عدد الضيوف (حتى ${props.maxGuests})`} error={errors.guests}>
            <Input id="g-guests" name="guests" inputMode="numeric" dir="ltr" className="text-end" value={guest.guests} onChange={set("guests")} error={errors.guests} />
          </Field>
          <Field id="g-notes" label="ملاحظات (اختياري)" error={errors.notes}>
            <Textarea id="g-notes" name="notes" rows={2} maxLength={500} value={guest.notes} onChange={set("notes")} />
          </Field>

          {sent ? (
            <>
              <Field inputOwnsError id="g-otp" label="رمز التحقق" error={errors.otp} hint={`أرسلنا رمزاً من 6 أرقام إلى بريدك ${sent.sentTo}`}>
                <Input id="g-otp" name="otp" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6}
                  className="text-center tracking-[0.4em]" value={guest.otp} onChange={set("otp")} error={errors.otp} />
              </Field>
              {props.methods && props.methods.length > 0 && (
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold text-ink">طريقة الدفع</legend>
                  <input type="hidden" name="pay_method" value={method ?? ""} />
                  <div className="space-y-2">
                    {props.methods.map((m) => (
                      <label key={m} className="flex cursor-pointer items-center gap-2 rounded-control border border-line px-3 py-2 text-sm has-[:checked]:border-jolt has-[:checked]:bg-jolt-50">
                        <input type="radio" name="pay_method_choice" value={m} checked={method === m} onChange={() => setMethod(m)} />
                        {METHOD_LABEL[m]}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <p className="flex items-start gap-2 rounded-control bg-jolt-50 px-3 py-2 text-xs text-ink">
                <Info className="mt-0.5 size-4 shrink-0 text-jolt" aria-hidden />
                {method === "transfer" && quote?.ok
                  ? `بعد إرسال الطلب تظهر لك بيانات حساب المالك: حوّل مبلغ الحجز كاملاً ${formatSAR(quote.subtotal)} وارفع صورة الإيصال في نفس الصفحة خلال ساعتين، فيتأكد حجزك تلقائياً.`
                  : method === "deposit" && quote?.ok
                  ? `بعد إرسال الطلب تظهر لك بيانات حساب المالك: حوّل عربوناً قدره ${formatSAR(depositOf(quote.subtotal, props.depositPercent ?? 30))} وارفع صورة الإيصال خلال ساعتين، فيتأكد حجزك تلقائياً. الباقي يُدفع عند الوصول.`
                  : method === "cash"
                  ? "هذا طلب حجز: يصلك رد المالك خلال 24 ساعة، والمبلغ يُدفع للمالك عند الوصول."
                  : !payOnline
                  ? "هذا طلب حجز: يصلك رد المالك خلال 24 ساعة، والدفع يتم بالاتفاق معه."
                  : props.bankTransfer
                    ? "تحوّل المبلغ إلى حساب Jolt البنكي وترفع الإيصال خلال 10 دقائق، ثم يؤكد المالك حجزك."
                    : props.bookingMode === "instant"
                    ? "تدفع الآن في صفحة ميسّر الآمنة، ونحجز لك التواريخ 15 دقيقة. يتأكد حجزك فور الدفع."
                    : "تدفع الآن في صفحة ميسّر الآمنة، ونحجز لك التواريخ 15 دقيقة. بعد الدفع يصل طلبك للمالك ويرد خلال 24 ساعة، وإن اعتذر يُعاد المبلغ كاملاً."}
              </p>
              <Button type="submit" formAction={reqAction} loading={sending} className="w-full">{payOnline ? "متابعة للدفع" : "أرسل طلب الحجز"}</Button>
              <Resend sentAt={sent.sentAt ?? 0} formAction={otpAction} pending={sendingOtp} />
            </>
          ) : (
            <Button type="submit" formAction={otpAction} loading={sendingOtp} className="w-full">أرسل رمز التحقق</Button>
          )}
          {(req.message || otp.message) && (
            <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{req.message ?? otp.message}</p>
          )}
        </form>
      ) : null}
    </div>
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

function Resend({ sentAt, formAction, pending }: { sentAt: number; formAction: (fd: FormData) => void; pending: boolean }) {
  const [now, setNow] = useState(sentAt);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, RESEND_AFTER - Math.floor((now - sentAt) / 1000));
  return (
    <button type="submit" formAction={formAction} disabled={left > 0 || pending}
      className="w-full text-center text-sm font-semibold text-jolt disabled:text-muted">
      {left > 0 ? `إعادة إرسال الرمز بعد ${left} ث` : "إعادة إرسال الرمز"}
    </button>
  );
}
