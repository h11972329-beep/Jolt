"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toaster";
import type { FlagKey } from "@/lib/flags";
import type { AdminAction } from "@/components/admin/action-dialog";

export type AdminFlagRow = { key: FlagKey; enabled: boolean; updatedAt: string; updatedBy: string | null };

/** What each launch switch (spec §10) does, in the admin's words. */
export const FLAG_COPY: Record<FlagKey, { title: string; effect: string }> = {
  public_marketing: { title: "الاشتراك العام", effect: "عند الإغلاق تعرض الصفحة الرئيسية «قريباً + سجّل اهتمامك» بدل الاشتراك العام." },
  owner_signup: { title: "تسجيل المالكين", effect: "يسمح لأصحاب الشاليهات بإنشاء حسابات جديدة." },
  stay_bookings: { title: "حجوزات الإقامة", effect: "استقبال حجوزات الإقامة من العامة (لكل شاليه مفتاحه أيضاً)." },
  online_payments: { title: "الدفع الإلكتروني", effect: "الدفع بالبطاقة عبر البوابة؛ عند الإغلاق يُستخدم التحويل البنكي." },
  services_marketplace: { title: "الخدمات الإضافية", effect: "عرض الخدمات الإضافية وطلبها من الضيوف." },
  provider_signup: { title: "تسجيل مقدمي الخدمات", effect: "يسمح لمقدمي الخدمات الإضافية بإنشاء حسابات جديدة." },
  supplier_signup: { title: "تسجيل الموردين (شركاء Jolt)", effect: "يسمح للمصانع والشركات بإنشاء متاجر في أسعار شركاء Jolt." },
  supplier_product_prereview: { title: "مراجعة منتجات الموردين قبل النشر", effect: "عند التفعيل تنتظر منتجات الموردين اعتماد Jolt قبل ظهورها؛ عند الإغلاق تُنشر فوراً ويمكن إيقافها لاحقاً." },
};
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** The launch switches; each change is confirmed first. */
export function FlagsList({ rows, setFlag }: { rows: AdminFlagRow[]; setFlag: AdminAction }) {
  const [state, setState] = useState(() => Object.fromEntries(rows.map((r) => [r.key, r.enabled])) as Record<FlagKey, boolean>);
  const [asking, setAsking] = useState<{ key: FlagKey; next: boolean } | null>(null);
  const [pending, start] = useTransition();
  const submit = () => asking && start(async () => {
    const fd = new FormData(); fd.set("key", asking.key); fd.set("enabled", String(asking.next));
    const r = await setFlag({ ok: false, message: "", at: 0 }, fd);
    if (r.ok) { setState((s) => ({ ...s, [asking.key]: asking.next })); toast.success(r.message); setAsking(null); }
    else toast.error(r.message);
  });
  return (
    <>
      <ul className="divide-y divide-line/70">
        {rows.map((r) => (
          <li key={r.key} className="flex items-start justify-between gap-4 py-4">
            <div className="min-w-0 space-y-1">
              <p className="font-semibold text-ink">{FLAG_COPY[r.key].title}</p>
              <p className="text-sm text-muted">{FLAG_COPY[r.key].effect}</p>
              <p className="text-xs text-muted">آخر تغيير: {r.updatedBy ?? "النظام"} · {time.format(new Date(r.updatedAt))}</p>
            </div>
            <Switch checked={state[r.key]} label={FLAG_COPY[r.key].title} disabled={pending}
              onChange={(next) => setAsking({ key: r.key, next })} />
          </li>
        ))}
      </ul>
      <Dialog open={!!asking} onOpenChange={(o) => { if (!o) setAsking(null); }}>
        <DialogContent>
          {asking && <>
            <DialogTitle>{asking.next ? "تشغيل" : "إيقاف"} «{FLAG_COPY[asking.key].title}»؟</DialogTitle>
            <DialogDescription>{FLAG_COPY[asking.key].effect} يظهر الأثر في الموقع فوراً.</DialogDescription>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAsking(null)}>إلغاء</Button>
              <Button type="button" loading={pending} onClick={submit}>تأكيد التغيير</Button>
            </div>
          </>}
        </DialogContent>
      </Dialog>
    </>
  );
}
