import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { loadAudit, loadAuditActors } from "@/lib/admin/audit.server";
import { ENTITY_LABEL } from "@/lib/admin/audit";
import { AuditList } from "@/components/admin/audit-list";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";

type SP = { entity?: string; actor?: string; from?: string; page?: string };

export default async function AdminAudit({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const page = Math.max(0, Math.min(1000, Number.parseInt(sp.page ?? "0", 10) || 0));
  const [{ rows, hasMore }, actors] = await Promise.all([loadAudit({ entity: sp.entity, actor: sp.actor, from: sp.from, page }), loadAuditActors()]);
  const href = (p: number) => `/admin/audit?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => k !== "page" && v)), page: String(p) })}`;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">سجل العمليات</h1>
      <form className="grid gap-2 sm:grid-cols-4" aria-label="تصفية السجل">
        <select name="entity" defaultValue={sp.entity ?? ""} aria-label="القسم" className={`${fieldClass} h-11`}>
          <option value="">كل الأقسام</option>
          {Object.entries(ENTITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select name="actor" defaultValue={sp.actor ?? ""} aria-label="المنفّذ" className={`${fieldClass} h-11`}>
          <option value="">كل المنفّذين</option>
          <option value="system">النظام</option>
          {actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <input type="date" name="from" defaultValue={sp.from ?? ""} aria-label="من تاريخ" className={`${fieldClass} h-11`} />
        <Button type="submit" variant="outline">تصفية</Button>
      </form>
      <section aria-label="العمليات" className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <AuditList rows={rows} />
      </section>
      <nav aria-label="الصفحات" className="flex justify-between text-sm font-semibold">
        {page > 0 ? <Link href={href(page - 1)} className="text-jolt hover:underline">الأحدث</Link> : <span />}
        {hasMore && <Link href={href(page + 1)} className="text-jolt hover:underline">الأقدم</Link>}
      </nav>
    </div>
  );
}
