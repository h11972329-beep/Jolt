import Link from "next/link";
import { Logo } from "@/components/brand/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center bg-canvas px-4 py-10 sm:py-16">
      <Link href="/" aria-label="Jolt — الرئيسية" className="mb-8">
        <Logo className="h-9 w-auto" />
      </Link>
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
