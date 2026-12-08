"use client";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toaster";
import { PasswordInput } from "@/components/auth/password-input";
import { updatePassword, type AuthState } from "@/app/(auth)/actions";

export function ResetForm() {
  const router = useRouter();
  const [state, action, pending] = useActionState<AuthState, FormData>(updatePassword, { ok: false });
  const e = state.errors ?? {};

  useEffect(() => {
    if (state.ok && state.redirectTo) {
      toast.success(state.message ?? "");
      router.replace(state.redirectTo);
    }
  }, [state, router]);

  return (
    <form action={action} noValidate className="space-y-4">
      <div>
        <Label htmlFor="rp-password" required>كلمة المرور الجديدة</Label>
        <PasswordInput id="rp-password" name="password" autoComplete="new-password" error={e.password} />
        {!e.password && <p className="mt-1.5 text-xs text-muted">8 أحرف على الأقل، وتحتوي حرفاً ورقماً</p>}
      </div>
      <div>
        <Label htmlFor="rp-confirm" required>تأكيد كلمة المرور</Label>
        <PasswordInput id="rp-confirm" name="confirm" autoComplete="new-password" error={e.confirm} />
      </div>
      {e.form && <FieldError>{e.form}</FieldError>}
      <Button type="submit" size="lg" loading={pending || state.ok} className="w-full">حفظ كلمة المرور</Button>
    </form>
  );
}
