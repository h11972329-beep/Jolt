"use client";
import Link from "next/link";
import { useActionState } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestReset, type AuthState } from "@/app/(auth)/actions";

export function ForgotForm() {
  const [state, action, pending] = useActionState<AuthState, FormData>(requestReset, { ok: false });
  const e = state.errors ?? {};
  if (state.ok) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-success/10 text-success">
          <MailCheck className="size-6" aria-hidden />
        </span>
        <p className="text-base font-semibold text-ink">{state.message}</p>
        <Link href="/login" className="text-sm font-semibold text-jolt hover:underline">العودة لتسجيل الدخول</Link>
      </div>
    );
  }
  return (
    <form action={action} noValidate className="space-y-4">
      <div>
        <Label htmlFor="fp-email" required>البريد الإلكتروني</Label>
        <Input id="fp-email" name="email" type="email" dir="ltr" autoComplete="email" defaultValue={state.values?.email} error={e.email} className="text-end" />
      </div>
      {e.form && <FieldError>{e.form}</FieldError>}
      <Button type="submit" size="lg" loading={pending} className="w-full">إرسال رابط إعادة التعيين</Button>
      <p className="text-center text-sm">
        <Link href="/login" className="font-semibold text-jolt hover:underline">العودة لتسجيل الدخول</Link>
      </p>
    </form>
  );
}
