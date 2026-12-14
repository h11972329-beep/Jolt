import Link from "next/link";
import { Eye, MessageSquareReply, MessagesSquare } from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";

/** Views and inquiries, joined to the supplier home in phase 2 (they are real counts, never placeholders). */
export function EngagementStats({ views, open, waiting }: { views: number; open: number; waiting: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="المشاهدات (30 يوماً)" value={String(views)} icon={Eye} />
      <Link href="/supplier/inbox" className="block"><StatCard label="استفسارات مفتوحة" value={String(open)} icon={MessagesSquare} /></Link>
      <Link href="/supplier/inbox?f=waiting" className="block" aria-label={`بانتظار ردك: ${waiting}`}>
        <StatCard label="بانتظار ردك" value={String(waiting)} icon={MessageSquareReply} />
      </Link>
    </div>
  );
}
