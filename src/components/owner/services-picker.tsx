"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Crown, ImageOff, Info, Sparkles } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toaster";
import { formatSAR } from "@/lib/money";
import { formatDuration } from "@/lib/duration";

export type CatalogRow = {
  serviceId: string; categoryId: number; name: string; price: number; deliveryFee: number; travelMinutes: number;
  coverUrl: string | null; enabled: boolean;
};
type Toggle = (propertyId: string, serviceId: string, enabled: boolean) => Promise<{ ok: boolean; message?: string }>;

export function ServicesPicker({ propertyId, premium, marketplaceOn, categories, rows, toggle }: {
  propertyId: string; premium: boolean; marketplaceOn: boolean; categories: { id: number; name: string }[]; rows: CatalogRow[]; toggle: Toggle;
}) {
  const [on, setOn] = useState(() => new Map(rows.map((r) => [r.serviceId, r.enabled])));
  const [seen, setSeen] = useState(rows);
  if (seen !== rows) { setSeen(rows); setOn(new Map(rows.map((r) => [r.serviceId, r.enabled]))); }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();

  const flip = (r: CatalogRow, next: boolean) => start(async () => {
    setOn((m) => new Map(m).set(r.serviceId, next));
    const res = await toggle(propertyId, r.serviceId, next);
    if (!res.ok) {
      setOn((m) => new Map(m).set(r.serviceId, !next));
      setErrors((e) => ({ ...e, [r.serviceId]: res.message ?? "تعذر الحفظ، حاول مرة أخرى" }));
    } else {
      setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== r.serviceId)));
      toast.success(next ? `ستظهر «${r.name}» لضيوفك` : `أُخفيت «${r.name}»`);
    }
  });

  return (
    <div className="space-y-6">
      {!marketplaceOn && (
        <p className="flex items-center gap-2 rounded-control bg-jolt-50 px-4 py-3 text-sm text-ink"><Info className="size-4 shrink-0 text-jolt" aria-hidden />تظهر الخدمات لضيوفك عند تفعيل سوق الخدمات</p>
      )}
      {!premium && (
        <div className="flex items-start gap-3 rounded-card border border-gold/40 bg-amber-50 p-4 text-sm text-ink">
          <Crown className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />
          <div>
            <p className="font-semibold">ربط الخدمات متاح في خطة بريميوم — تزيد دخلك بعمولة على كل طلب</p>
            <Link href="/owner/subscription" className="mt-1 inline-block font-semibold text-jolt hover:underline">فعّل اشتراك Jolt المميز</Link>
            {rows.some((r) => on.get(r.serviceId)) && <p className="mt-1 text-xs text-muted">يمكنك إيقاف الخدمات المفعّلة سابقاً.</p>}
          </div>
        </div>
      )}
      {!rows.length ? <EmptyState icon={Sparkles} title="لا توجد خدمات معتمدة في مدينتك بعد" description="سنضيف الخدمات هنا فور اعتماد مقدمي خدمات يغطون مدينتك." /> : (
        categories.filter((c) => rows.some((r) => r.categoryId === c.id)).map((c) => (
          <section key={c.id} aria-labelledby={`cat-${c.id}`}>
            <h2 id={`cat-${c.id}`} className="mb-3 text-lg font-bold text-ink">{c.name}</h2>
            <ul className="grid gap-4 sm:grid-cols-2">
              {rows.filter((r) => r.categoryId === c.id).map((r) => (
                <li key={r.serviceId} className="flex gap-3 rounded-card border border-line/70 bg-white p-3 shadow-soft">
                  {r.coverUrl
                    // eslint-disable-next-line @next/next/no-img-element -- public storage URL, already resized
                    ? <img src={r.coverUrl} alt="" className="size-20 shrink-0 rounded-control object-cover" loading="lazy" />
                    : <div className="grid size-20 shrink-0 place-items-center rounded-control bg-canvas text-muted"><ImageOff className="size-5" aria-hidden /></div>}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-ink">{r.name}</p>
                      <Switch checked={on.get(r.serviceId) ?? false} label={`عرض ${r.name}`} disabled={busy || (!premium && !on.get(r.serviceId))} onChange={(next) => flip(r, next)} />
                    </div>
                    <p className="text-sm text-ink">{formatSAR(r.price)}<span className="text-muted"> · التوصيل {r.deliveryFee ? formatSAR(r.deliveryFee) : "مجاني"}</span></p>
                    <p className="text-xs text-muted">يصل خلال {formatDuration(r.travelMinutes)}</p>
                    {errors[r.serviceId] && <p role="alert" className="text-sm text-danger">{errors[r.serviceId]}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
