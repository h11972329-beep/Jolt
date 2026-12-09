"use client";
import { Copy } from "lucide-react";
import { toast } from "@/components/ui/toaster";

export function CopyReference({ reference }: { reference: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(reference);
      toast.success("تم نسخ الرقم المرجعي");
    } catch {
      toast.error("تعذر النسخ");
    }
  }
  return (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-control bg-canvas px-4 py-3">
      <div>
        <p className="text-xs text-muted">الرقم المرجعي</p>
        <p dir="ltr" className="text-end text-lg font-bold tracking-wide text-ink">{reference}</p>
      </div>
      <button type="button" onClick={copy} className="rounded-full p-2 text-jolt hover:bg-jolt-50" aria-label="نسخ الرقم المرجعي"><Copy className="size-5" aria-hidden /></button>
    </div>
  );
}
