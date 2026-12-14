"use client";
import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StepFooter, useSavedToast } from "@/components/onboarding/fields";
import { STOCK, STOCK_LABEL } from "@/lib/supplier/product-schemas";
import type { Variant } from "@/lib/supplier/products.server";
import type { StepState } from "@/app/owner/onboarding/actions";

type Row = { key: string; id: string | null; name: string; sku: string; base_price: string; partner_price: string; quantity: string; stock_status: string };
const riyals = (h: number | null) => (h === null ? "" : String(h / 100));
let seq = 0;
const blank = (): Row => ({ key: `n${++seq}`, id: null, name: "", sku: "", base_price: "", partner_price: "", quantity: "", stock_status: "" });

/** Options such as size or color. A price left empty uses the product's own. */
export function ProductVariants({ action, variants }: { action: (prev: StepState, fd: FormData) => Promise<StepState>; variants: Variant[] }) {
  const [state, formAction, pending] = useActionState<StepState, FormData>(action, { ok: false });
  useSavedToast(state);
  const [rows, setRows] = useState<Row[]>(() => variants.map((v) => ({
    key: v.id, id: v.id, name: v.name, sku: v.sku ?? "", base_price: riyals(v.basePrice), partner_price: riyals(v.partnerPrice),
    quantity: v.quantity === null ? "" : String(v.quantity), stock_status: v.stockStatus ?? "",
  })));
  const set = (key: string, field: keyof Row, value: string) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  const json = JSON.stringify(rows.map(({ key: _k, ...r }) => r));
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="rows" value={json} />
      {rows.length === 0 && <p className="text-sm text-muted">لا خيارات. أضف خياراً إن كان للمنتج مقاسات أو ألوان بأسعار أو كميات مختلفة.</p>}
      {rows.map((r, i) => (
        <div key={r.key} className="grid gap-2 rounded-control border border-line p-3 sm:grid-cols-6">
          <Input aria-label={`اسم الخيار ${i + 1}`} placeholder="الاسم، مثل: مقاس كبير" value={r.name} maxLength={80} onChange={(e) => set(r.key, "name", e.target.value)} className="sm:col-span-2" />
          <Input aria-label={`السعر الأساسي للخيار ${i + 1}`} placeholder="السعر الأساسي" inputMode="decimal" dir="ltr" value={r.base_price} onChange={(e) => set(r.key, "base_price", e.target.value)} />
          <Input aria-label={`سعر المشترك للخيار ${i + 1}`} placeholder="سعر المشترك" inputMode="decimal" dir="ltr" value={r.partner_price} onChange={(e) => set(r.key, "partner_price", e.target.value)} />
          <Input aria-label={`كمية الخيار ${i + 1}`} placeholder="الكمية" inputMode="numeric" dir="ltr" value={r.quantity} onChange={(e) => set(r.key, "quantity", e.target.value)} />
          <div className="flex gap-2">
            <select aria-label={`مخزون الخيار ${i + 1}`} value={r.stock_status} onChange={(e) => set(r.key, "stock_status", e.target.value)}
              className="h-11 min-w-0 flex-1 rounded-control border border-line bg-white px-2 text-sm">
              <option value="">المخزون</option>
              {STOCK.map((s) => <option key={s} value={s}>{STOCK_LABEL[s]}</option>)}
            </select>
            <Button type="button" variant="ghost" className="text-danger" aria-label={`حذف الخيار ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        </div>
      ))}
      {rows.length < 30 && (
        <Button type="button" variant="outline" onClick={() => setRows((rs) => [...rs, blank()])}><Plus aria-hidden /> إضافة خيار</Button>
      )}
      <StepFooter pending={pending} label="حفظ الخيارات" formError={state.errors?.form} />
    </form>
  );
}
