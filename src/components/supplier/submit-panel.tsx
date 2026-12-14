"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { submitStore, type SubmitState } from "@/app/supplier/onboarding/actions";

export function SupplierSubmitPanel({ ready }: { ready: boolean }) {
  const [state, action, pending] = useActionState<SubmitState, FormData>(submitStore, { ok: false });
  return (
    <form action={action} className="space-y-4">
      <label className="flex items-start gap-3 rounded-control border border-line bg-canvas p-3 text-sm text-ink">
        <input type="checkbox" name="agree" required className="mt-0.5 size-4 accent-[var(--color-jolt)]" />
        <span>أوافق على <Link href="/suppliers/terms" target="_blank" className="font-semibold text-jolt underline">شروط الموردين</Link></span>
      </label>
      {state.message && <FieldError>{state.message}</FieldError>}
      {!ready && <p className="text-sm text-muted">أكمل الخطوات المطلوبة أولاً.</p>}
      <Button type="submit" size="lg" className="w-full" disabled={!ready} loading={pending}><Send aria-hidden /> إرسال المتجر للمراجعة</Button>
    </form>
  );
}
