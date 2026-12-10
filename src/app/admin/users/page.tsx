import { requireRole } from "@/lib/auth/session.server";
import { loadAdminUsers } from "@/lib/admin/users.server";
import { UsersTable } from "@/components/admin/users-table";
import { setUserStatus } from "@/app/admin/users/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireRole("admin");
  const q = String((await searchParams).q ?? "").slice(0, 60);
  const rows = await loadAdminUsers(q);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">المستخدمون</h1>
      <form role="search" className="flex gap-2">
        <Input name="q" defaultValue={q} placeholder="الاسم أو البريد أو الجوال" aria-label="بحث في المستخدمين" className="flex-1" />
        <Button type="submit" variant="outline">بحث</Button>
      </form>
      <section aria-label="قائمة المستخدمين" className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <UsersTable rows={rows} setStatus={setUserStatus} />
      </section>
    </div>
  );
}
