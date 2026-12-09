"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { resubmitService, setServiceActive } from "@/app/provider/services/actions";
import { Switch } from "@/components/ui/switch";

/** The provider's own on/off switch; an off service takes no orders. */
export function ServiceActiveSwitch({ id, name, active }: { id: string; name: string; active: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(active);
  const [seen, setSeen] = useState(active);
  if (seen !== active) { setSeen(active); setOn(active); }
  const [busy, start] = useTransition();
  return (
    <Switch checked={on} label={`تشغيل ${name}`} disabled={busy} onChange={(next) => start(async () => {
      setOn(next);
      const r = await setServiceActive(id, next);
      if (!r.ok) { setOn(!next); toast.error(r.errors?.form ?? "تعذر الحفظ"); }
      else toast.success(next ? "الخدمة متاحة" : "أوقفت الخدمة");
      router.refresh();
    })} />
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
