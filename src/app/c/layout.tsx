import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/Logo";

function Fallback() {
  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6" aria-busy="true" aria-label="جارٍ التحميل">
      <div className="aspect-[4/3] animate-pulse rounded-card bg-ink/5 sm:aspect-[3/1]" />
      <div className="h-7 w-2/3 animate-pulse rounded bg-ink/5" />
      <div className="h-4 w-1/2 animate-pulse rounded bg-ink/5" />
    </div>
  );
}

/** Guest-facing pages: a light frame, no owner navigation. */
export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <Suspense fallback={<Fallback />}>{children}</Suspense>
      <footer className="mt-auto border-t border-line/70 bg-white py-5 text-center text-xs text-muted">
        <Link href="/" className="inline-flex items-center gap-1.5 hover:text-ink">الحجز عبر <Logo className="h-4 w-auto" /></Link>
      </footer>
    </div>
  );
}
