import Link from "next/link";
import { AlertTriangle, CheckCircle2, Circle, Clock, ShieldOff, Store } from "lucide-react";
import type { ChecklistItem, SupplierStatus } from "@/lib/supplier/steps";

const CARD: Record<SupplierStatus, { title: string; body: string; tone: string; icon: typeof Store }> = {
  draft: { title: "أكمل بيانات متجرك", body: "أكمل البيانات والمدن والشروط ثم أرسل متجرك للمراجعة.", tone: "bg-jolt-50 text-ink", icon: Store },
  pending_review: { title: "متجرك قيد المراجعة", body: "سيراجع فريق Jolt بياناتك ونبلغك فور اعتماد متجرك. يمكنك تجهيز منتجاتك الآن.", tone: "bg-amber-50 text-amber-900", icon: Clock },
  returned: { title: "أعاد فريق Jolt متجرك للتعديل", body: "عدّل ما يلزم ثم أعد الإرسال.", tone: "bg-amber-50 text-amber-900", icon: AlertTriangle },
  approved: { title: "متجرك معتمد", body: "يمكنك نشر منتجاتك لأصحاب الشاليهات المشتركين.", tone: "bg-success-50 text-success", icon: CheckCircle2 },
  suspended: { title: "متجرك موقوف", body: "منتجاتك لا تظهر حالياً. تواصل مع دعم Jolt لمعرفة التفاصيل.", tone: "bg-red-50 text-red-800", icon: ShieldOff },
};

export function StoreState({ status, note }: { status: SupplierStatus; note: string | null }) {
  const c = CARD[status];
  const Icon = c.icon;
  return (
    <div role="status" className={`rounded-card px-5 py-4 ${c.tone}`}>
      <p className="flex items-center gap-2 font-semibold"><Icon className="size-5 shrink-0" aria-hidden /> {c.title}</p>
      <p className="mt-1 text-sm">{c.body}</p>
      {note && (status === "returned" || status === "suspended") && <p className="mt-2 rounded-control bg-white/70 px-3 py-2 text-sm">{note}</p>}
    </div>
  );
}

export function SetupChecklist({ items }: { items: ChecklistItem[] }) {
  const done = items.filter((i) => i.done).length;
  return (
    <section aria-labelledby="checklist-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="checklist-h" className="text-lg font-bold text-ink">خطوات تجهيز متجرك</h2>
      <p className="mt-1 text-sm text-muted">{`${done} من ${items.length} مكتملة`}</p>
      <ol className="mt-4 space-y-2">
        {items.map((i) => (
          <li key={i.label}>
            <Link href={i.href} className="flex items-center gap-3 rounded-control px-2 py-2 text-sm hover:bg-canvas">
              {i.done ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : <Circle className="size-5 text-muted" aria-hidden />}
              <span className={i.done ? "text-muted line-through" : "font-medium text-ink"}>{i.label}</span>
              <span className="sr-only">{i.done ? "(مكتملة)" : "(غير مكتملة)"}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
