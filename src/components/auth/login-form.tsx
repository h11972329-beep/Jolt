"use client";
import Link from "next/link";
import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/auth/password-input";
import { logIn, type AuthState } from "@/app/(auth)/actions";
import { safeNext } from "@/lib/auth/redirect";
import { clearOfflinePages } from "@/lib/pwa/clear-offline";

const NOTICES: Record<string, string> = {
  suspended: "تم إيقاف حسابك، تواصل مع Jolt",
  link: "الرابط غير صالح أو منتهي",
};

export function LoginForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next")) ?? "";
  const notice = NOTICES[params.get("error") ?? ""];
  const [state, action, pending] = useActionState<AuthState, FormData>(logIn, { ok: false });
  const e = state.errors ?? {};
  const v = state.values ?? {};

  return (
    <form action={action} noValidate className="space-y-4" onSubmit={clearOfflinePages}>
      {notice && !e.form && (
        <p role="alert" className="rounded-control bg-danger/10 px-4 py-3 text-sm text-danger">{notice}</p>
      )}
      <input type="hidden" name="next" value={next} />
      <div>
        <Label htmlFor="li-email" required>البريد الإلكتروني</Label>
        <Input id="li-email" name="email" type="email" dir="ltr" autoComplete="email" defaultValue={v.email} error={e.email} className="text-end" />
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <Label htmlFor="li-password" required>كلمة المرور</Label>
          <Link href="/forgot-password" className="text-sm text-jolt hover:underline">نسيت كلمة المرور؟</Link>
        </div>
        <PasswordInput id="li-password" name="password" autoComplete="current-password" error={e.password} />
      </div>
      {e.form && <FieldError>{e.form}</FieldError>}
      <Button type="submit" size="lg" loading={pending} className="w-full">
        تسجيل الدخول
      </Button>
      <div className="space-y-1 text-center text-sm text-muted">
        <p>
          ليس لديك حساب؟{" "}
          <Link href="/signup/owner" className="font-semibold text-jolt hover:underline">سجّل كمالك شاليه</Link>
        </p>
        <p>
          تقدّم خدمات؟{" "}
          <Link href="/signup/provider" className="font-semibold text-jolt hover:underline">سجّل كمقدم خدمة</Link>
        </p>
        <p>
          تبيع لأصحاب الشاليهات؟{" "}
          <Link href="/signup/supplier" className="font-semibold text-jolt hover:underline">سجّل كمورد رسمي</Link>
        </p>
      </div>
    </form>
  );
}
