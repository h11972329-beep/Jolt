import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LinkIcon } from "lucide-react";
import { createServerSupabase } from "@/lib/supabase/server";
import { AuthCard } from "@/components/auth/auth-card";
import { ResetForm } from "@/components/auth/reset-form";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "تعيين كلمة مرور جديدة", robots: { index: false } };

async function ResetGate() {
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getUser();
  if (!data.user) {
    return (
      <EmptyState
        icon={LinkIcon}
        title="انتهت صلاحية الرابط"
        description="اطلب رابطاً جديداً لإعادة تعيين كلمة المرور."
        action={<Link href="/forgot-password" className={buttonVariants()}>طلب رابط جديد</Link>}
      />
    );
  }
  return <ResetForm />;
}

export default function ResetPasswordPage() {
  return (
    <AuthCard title="تعيين كلمة مرور جديدة">
      <Suspense fallback={<Skeleton className="h-56 w-full" />}>
        <ResetGate />
      </Suspense>
    </AuthCard>
  );
}
