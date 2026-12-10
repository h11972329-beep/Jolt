"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toaster";
import { ActionDialog, type ActionState, type AdminAction } from "@/components/admin/action-dialog";

export type AdminPropertyRow = {
  id: string; name: string; slug: string; status: "draft" | "pending_review" | "active" | "suspended"; bookingsEnabled: boolean;
  licenseNumber: string | null; licenseApprovedAt: string | null; ownerName: string | null; ownerPhone: string | null;
  city: string | null; reviewNote: string | null; updatedAt: string;
};

const STATUS: Record<AdminPropertyRow["status"], { label: string; tone: BadgeTone }> = {
  draft: { label: "مسودة", tone: "gray" }, pending_review: { label: "بانتظار المراجعة", tone: "amber" },
  active: { label: "نشط", tone: "green" }, suspended: { label: "موقوف", tone: "red" },
};
const NOTE = { label: "ملاحظة للمالك", required: true, min: 3 };
const date = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" });

function BookingsSwitch({ row, setBookings }: { row: AdminPropertyRow; setBookings: AdminAction }) {
  const [on, setOn] = useState(row.bookingsEnabled);
  const [pending, start] = useTransition();
  const allowed = row.status === "active" && !!row.licenseApprovedAt;
  const change = (next: boolean) => start(async () => {
    const fd = new FormData(); fd.set("id", row.id); fd.set("enabled", String(next));
    const r: ActionState = await setBookings({ ok: false, message: "", at: 0 }, fd);
    if (r.ok) { setOn(next); toast.success(r.message); } else toast.error(r.message);
  });
  return (
    <div className="flex items-center gap-2 text-sm">
      <Switch checked={on && allowed} onChange={change} label="استقبال الحجوزات" disabled={!allowed || pending} />
      <span className="text-ink">استقبال الحجوزات</span>
      {!allowed && <span className="text-xs text-muted">يُفتح بعد اعتماد الترخيص</span>}
    </div>
  );
}

/** Properties for review: approve (licence approved), return or suspend with a note, reinstate, and open bookings. */
export function PropertiesTable({ rows, review, setBookings }: { rows: AdminPropertyRow[]; review: AdminAction; setBookings: AdminAction }) {
  if (!rows.length) return <p className="text-sm text-muted">لا شاليهات في هذا القسم.</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => {
        const f = { id: r.id };
        return (
          <li key={r.id} className="space-y-3 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{r.name}</p>
                <p className="text-xs text-muted">{r.city ?? "—"} · {r.ownerName ?? "—"}{r.ownerPhone && <> · <span dir="ltr">{r.ownerPhone}</span></>} · {date.format(new Date(r.updatedAt))}</p>
              </div>
              <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
            </div>
            <p className="text-sm text-ink">رقم الترخيص: <span dir="ltr" className="font-mono">{r.licenseNumber ?? "—"}</span>
              {r.licenseApprovedAt && <span className="ms-2 text-xs text-emerald-700">معتمد</span>}</p>
            {r.reviewNote && <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">{r.reviewNote}</p>}
            <BookingsSwitch row={r} setBookings={setBookings} />
            <div className="flex flex-wrap items-center gap-2">
              {r.status === "pending_review" && <>
                <ActionDialog label="اعتماد" title="اعتماد الشاليه وترخيصه؟" description={`${r.name} · ترخيص ${r.licenseNumber ?? "—"}`}
                  fields={{ ...f, decision: "approve" }} action={review} />
                <ActionDialog label="إعادة للمالك" title="إعادة الشاليه للمالك ليعدّله؟" description={r.name}
                  fields={{ ...f, decision: "return" }} action={review} note={NOTE} variant="outline" />
              </>}
              {r.status === "active" && <ActionDialog label="إيقاف" title="إيقاف الشاليه؟" description="يُغلق استقبال الحجوزات، والحجوزات المؤكدة تبقى سارية."
                fields={{ ...f, decision: "suspend" }} action={review} note={NOTE} variant="danger" />}
              {r.status === "suspended" && <ActionDialog label="إعادة تفعيل" title="إعادة تفعيل الشاليه؟" description="استقبال الحجوزات يبقى مغلقاً حتى تفتحه."
                fields={{ ...f, decision: "reinstate" }} action={review} />}
              <Link href={`/c/${r.slug}`} target="_blank" className="inline-flex items-center gap-1 text-sm font-semibold text-jolt hover:underline">
                معاينة <ExternalLink className="size-3.5" aria-hidden />
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
