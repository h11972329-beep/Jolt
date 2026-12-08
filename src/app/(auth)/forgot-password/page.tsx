import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotForm } from "@/components/auth/forgot-form";

export const metadata: Metadata = { title: "نسيت كلمة المرور", robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="نسيت كلمة المرور؟" subtitle="أدخل بريدك وسنرسل لك رابطاً لتعيين كلمة مرور جديدة.">
      <ForgotForm />
    </AuthCard>
  );
}
