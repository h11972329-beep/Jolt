"use client";
import { useActionState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { submitProvider, type SubmitState } from "@/app/provider/onboarding/actions";

export function ProviderSubmitPanel({ ready }: { ready: boolean }) {
  const [state, action, pending] = useActionState<SubmitState, FormData>(submitProvider, { ok: false });
  return (
    <form action={action} className="space-y-3">
      {state.message && <FieldError>{state.message}</FieldError>}
      {!ready && <p className="text-sm text-muted">أكمل الخطوات المطلوبة أولاً.</p>}
      <Button type="submit" size="lg" className="w-full" disabled={!ready} loading={pending}><Send aria-hidden /> إرسال للمراجعة</Button>
    </form>
  );
}
