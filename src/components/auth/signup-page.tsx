import Link from "next/link";
import { Lock } from "lucide-react";
import { getFlags } from "@/lib/flags.server";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { AuthCard } from "@/components/auth/auth-card";
import { SignupForm } from "@/components/auth/signup-form";

const COPY = {
  owner: { title: "أنشئ حساب مالك", subtitle: "ابدأ باستقبال حجوزات شاليهك وطلبات الخدمات من مكان واحد." },
  provider: { title: "سجّل كمقدم خدمة", subtitle: "اعرض خدماتك لضيوف الشاليهات واستقبل الطلبات مباشرة." },
} as const;

export async function SignupPage({ role }: { role: "owner" | "provider" }) {
  const flags = await getFlags();
  const open = role === "owner" ? flags.owner_signup : flags.provider_signup;
  const copy = COPY[role];
  return (
    <AuthCard title={copy.title} subtitle={open ? copy.subtitle : undefined}>
      {open ? (
        <SignupForm role={role} />
      ) : (
        <EmptyState
          icon={Lock}
          title="التسجيل مغلق حالياً"
          description="سجّل اهتمامك وسنتواصل معك عند فتح التسجيل."
          action={<Link href="/contact" className={buttonVariants()}>سجّل اهتمامك</Link>}
        />
      )}
    </AuthCard>
  );
}
