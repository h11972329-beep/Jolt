"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { resubmitService, setServiceActive } from "@/app/provider/services/actions";
import { cn } from "@/lib/cn";

/** The provider's own on/off switch; an off service takes no orders. */
export function ServiceActiveSwitch({ id, name, active }: { id: string; name: string; active: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(active);
  const [seen, setSeen] = useState(active);
  if (seen !== active) { setSeen(active); setOn(active); }
  const [busy, start] = useTransition();
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`تشغيل ${name}`} disabled={busy}
      onClick={() => start(async () => {
        const next = !on;
        setOn(next);
        const r = await setServiceActive(id, next);
        if (!r.ok) { setOn(!next); toast.error(r.errors?.form ?? "تعذر الحفظ"); }
        else toast.success(next ? "الخدمة متاحة" : "أوقفت الخدمة");
        router.refresh();
      })}
      className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-jolt/20 disabled:opacity-60",
        on ? "bg-jolt" : "bg-ink/20")}>
      <span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-all", on ? "start-6" : "start-1")} aria-hidden />
    </button>
  );
}

export function ResubmitButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <Button type="button" size="sm" loading={busy} onClick={() => start(async () => {
      const r = await resubmitService(id);
      if (r.ok) toast.success("أُعيدت الخدمة للمراجعة"); else toast.error(r.errors?.form ?? "تعذر الإرسال");
      router.refresh();
    })}><Send aria-hidden /> أعد الإرسال</Button>
  );
}
