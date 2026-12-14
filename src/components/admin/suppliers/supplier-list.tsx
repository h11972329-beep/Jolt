import Link from "next/link";
import type { AdminAction } from "@/components/admin/action-dialog";
import { SupplierActions } from "@/components/admin/suppliers/supplier-actions";
import { SupplierStatusBadge } from "@/components/admin/suppliers/supplier-status";
import type { AdminSupplierRow } from "@/lib/admin/suppliers.server";

const date = (iso: string) => new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(new Date(iso));

export function SupplierList({ rows, review }: { rows: AdminSupplierRow[]; review: AdminAction }) {
  if (rows.length === 0) return <p className="py-6 text-sm text-muted">لا موردين في هذه القائمة.</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="min-w-0 space-y-1">
            <Link href={`/admin/suppliers/${s.id}`} className="font-semibold text-ink hover:text-jolt">{s.tradeName}</Link>
            <p className="text-xs text-muted">
              {[s.legalName, s.city, `${s.products} منتج`, s.submittedAt && `أُرسل ${date(s.submittedAt)}`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SupplierStatusBadge status={s.status} />
            <SupplierActions id={s.id} name={s.tradeName} status={s.status} review={review} />
          </div>
        </li>
      ))}
    </ul>
  );
}
