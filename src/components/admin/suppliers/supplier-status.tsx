import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { SupplierStatus } from "@/lib/supplier/steps";

export const SUPPLIER_STATUS: Record<SupplierStatus, { label: string; tone: BadgeTone }> = {
  pending_review: { label: "بانتظار المراجعة", tone: "amber" },
  approved: { label: "معتمد", tone: "green" },
  returned: { label: "أُعيد للتعديل", tone: "blue" },
  suspended: { label: "موقوف", tone: "red" },
  draft: { label: "مسودة", tone: "gray" },
};

export function SupplierStatusBadge({ status }: { status: SupplierStatus }) {
  const s = SUPPLIER_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
