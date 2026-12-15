import Link from "next/link";
import { Lock } from "lucide-react";
import { getFlags } from "@/lib/flags.server";
import { SIGNUP_FLAG, type SignupRole } from "@/lib/auth/roles";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { AuthCard } from "@/components/auth/auth-card";
import { SignupForm } from "@/components/auth/signup-form";

const COPY = {
  owner: { title: "أنشئ حساب مالك", subtitle: "ابدأ باستقبال حجوزات شاليهك وطلبات الخدمات من مكان واحد." },
  provider: { title: "سجّل كمقدم خدمة", subtitle: "اعرض خدماتك لضيوف الشاليهات واستقبل الطلبات مباشرة." },
  supplier: { title: "سجّل كمورد رسمي في Jolt", subtitle: "بعد اعتماد حسابك تظهر منتجاتك لأصحاب الشاليهات بشارة «مورد رسمي» وبأسعار خاصة لهم." },
} as const satisfies Record<SignupRole, { title: string; subtitle: string }>;


export async function SignupPage({ role }: { role: SignupRole }) {
  const flags = await getFlags();
  const open = flags[SIGNUP_FLAG[role]];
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
