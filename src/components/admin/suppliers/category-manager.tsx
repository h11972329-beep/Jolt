"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import type { ActionState, AdminAction } from "@/components/admin/action-dialog";
import type { AdminCategory } from "@/lib/admin/suppliers.server";

function CategoryRow({ c, action }: { c: AdminCategory | null; action: AdminAction }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, { ok: false, message: "", at: 0 });
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.ok) toast.success(state.message);
  }
  const label = c ? c.name : "قسم جديد";
  return (
    <form action={formAction} className="space-y-1 py-3">
      <div className="grid items-center gap-2 sm:grid-cols-[1fr_6rem_auto_auto]">
        {c && <input type="hidden" name="id" value={c.id} />}
        <Input name="name" aria-label={`اسم ${label}`} defaultValue={c?.name ?? ""} placeholder="اسم القسم" maxLength={60} key={c ? `${c.id}-${c.name}` : state.at} />
        <Input name="sort" aria-label={`ترتيب ${label}`} defaultValue={c?.sortOrder ?? ""} placeholder="الترتيب" inputMode="numeric" dir="ltr" />
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="active" defaultChecked={c?.active ?? true} className="size-4" /> ظاهر
        </label>
        <Button type="submit" size="sm" variant={c ? "outline" : "primary"} loading={pending}>{c ? "حفظ" : "إضافة"}</Button>
      </div>
      {c && <p className="text-xs text-muted">{`${c.products} منتج`}</p>}
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}

/** Add, rename, reorder (lower number first) and hide supplier categories. A hidden one keeps its products. */
export function CategoryManager({ categories, action }: { categories: AdminCategory[]; action: AdminAction }) {
  return (
    <div className="divide-y divide-line/70">
      {categories.map((c) => <CategoryRow key={c.id} c={c} action={action} />)}
      <CategoryRow c={null} action={action} />
    </div>
  );
}
