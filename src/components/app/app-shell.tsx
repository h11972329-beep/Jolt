import Link from "next/link";
import { LifeBuoy, LogOut } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { logOut } from "@/app/(auth)/actions";
import { LogoutForm } from "@/components/app/logout-form";
import { NotificationBell } from "@/components/app/notification-bell";
import type { Area } from "@/lib/auth/roles";

const AREA: Record<Area, { label: string; tone: BadgeTone }> = {
  owner: { label: "مالك", tone: "blue" },
  provider: { label: "مقدم خدمة", tone: "green" },
  supplier: { label: "مورد", tone: "amber" },
  admin: { label: "إدارة Jolt", tone: "gold" },
};

export function AppShell({ area, name, nav, children }: { area: Area; name: string; nav?: React.ReactNode; children: React.ReactNode }) {
  const a = AREA[area];
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line/70 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href={`/${area}`} aria-label="Jolt — لوحة التحكم" className="shrink-0">
            <Logo className="h-8 w-auto" />
          </Link>
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <span className="hidden truncate text-sm font-medium text-ink sm:inline">{name}</span>
            <Badge tone={a.tone}>{a.label}</Badge>
            <NotificationBell area={area} />
            {area !== "admin" && (
              <Link href={`/${area}/support`} aria-label="الدعم" className="inline-flex size-9 items-center justify-center rounded-control text-ink hover:bg-ink/5">
                <LifeBuoy className="size-5" aria-hidden />
              </Link>
            )}
            <LogoutForm action={logOut}>
              <Button type="submit" variant="ghost" size="sm" aria-label="تسجيل الخروج">
                <LogOut aria-hidden /> <span className="hidden sm:inline">خروج</span>
              </Button>
            </LogoutForm>
          </div>
        </div>
      </header>
      {nav ? (
        <div className="mx-auto flex w-full max-w-6xl flex-1 gap-8 px-4 py-8 pb-24 sm:px-6 lg:pb-8">
          {nav}
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      ) : (
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      )}
    </>
  );
}
