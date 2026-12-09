import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ConciergeBell } from "lucide-react";
import { loadPublicProperty } from "@/lib/booking/public.server";

export const metadata: Metadata = { title: "الخدمات الإضافية", robots: { index: false, follow: false } };

/** Target of the printed in-chalet QR. Ordering services arrives with the services phase. */
export default async function ServicesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await loadPublicProperty(slug);
  if (!p) notFound();
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <ConciergeBell className="size-10 text-jolt" aria-hidden />
      <h1 className="mt-4 text-xl font-bold text-ink">{p.name}</h1>
      <p className="mt-2 text-sm text-muted">طلب الخدمات الإضافية أثناء إقامتك متاح قريباً.</p>
    </main>
  );
}
