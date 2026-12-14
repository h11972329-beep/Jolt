"use client";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FieldError } from "@/components/ui/input";
import { SelectField, StepFooter, TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import { toast } from "@/components/ui/toaster";
import { formatSAR } from "@/lib/money";
import { OFFER_KINDS, OFFER_LABEL, type OfferKind } from "@/lib/supplier/product-schemas";
import { deleteOffer, toggleOffer } from "@/app/supplier/products/actions";
import type { Offer } from "@/lib/supplier/products.server";
import type { StepState } from "@/app/owner/onboarding/actions";

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(new Date(iso)) : null);

export function offerText(o: Pick<Offer, "kind" | "value" | "valueKind" | "minQty">): string {
  switch (o.kind) {
    case "percent": return `خصم ${o.value}%`;
    case "amount": return `خصم ${formatSAR(o.value ?? 0)}`;
    case "special_price": return `سعر خاص ${formatSAR(o.value ?? 0)}`;
    case "quantity": return `عند شراء ${o.minQty} فأكثر: خصم ${o.valueKind === "amount" ? formatSAR(o.value ?? 0) : `${o.value}%`} للقطعة`;
    default: return OFFER_LABEL[o.kind];
  }
}

/** The product's offers and a form to add one. Only real, dated offers show on the badge. */
export function ProductOffers({ productId, offers, action, installation }: {
  productId: string; offers: Offer[]; installation: boolean; action: (prev: StepState, fd: FormData) => Promise<StepState>;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const [kind, setKind] = useState<OfferKind>("percent");
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  const e = state.errors ?? {};
  const act = (fn: () => Promise<{ ok: boolean; message?: string; errors?: { form?: string } }>) => start(async () => {
    const r = await fn();
    setError(r.ok ? undefined : r.errors?.form);
    if (r.ok && r.message) toast.success(r.message);
    router.refresh();
  });
  const [now] = useState(() => Date.now());
  return (
    <div className="space-y-5">
      {offers.length === 0 ? <p className="text-sm text-muted">لا عروض بعد.</p> : (
        <ul className="divide-y divide-line/70 rounded-control border border-line">
          {offers.map((o) => {
            const ended = o.endsAt !== null && new Date(o.endsAt).getTime() < now;
            return (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div className="space-y-0.5">
                  <p className="font-semibold text-ink">{offerText(o)}</p>
                  <p className="text-muted">{[day(o.startsAt) && `من ${day(o.startsAt)}`, o.endsAt ? `إلى ${day(o.endsAt)}` : "بدون تاريخ انتهاء"].filter(Boolean).join(" ")}</p>
                  {o.adminFlag && <p className="text-red-700">{`أوقفه فريق Jolt${o.adminNote ? `: ${o.adminNote}` : ""}`}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {ended ? <Badge tone="gray">منتهٍ</Badge> : o.active && !o.adminFlag ? <Badge tone="green">فعّال</Badge> : <Badge tone="gray">موقوف</Badge>}
                  {!ended && !o.adminFlag && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => act(() => toggleOffer(productId, o.id, !o.active))}>
                      {o.active ? "إيقاف" : "تفعيل"}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" className="text-danger" disabled={busy} aria-label={`حذف ${offerText(o)}`}
                    onClick={() => act(() => deleteOffer(productId, o.id))}><Trash2 aria-hidden /></Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {error && <FieldError>{error}</FieldError>}
      <form action={formAction} className="space-y-4 rounded-control border border-dashed border-line p-4" noValidate>
        <p className="font-semibold text-ink">إضافة عرض</p>
        <div>
          <label htmlFor="f-kind" className="mb-1.5 block text-sm font-medium text-ink">نوع العرض</label>
          <select id="f-kind" name="kind" value={kind} onChange={(ev) => setKind(ev.target.value as OfferKind)} className="h-11 w-full rounded-control border border-line bg-white px-3 text-sm">
            {OFFER_KINDS.filter((k) => k !== "free_installation" || installation).map((k) => <option key={k} value={k}>{OFFER_LABEL[k]}</option>)}
          </select>
          {e.kind && <FieldError>{e.kind}</FieldError>}
        </div>
        {kind === "quantity" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="أقل كمية" name="min_qty" inputMode="numeric" dir="ltr" defaultValue={pick(state.values, "min_qty", null)} error={e.min_qty} />
            <SelectField label="نوع الخصم" name="value_kind" defaultValue={pick(state.values, "value_kind", "percent")}>
              <option value="percent">نسبة</option>
              <option value="amount">مبلغ للقطعة</option>
            </SelectField>
          </div>
        )}
        {kind !== "free_delivery" && kind !== "free_installation" && (
          <TextField label={kind === "percent" || kind === "quantity" ? "القيمة (نسبة أو ريال)" : kind === "special_price" ? "السعر الخاص (ريال)" : "مبلغ الخصم (ريال)"}
            name="value" inputMode="decimal" dir="ltr" defaultValue={pick(state.values, "value", null)} error={e.value} />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="يبدأ (اختياري)" name="starts_at" type="date" dir="ltr" defaultValue={pick(state.values, "starts_at", null)} error={e.starts_at} hint="فارغ = من اليوم." />
          <TextField label="ينتهي" name="ends_at" type="date" dir="ltr" defaultValue={pick(state.values, "ends_at", null)} error={e.ends_at}
            hint={kind === "percent" || kind === "amount" || kind === "special_price" ? "مطلوب لعروض الخصم." : "اختياري."} />
        </div>
        <StepFooter pending={pending} label="إضافة العرض" formError={e.form} />
      </form>
    </div>
  );
}
