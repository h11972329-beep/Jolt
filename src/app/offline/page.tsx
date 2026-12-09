import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { RetryButton } from "./retry";

export const metadata: Metadata = { title: "غير متصل", robots: { index: false, follow: false } };

export default function OfflinePage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-6">
      <div className="max-w-sm space-y-4 text-center">
        <WifiOff className="mx-auto size-10 text-muted" aria-hidden />
        <h1 className="text-xl font-bold text-ink">أنت غير متصل — تظهر آخر نسخة محفوظة من صفحاتك عند فتحها</h1>
        <RetryButton />
      </div>
    </main>
  );
}
