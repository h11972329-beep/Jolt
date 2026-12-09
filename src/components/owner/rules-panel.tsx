"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { TextField, pick, useSavedToast } from "@/components/onboarding/fields";
import { formatSAR } from "@/lib/money";
import { formatDayMonth } from "@/lib/calendar/format";
import { addDateRule, addSeason, deleteRule, setMinNights } from "@/app/owner/(manage)/actions";
import type { StepState } from "@/app/owner/onboarding/actions";
import type { DatedRule } from "@/lib/owner/current-property.server";

const card = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
const money = { inputMode: "decimal" as const, dir: "ltr", className: "text-end" };

export function RulesPanel({ propertyId, basePrice, weekendPrice, minNights, bookingUnit, rules, today }: {
  propertyId: string; basePrice: number | null; weekendPrice: number | null; minNights: number;
  bookingUnit: "night" | "period"; rules: DatedRule[]; today: string;
}) {
  const seasons = rules.filter((r) => r.kind === "season");
  const dates = rules.filter((r) => r.kind === "date");
  return (
    <aside className="space-y-4">
      <section className={card} aria-labelledby="base-h">
        <h2 id="base-h" className="font-bold text-ink">الأسعار الأساسية</h2>
        <dl className="mt-3 space-y-1.5 text-sm">
          <div className="flex justify-between"><dt className="text-muted">{bookingUnit === "night" ? "الليلة" : "الليلة الكاملة"}</dt><dd>{basePrice !== null ? formatSAR(basePrice) : "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">الخميس والجمعة</dt><dd>{weekendPrice !== null ? formatSAR(weekendPrice) : "نفس السعر"}</dd></div>
        </dl>
        <Link href={`/owner/property?p=${propertyId}&tab=pricing`} className="mt-3 inline-block text-sm font-semibold text-jolt hover:underline">تعديل الأسعار الأساسية</Link>
      </section>

      <MinNights propertyId={propertyId} value={minNights} />

      <section className={card} aria-labelledby="season-h">
        <h2 id="season-h" className="font-bold text-ink">المواسم</h2>
        <p className="mt-1 text-xs text-muted">سعر لكل ليلة ضمن فترة (مثل الإجازات)، ويتقدم على سعر نهاية الأسبوع.</p>
        <RuleList propertyId={propertyId} rules={seasons} empty="لا مواسم بعد" />
        <SeasonForm propertyId={propertyId} today={today} />
      </section>

      <section className={card} aria-labelledby="date-h">
        <h2 id="date-h" className="font-bold text-ink">أيام بسعر خاص</h2>
        <p className="mt-1 text-xs text-muted">سعر ليوم محدد (مثل يوم العيد)، ويتقدم على كل الأسعار.</p>
        <RuleList propertyId={propertyId} rules={dates} empty="لا أيام خاصة بعد" />
        <DateForm propertyId={propertyId} today={today} />
      </section>
    </aside>
  );
}

function RuleList({ propertyId, rules, empty }: { propertyId: string; rules: DatedRule[]; empty: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!rules.length) return <p className="mt-3 text-sm text-muted">{empty}</p>;
  return (
    <ul className="mt-3 divide-y divide-line/70">
      {rules.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-2 py-2 text-sm">
          <span className="min-w-0">
            <span className="block font-medium text-ink">
              {r.from === r.to ? formatDayMonth(r.from) : `${formatDayMonth(r.from)} – ${formatDayMonth(r.to)}`}
            </span>
            <span className="text-xs text-muted">{formatSAR(r.price)}{r.minNights ? ` · ${r.minNights} ليالٍ كحد أدنى` : ""}</span>
          </span>
          <Button type="button" variant="ghost" size="sm" disabled={pending} aria-label="حذف"
            onClick={() => start(async () => { await deleteRule(propertyId, r.id); router.refresh(); })}>
            <Trash2 aria-hidden className="text-danger" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

function SeasonForm({ propertyId, today }: { propertyId: string; today: string }) {
  const [state, action, pending] = useActionState<StepState, FormData>(addSeason.bind(null, propertyId), { ok: false });
  useSavedToast(state);
  const e = state.ok ? {} : state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} noValidate className="mt-4 space-y-3 border-t border-line/70 pt-4">
      <div className="grid grid-cols-2 gap-2">
        <TextField label="من" id="season-from" name="from" type="date" min={today} defaultValue={pick(v, "from", "")} error={e.from} />
        <TextField label="إلى" id="season-to" name="to" type="date" min={today} defaultValue={pick(v, "to", "")} error={e.to} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <TextField label="سعر الليلة (ر.س)" id="season-price" name="price" {...money} defaultValue={pick(v, "price", "")} error={e.price} />
        <TextField label="أقل ليالٍ (اختياري)" id="season-min-nights" name="min_nights" inputMode="numeric" dir="ltr" className="text-end" defaultValue={pick(v, "min_nights", "")} error={e.min_nights} />
      </div>
      {e.form && <FieldError>{e.form}</FieldError>}
      <Button type="submit" size="sm" variant="outline" loading={pending}>إضافة موسم</Button>
    </form>
  );
}

function DateForm({ propertyId, today }: { propertyId: string; today: string }) {
  const [state, action, pending] = useActionState<StepState, FormData>(addDateRule.bind(null, propertyId), { ok: false });
  useSavedToast(state);
  const e = state.ok ? {} : state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} noValidate className="mt-4 space-y-3 border-t border-line/70 pt-4">
      <div className="grid grid-cols-2 gap-2">
        <TextField label="اليوم" id="date-date" name="date" type="date" min={today} defaultValue={pick(v, "date", "")} error={e.date} />
        <TextField label="السعر (ر.س)" id="date-price" name="price" {...money} defaultValue={pick(v, "price", "")} error={e.price} />
      </div>
      {e.form && <FieldError>{e.form}</FieldError>}
      <Button type="submit" size="sm" variant="outline" loading={pending}>إضافة سعر ليوم محدد</Button>
    </form>
  );
}

function MinNights({ propertyId, value }: { propertyId: string; value: number }) {
  const [state, action, pending] = useActionState<StepState, FormData>(setMinNights.bind(null, propertyId), { ok: false });
  useSavedToast(state);
  const e = state.ok ? {} : state.errors ?? {};
  return (
    <form action={action} noValidate className={`${card} space-y-3`} aria-labelledby="min-h">
      <h2 id="min-h" className="font-bold text-ink">أقل مدة إقامة</h2>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <TextField label="عدد الليالي" id="prop-min-nights" name="min_nights" inputMode="numeric" dir="ltr" className="text-end"
            defaultValue={pick(state.ok ? undefined : state.values, "min_nights", value)} error={e.min_nights ?? e.form} />
        </div>
        <Button type="submit" size="sm" variant="outline" loading={pending}>حفظ</Button>
      </div>
    </form>
  );
}
