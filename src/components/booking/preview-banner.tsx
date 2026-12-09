import { Eye } from "lucide-react";

/** Shown on every chalet page that cannot take requests yet; the owner also sees why. */
export function PreviewBanner({ reason }: { reason: string | null }) {
  return (
    <div role="status" className="border-b border-amber-200 bg-amber-50">
      <p className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2.5 text-sm font-semibold text-ink">
        <Eye className="size-4 shrink-0 text-amber-600" aria-hidden />
        معاينة — الحجز غير مفعّل
        {reason && <span className="font-normal text-muted">· {reason}</span>}
      </p>
    </div>
  );
}
