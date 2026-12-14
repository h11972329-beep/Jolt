import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { InquiryRow, InquirySide } from "@/lib/partners/inquiries";

const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

export function InquiryList({ rows, side }: { rows: InquiryRow[]; side: InquirySide }) {
  if (rows.length === 0) {
    return <EmptyState icon={MessagesSquare} title="لا توجد استفسارات"
      description={side === "owner" ? "اسأل المورد من صفحة أي منتج في أسعار شركاء Jolt." : "ستصلك استفسارات أصحاب الشاليهات هنا."} />;
  }
  const base = side === "owner" ? "/owner/partners/inquiries" : "/supplier/inbox";
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-white">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`${base}/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-ink/[0.02]">
            {r.unread && <span className="size-2 shrink-0 rounded-full bg-jolt" aria-label="غير مقروءة" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-ink">{r.productName}</span>
              <span className="block text-xs text-muted">{r.counterpart} · {r.city} · <time dateTime={r.lastAt}>{time.format(new Date(r.lastAt))}</time></span>
            </span>
            {r.status === "closed" ? <Badge>مغلقة</Badge> : side === "supplier" && r.waiting ? <Badge tone="amber">بانتظار ردك</Badge> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
