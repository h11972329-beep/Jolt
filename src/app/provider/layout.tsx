import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/app/area-gate";
import { AreaFallback } from "@/components/app/area-fallback";

export const metadata: Metadata = { title: "لوحة مقدم الخدمة", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<AreaFallback />}>
      <AreaGate area="provider">{children}</AreaGate>
    </Suspense>
  );
}
