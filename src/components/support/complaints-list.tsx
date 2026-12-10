import { Badge, type BadgeTone } from "@/components/ui/badge";

export type ComplaintRow = { id: string; subject: string; status: "open" | "in_progress" | "resolved" | "closed"; resolution: string | null; createdAt: string };

export const COMPLAINT_STATUS: Record<ComplaintRow["status"], { label: string; tone: BadgeTone }> = {
  open: { label: "مفتوحة", tone: "amber" }, in_progress: { label: "قيد المعالجة", tone: "blue" },
  resolved: { label: "محلولة", tone: "green" }, closed: { label: "مغلقة", tone: "gray" },
};
const date = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" });

/** The reporter's own complaints with their status and Jolt's reply. */
export function ComplaintsList({ rows }: { rows: ComplaintRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((c) => (
        <li key={c.id} className="space-y-1 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-ink">{c.subject}</p>
            <Badge tone={COMPLAINT_STATUS[c.status]?.tone ?? "gray"}>{COMPLAINT_STATUS[c.status]?.label ?? c.status}</Badge>
          </div>
          <p className="text-xs text-muted">{date.format(new Date(c.createdAt))}</p>
          {c.resolution && <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">{c.resolution}</p>}
        </li>
      ))}
    </ul>
  );
}
