import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/app/area-gate";
import { AreaFallback } from "@/components/app/area-fallback";
import { Pwa } from "@/components/app/pwa";
import { THEME_COLOR } from "@/lib/pwa/manifest";

export const metadata: Metadata = {
  title: "لوحة المالك", robots: { index: false },
  manifest: "/manifest/owner.webmanifest", appleWebApp: { title: "Jolt", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: THEME_COLOR };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={<AreaFallback />}>
        <AreaGate area="owner">{children}</AreaGate>
      </Suspense>
      <Pwa />
    </>
  );
}
