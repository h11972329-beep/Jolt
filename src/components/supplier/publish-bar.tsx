"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Eye, EyeOff, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { missingText } from "@/lib/supplier/errors";
import { ProductStatusBadge } from "@/components/supplier/product-status";
import { deleteProduct, publishProduct, setProductHidden } from "@/app/supplier/products/actions";

type Act = () => Promise<{ ok: boolean; message?: string; errors?: { form?: string } }>;

/** The product's state with what it can do next: publish (or send for review), hide or show, delete. */
export function PublishBar({ productId, status, missing, reviewNote, prereview }: {
  productId: string; status: string; missing: string[]; reviewNote: string | null; prereview: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const run = (act: Act) => start(async () => {
    try {
      const r = await act();
      if (r.ok) { setError(undefined); if (r.message) toast.success(r.message); router.refresh(); }
      else setError(r.errors?.form);
    } catch (e) {
      // A successful delete redirects; Next.js signals it by throwing.
      if (!(e instanceof Error && /NEXT_REDIRECT/.test(e.message + String((e as { digest?: string }).digest ?? "")))) setError("تعذر تنفيذ الإجراء، حاول مرة أخرى");
      else throw e;
    }
  });
  const shown = missing.filter((m) => m !== "supplier_not_approved");
  const canPublish = (status === "draft" || status === "rejected") && missing.length === 0;
  return (
    <section aria-label="حالة المنتج" className="space-y-3 rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><span className="text-sm text-muted">الحالة</span><ProductStatusBadge status={status} /></div>
        <div className="flex flex-wrap gap-2">
          {(status === "draft" || status === "rejected") && (
            <Button type="button" disabled={!canPublish} loading={pending} onClick={() => run(() => publishProduct(productId))}>
              <Send aria-hidden /> {status === "rejected" ? "إرسال للمراجعة" : "نشر"}
            </Button>
          )}
          {status === "published" && <Button type="button" variant="outline" loading={pending} onClick={() => run(() => setProductHidden(productId, true))}><EyeOff aria-hidden /> إخفاء</Button>}
          {status === "hidden" && <Button type="button" variant="outline" loading={pending} onClick={() => run(() => setProductHidden(productId, false))}><Eye aria-hidden /> إظهار</Button>}
          <Button type="button" variant="ghost" className="text-danger" disabled={pending} onClick={() => setConfirmDelete(true)}><Trash2 aria-hidden /> حذف</Button>
        </div>
      </div>
      {(status === "draft" || status === "rejected") && shown.length > 0 && <p className="text-sm text-amber-800">{`أكمل قبل النشر: ${missingText(shown)}`}</p>}
      {missing.includes("supplier_not_approved") && <p className="text-sm text-muted">يمكنك النشر بعد اعتماد متجرك.</p>}
      {status === "pending_review" && <p className="text-sm text-muted">بانتظار اعتماد فريق Jolt. تعديلاتك محفوظة.</p>}
      {(status === "rejected" || status === "suspended") && reviewNote && (
        <p className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">{reviewNote}</p>
      )}
      {error && <FieldError>{error}</FieldError>}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogTitle>حذف المنتج؟</DialogTitle>
          <DialogDescription>يُحذف المنتج وصوره وعروضه نهائياً. لا يمكن التراجع.</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)}>إلغاء</Button>
            <Button type="button" variant="danger" loading={pending} onClick={() => run(() => deleteProduct(productId))}>حذف نهائياً</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
