import { Badge, type BadgeTone } from "@/components/ui/badge";

export const PRODUCT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: "مسودة", tone: "gray" },
  pending_review: { label: "قيد المراجعة", tone: "amber" },
  published: { label: "منشور", tone: "green" },
  hidden: { label: "مخفي", tone: "gray" },
  rejected: { label: "مرفوض", tone: "red" },
  suspended: { label: "موقوف", tone: "red" },
};

export function ProductStatusBadge({ status }: { status: string }) {
  const s = PRODUCT_STATUS[status] ?? { label: status, tone: "gray" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
