import Link from "next/link";
import { CheckCircle2, Eye, Handshake, MessageSquareReply, MessagesSquare, ShoppingBag, Truck, Wallet } from "lucide-react";
import { formatSAR } from "@/lib/money";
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

/** Purchase orders: new (waiting for the supplier or for payment), in progress, completed, and the value of live orders. */
export function OrderStats({ counts }: { counts: { new: number; inProgress: number; completed: number; totalValue: number } }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Link href="/supplier/orders" className="block" aria-label={`طلبات جديدة: ${counts.new}`}>
        <StatCard label="طلبات جديدة" value={String(counts.new)} icon={ShoppingBag} />
      </Link>
      <Link href="/supplier/orders?filter=active" className="block"><StatCard label="قيد التنفيذ" value={String(counts.inProgress)} icon={Truck} /></Link>
      <Link href="/supplier/orders?filter=done" className="block"><StatCard label="مكتملة" value={String(counts.completed)} icon={CheckCircle2} /></Link>
      <StatCard label="قيمة الطلبات" value={formatSAR(counts.totalValue)} icon={Wallet} />
    </div>
  );
}

/** Negotiations: those waiting for the supplier's reply (the first thing to act on) and all open ones. */
export function NegotiationStats({ myTurn, open }: { myTurn: number; open: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Link href="/supplier/negotiations?filter=my_turn" className="block" aria-label={`مفاوضات بانتظار ردّك: ${myTurn}`}>
        <StatCard label="مفاوضات بانتظار ردّك" value={String(myTurn)} icon={Handshake} />
      </Link>
      <Link href="/supplier/negotiations" className="block"><StatCard label="مفاوضات مفتوحة" value={String(open)} icon={Handshake} /></Link>
    </div>
  );
}
