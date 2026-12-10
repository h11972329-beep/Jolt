import { ENTITY_LABEL, type AuditChange } from "@/lib/admin/audit";
import { Badge, type BadgeTone } from "@/components/ui/badge";

export type AuditRow = { id: number; actorName: string | null; action: string; entity: string; entityId: string | null; createdAt: string; changes: AuditChange[] };

const ACTION: Record<string, { label: string; tone: BadgeTone }> = {
  INSERT: { label: "إضافة", tone: "green" }, UPDATE: { label: "تعديل", tone: "amber" }, DELETE: { label: "حذف", tone: "red" },
};
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
const show = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Audit entries, newest first, each with the fields it changed as «before ← after». */
export function AuditList({ rows }: { rows: AuditRow[] }) {
  if (!rows.length) return <p className="py-4 text-sm text-muted">لا عمليات مطابقة.</p>;
  return (
    <ol className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.id} className="space-y-2 py-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={ACTION[r.action]?.tone ?? "gray"}>{ACTION[r.action]?.label ?? r.action}</Badge>
            <span className="font-semibold text-ink">{ENTITY_LABEL[r.entity] ?? r.entity}</span>
            {r.entityId && <span dir="ltr" className="max-w-40 truncate font-mono text-xs text-muted">{r.entityId}</span>}
            <span className="text-muted">·</span>
            <span className="text-ink">{r.actorName ?? "النظام"}</span>
            <span className="ms-auto text-xs text-muted">{time.format(new Date(r.createdAt))}</span>
          </div>
          {r.changes.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted">الحقول المتغيّرة ({r.changes.length})</summary>
              <ul className="mt-2 space-y-1">
                {r.changes.map((c) => (
                  <li key={c.key} className="grid grid-cols-[auto_1fr] gap-2 rounded-control bg-canvas px-2 py-1">
                    <span dir="ltr" className="font-mono text-ink">{c.key}</span>
                    <span className="break-all font-mono text-muted"><bdi dir="ltr">{show(c.from)}</bdi> ← <bdi dir="ltr">{show(c.to)}</bdi></span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}
