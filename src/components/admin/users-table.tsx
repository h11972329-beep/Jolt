"use client";
import { Badge } from "@/components/ui/badge";
import { ActionDialog, type AdminAction } from "@/components/admin/action-dialog";

export type AdminUserRow = {
  id: string; fullName: string; email: string | null; phone: string | null; roles: string[]; status: "active" | "suspended"; createdAt: string;
};

const ROLE: Record<string, string> = { super_admin: "مدير", owner: "مالك", provider: "مورد" };
const date = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" });

/** Users with their roles; admins suspend (with a reason) or reactivate anyone but a super admin. */
export function UsersTable({ rows, setStatus }: { rows: AdminUserRow[]; setStatus: AdminAction }) {
  if (!rows.length) return <p className="py-4 text-sm text-muted">لا مستخدمين مطابقين.</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((u) => {
        const protectedUser = u.roles.includes("super_admin");
        return (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 space-y-1">
              <p className="font-semibold text-ink">{u.fullName || "—"}</p>
              <p className="break-all text-xs text-muted">
                {u.phone && <span dir="ltr">{u.phone}</span>}{u.phone && u.email && " · "}{u.email && <span dir="ltr">{u.email}</span>}
                {" · "}منذ {date.format(new Date(u.createdAt))}
              </p>
              <div className="flex flex-wrap gap-1">
                {u.roles.map((r) => <Badge key={r} tone="gray">{ROLE[r] ?? r}</Badge>)}
                {u.status === "suspended" && <Badge tone="red">موقوف</Badge>}
              </div>
            </div>
            {!protectedUser && (u.status === "active"
              ? <ActionDialog label="إيقاف" title={`إيقاف حساب ${u.fullName || "المستخدم"}؟`} description="يُسجَّل خروجه ولا يستطيع الدخول حتى تعيد تفعيله."
                  fields={{ id: u.id, status: "suspended" }} action={setStatus} note={{ label: "سبب الإيقاف", required: true, min: 3 }} variant="danger" />
              : <ActionDialog label="إعادة تفعيل" title={`إعادة تفعيل حساب ${u.fullName || "المستخدم"}؟`}
                  fields={{ id: u.id, status: "active" }} action={setStatus} note={{ label: "ملاحظة", required: false }} />)}
          </li>
        );
      })}
    </ul>
  );
}
