"use client";
import Link from "next/link";
import { useActionState } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/auth/password-input";
import { signUp, type AuthState } from "@/app/(auth)/actions";
import type { SignupRole } from "@/lib/auth/roles";

export function SignupForm({ role }: { role: SignupRole }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(signUp.bind(null, role), { ok: false });
  const e = state.errors ?? {};
  const v = state.values ?? {};

  if (state.needsConfirmation) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-success/10 text-success">
          <MailCheck className="size-6" aria-hidden />
        </span>
        <p className="text-base font-semibold text-ink">{state.message}</p>
        <p className="text-sm text-muted">
          افتح الرابط المرسل إلى <span dir="ltr">{v.email}</span> لتفعيل حسابك.
        </p>
      </div>
    );
  }

  return (
    <form action={action} noValidate className="space-y-4">
      <div>
        <Label htmlFor="su-name" required>الاسم الكامل</Label>
        <Input id="su-name" name="fullName" autoComplete="name" maxLength={120} defaultValue={v.fullName} error={e.fullName} />
      </div>
      <div>
        <Label htmlFor="su-phone" required>رقم الجوال</Label>
        <Input id="su-phone" name="phone" type="tel" inputMode="tel" dir="ltr" placeholder="05XXXXXXXX" autoComplete="tel" defaultValue={v.phone} error={e.phone} className="text-end" />
      </div>
      <div>
        <Label htmlFor="su-email" required>البريد الإلكتروني</Label>
        <Input id="su-email" name="email" type="email" dir="ltr" autoComplete="email" defaultValue={v.email} error={e.email} className="text-end" />
      </div>
      <div>
        <Label htmlFor="su-password" required>كلمة المرور</Label>
        <PasswordInput id="su-password" name="password" autoComplete="new-password" error={e.password} />
        {!e.password && <p className="mt-1.5 text-xs text-muted">8 أحرف على الأقل، وتحتوي حرفاً ورقماً</p>}
      </div>
      {e.form && <FieldError>{e.form}</FieldError>}
      <Button type="submit" size="lg" loading={pending} className="w-full">
        إنشاء الحساب
      </Button>
      <p className="text-center text-sm text-muted">
        لديك حساب؟{" "}
        <Link href="/login" className="font-semibold text-jolt hover:underline">سجّل الدخول</Link>
      </p>
    </form>
  );
}
