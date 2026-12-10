"use client";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ActionDialog, type AdminAction } from "@/components/admin/action-dialog";
import { COMPLAINT_STATUS } from "@/components/support/complaints-list";

export type AdminComplaintRow = {
  id: string; subject: string; body: string; status: "open" | "in_progress" | "resolved" | "closed"; resolution: string | null;
  reporterKind: "guest" | "owner" | "provider" | "user"; reporterName: string | null; reporterPhone: string | null;
  bookingRef: string | null; orderRef: string | null; propertyName: string | null; assignedName: string | null; createdAt: string;
};
export type AdminInquiryRow = { id: string; name: string; phone: string | null; email: string | null; message: string; status: "new" | "contacted" | "closed"; createdAt: string };

const KIND: Record<AdminComplaintRow["reporterKind"], { label: string; tone: BadgeTone }> = {
  guest: { label: "ضيف", tone: "blue" }, owner: { label: "مالك", tone: "gold" }, provider: { label: "مورد", tone: "green" }, user: { label: "مستخدم", tone: "gray" },
};
const INQ: Record<AdminInquiryRow["status"], string> = { new: "جديد", contacted: "تم التواصل", closed: "مغلق" };
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** Complaints: take one, move it along, resolve it with a reply the reporter receives, or close it. */
export function ComplaintsQueue({ rows, update }: { rows: AdminComplaintRow[]; update: AdminAction }) {
  if (!rows.length) return <p className="py-4 text-sm text-muted">لا شكاوى في هذا القسم.</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((c) => {
        const live = c.status === "open" || c.status === "in_progress";
        return (
          <li key={c.id} className="space-y-2 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={KIND[c.reporterKind].tone}>{KIND[c.reporterKind].label}</Badge>
              <p className="font-semibold text-ink">{c.subject}</p>
              <Badge tone={COMPLAINT_STATUS[c.status].tone}>{COMPLAINT_STATUS[c.status].label}</Badge>
            </div>
            <p className="text-xs text-muted">
              {c.reporterName ?? "—"}{c.reporterPhone && <> · <span dir="ltr">{c.reporterPhone}</span></>}
              {c.propertyName && <> · {c.propertyName}</>}
              {c.bookingRef && <> · حجز <span dir="ltr" className="font-mono">{c.bookingRef}</span></>}
              {c.orderRef && <> · طلب <span dir="ltr" className="font-mono">{c.orderRef}</span></>}
              {" · "}{time.format(new Date(c.createdAt))}{c.assignedName && <> · يتابعها {c.assignedName}</>}
            </p>
            <p className="whitespace-pre-line text-sm text-ink">{c.body}</p>
            {c.resolution && <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">الرد: {c.resolution}</p>}
            {live && (
              <div className="flex flex-wrap gap-2">
                <ActionDialog label="تولّيت" title="تتولى هذه الشكوى؟" description="تنتقل إلى «قيد المعالجة» باسمك."
                  fields={{ id: c.id, status: "in_progress", take: "true" }} action={update} variant="outline" />
                <ActionDialog label="حل الشكوى" title="حل الشكوى" description="يصل الرد لصاحب الشكوى." confirm="حل الشكوى"
                  fields={{ id: c.id, status: "resolved", take: "false" }} action={update} note={{ label: "الرد على الشكوى", name: "resolution", required: true, min: 3, max: 2000 }} />
                <ActionDialog label="إغلاق" title="إغلاق الشكوى دون رد؟" fields={{ id: c.id, status: "closed", take: "false" }} action={update} variant="danger" />
              </div>
            )}
            {!live && (
              <ActionDialog label="إعادة فتح" title="إعادة فتح الشكوى؟" fields={{ id: c.id, status: "open", take: "false" }} action={update} variant="outline" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Messages from the contact page, newest first, with their follow-up state. */
export function InquiriesList({ rows, update }: { rows: AdminInquiryRow[]; update: AdminAction }) {
  if (!rows.length) return <p className="py-4 text-sm text-muted">لا رسائل.</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((q) => (
        <li key={q.id} className="space-y-2 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-ink">{q.name}</p>
            <Badge tone={q.status === "new" ? "amber" : "gray"}>{INQ[q.status]}</Badge>
          </div>
          <p className="text-xs text-muted">
            {q.phone && <span dir="ltr">{q.phone}</span>}{q.phone && q.email && " · "}{q.email && <span dir="ltr">{q.email}</span>} · {time.format(new Date(q.createdAt))}
          </p>
          <p className="whitespace-pre-line text-sm text-ink">{q.message}</p>
          <div className="flex flex-wrap gap-2">
            {(["contacted", "closed"] as const).filter((s) => s !== q.status).map((s) => (
              <ActionDialog key={s} label={INQ[s]} title={`تحويل الرسالة إلى «${INQ[s]}»؟`} fields={{ id: q.id, status: s }} action={update} variant="outline" />
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
